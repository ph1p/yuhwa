import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { toSource } from '../index.ts';
import { processMarkdown } from '../markdown.ts';
import { UsageError } from './help.ts';
import { str, type Args } from './args.ts';
import { cmdRender } from './cmd-render.ts';
import { rendersTo, runFrom } from './from.ts';
import { fileOpts, inline, printDiagnostics, readFile, readInput, writeOut } from './io.ts';
import { passes } from './report.ts';
import { encodeSource, viewUrl } from './server.ts';

export function cmdConvert(args: Args): void {
  const file = args._[1];
  if (!file) {
    throw new UsageError('missing input file', 'convert');
  }
  const result = toSource(readInput(file));
  printDiagnostics(file, result.diagnostics);
  if (!passes(result.diagnostics)) {
    return void (process.exitCode = 1);
  }
  writeOut(str(args.out), result.source);
}

/** `from git|files|sql|class|data|deps`: yuhwa source from the real thing, or the picture when -o names one */
export function cmdFrom(args: Args): void {
  const result = runFrom(args, readInput);
  const name = `<from ${args._[1]}>`;
  printDiagnostics(
    name,
    result.warnings.map((warning) => ({ ...warning, severity: 'warning' })),
  );
  const out = str(args.out);
  if (rendersTo(out) || args.text || args.ascii || args.png || args.html) {
    inline.set(name, result.source);
    args._ = ['render', name];
    return cmdRender(args);
  }
  writeOut(out, result.source);
}

export function cmdUrl(args: Args): void {
  const file = args._[1];
  if (!file) {
    throw new UsageError('missing input file', 'url');
  }
  const source = readInput(file);
  if (args.view) {
    return void process.stdout.write(`${viewUrl(source, str(args.base))}\n`);
  }
  const base = (str(args.base) ?? 'http://localhost:4749').replace(/\/$/, '');
  process.stdout.write(`${base}/yuhwa/svg/${encodeSource(source)}\n`);
}

export function cmdMd(args: Args): void {
  const files = args._.slice(1);
  if (!files.length) {
    throw new UsageError('missing Markdown file', 'md');
  }
  for (const file of files) {
    const pageText = readFile(file);
    const result = processMarkdown(pageText, {
      outDir: str(args['out-dir']),
      baseName: basename(file, extname(file)).toLowerCase(),
      darkTheme: !args['no-dark'],
      keepFences: !!args['keep-fences'],
      view: args.view ? (source: string) => viewUrl(source, str(args.view)) : undefined,
      ...fileOpts(file),
    });
    for (const diagnostic of result.diagnostics) {
      process.stderr.write(
        `${file} [${diagnostic.block}]:${diagnostic.line}: ${diagnostic.severity}: ${diagnostic.message}\n`,
      );
    }
    if (!passes(result.diagnostics)) {
      process.exitCode = 1;
    }
    const base = dirname(resolve(file));
    for (const asset of result.files) {
      const path = join(base, asset.path);
      mkdirSync(dirname(path), { recursive: true });
      if (!existsSync(path) || readFileSync(path, 'utf8') !== asset.svg) {
        writeFileSync(path, asset.svg);
      }
    }
    if (result.markdown !== pageText) {
      writeFileSync(file, result.markdown);
    }
    process.stderr.write(`${file}: ${result.blocks.length} diagram(s)\n`);
  }
}
