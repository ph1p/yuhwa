import { writeFileSync } from 'node:fs';
import { isMarkdown } from '../markdown.ts';
import { tidy } from '../core/tidy.ts';
import { format, formatPage } from '../lsp/format.ts';
import { UsageError } from './help.ts';
import type { Args } from './args.ts';
import { parseLanguages } from './blocks.ts';
import { blocksOf, checkAs, offsetLines, printDiagnostics, readInput } from './io.ts';
import { passes, stats } from './report.ts';

/** `check` on a Markdown page: one report for the page, one entry per block */
function checkPage(file: string, args: Args) {
  const blocks = blocksOf(args, file);
  const diagnostics: { line: number; message: string; severity: string; block: number }[] = [];
  const counts = { nodes: 0, edges: 0, groups: 0, panels: 0 };
  const entries = blocks.map((block) => {
    const result = checkAs(args, file, block.source);
    for (const diagnostic of offsetLines(result.diagnostics, block.line)) {
      diagnostics.push({ ...diagnostic, block: block.index });
    }
    const counted = stats(result.diagram);
    for (const key of Object.keys(counts) as (keyof typeof counts)[]) {
      counts[key] += counted[key];
    }
    const { source: _, ...where } = block;
    return { ...where, ok: passes(result.diagnostics, !!args.strict), format: result.format, ...counted };
  });
  const ok = entries.every((entry) => entry.ok);
  if (!ok) {
    process.exitCode = 1;
  }
  if (!args.json) {
    printDiagnostics(file, diagnostics);
    process.stderr.write(
      blocks.length
        ? `${file}: ${verdict(ok, diagnostics)} (markdown, ${blocks.length} block(s), ${diagnostics.length} diagnostic(s))\n`
        : `${file}: ok (markdown, no yuhwa blocks found)\n`,
    );
  }
  return {
    file,
    ok,
    format: 'markdown',
    ...counts,
    diagnostics,
    blocks: entries,
    ...(blocks.length ? {} : { note: 'no yuhwa blocks found' }),
  };
}

/** run `one` per input file; `--json` prints one report, or an array for several files */
function perFile(args: Args, command: string, one: (file: string) => object) {
  const files = args._.slice(1);
  if (!files.length) {
    throw new UsageError('missing input file', command);
  }
  const reports = files.map(one);
  if (args.json) {
    process.stdout.write(JSON.stringify(reports.length === 1 ? reports[0] : reports, null, 2) + '\n');
  }
}

/** the summary word: `--strict` fails on warnings alone, and says so */
const verdict = (ok: boolean, diagnostics: { severity: string }[]): string =>
  ok ? 'ok' : diagnostics.some((diagnostic) => diagnostic.severity === 'error') ? 'errors' : 'warnings fail --strict';

export function cmdCheck(args: Args): void {
  perFile(args, 'check', (file) => {
    if (isMarkdown(file)) {
      return checkPage(file, args);
    }
    const result = checkAs(args, file, readInput(file));
    const ok = passes(result.diagnostics, !!args.strict);
    if (!ok) {
      process.exitCode = 1;
    }
    if (!args.json) {
      printDiagnostics(file, result.diagnostics);
      process.stderr.write(
        `${file}: ${verdict(ok, result.diagnostics)} (${result.format}, ${result.diagnostics.length} diagnostic(s))\n`,
      );
    }
    return {
      file,
      ok,
      format: result.format,
      ...stats(result.diagram),
      diagnostics: result.diagnostics,
    };
  });
}

/** `check` plus hygiene and formatting; exit code 1 on any finding */
export function cmdLint(args: Args): void {
  const lintOne = (source: string, file: string, at = 0) => {
    const result = checkAs(args, file, source);
    return offsetLines([...result.diagnostics, ...(result.format === 'yuhwa' ? tidy(source, result.diagram) : [])], at);
  };
  perFile(args, 'lint', (file) => {
    let diagnostics: { line: number; message: string; severity: string; code?: string; block?: number }[];
    let fixed = false;
    const source = readInput(file);
    // where an unformatted file or block gets its warning
    let unformatted: { line: number; block?: number }[];
    let formatted: string;
    if (isMarkdown(file)) {
      const blocks = blocksOf(args, file, source);
      diagnostics = blocks.flatMap((block) =>
        lintOne(block.source, file, block.line).map((diagnostic) => ({ ...diagnostic, block: block.index })),
      );
      const page = formatPage(source, parseLanguages(args.lang));
      formatted = page.text;
      unformatted = page.changed.map((block) => ({ line: block.line, block: block.index }));
    } else {
      diagnostics = lintOne(source, file);
      formatted = format(source);
      unformatted = [{ line: 1 }];
    }
    if (formatted !== source) {
      if (args.fix && file !== '-') {
        writeFileSync(file, formatted);
        fixed = true;
      } else {
        for (const at of unformatted) {
          diagnostics.push({
            ...at,
            message: 'Not formatted: run yuhwa lint --fix',
            severity: 'warning',
            code: 'unformatted',
          });
        }
      }
    }
    diagnostics.sort((left, right) => left.line - right.line);
    if (diagnostics.length) {
      process.exitCode = 1;
    }
    if (!args.json) {
      printDiagnostics(file, diagnostics);
      process.stderr.write(
        `${file}: ${diagnostics.length ? `${diagnostics.length} finding(s)` : 'clean'}${fixed ? ', formatted' : ''}\n`,
      );
    }
    return { file, ok: !diagnostics.length, ...(fixed ? { fixed } : {}), diagnostics };
  });
}
