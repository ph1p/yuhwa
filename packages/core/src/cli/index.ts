#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, realpathSync } from 'node:fs';
import { diskResolve, findKit } from '../integrations/node.ts';
import { themeFilePath } from '../core/path.ts';
import { createServer } from 'node:http';
import { dirname, join, relative, resolve, basename, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { parse, render, renderText, toSource, themeNames, themeSource, type ColorScheme } from '../index.ts';
import { findBlocks, isMarkdown, pageBlocks, processMarkdown } from '../markdown.ts';
import { parseLanguages } from './blocks.ts';
import { stats, passes } from './report.ts';
import { GUIDE } from '../core/guide.ts';
import { tidy } from '../core/tidy.ts';
import { format, formatPage } from '../lsp/format.ts';
import { serve, encodeSource, readBody, viewUrl } from './server.ts';
import { viewerPage } from './view.ts';
import { VERSION } from '../version.ts';
import { saveEditorFiles } from './save.ts';
import { fetchImports } from '../browser.ts';
import { svgToPng } from '../integrations/png.ts';
import { keyValue, rendersTo, runFrom } from './from.ts';
import {
  COMMANDS,
  REPEATABLE,
  SHORT_FLAGS,
  UsageError,
  VALUE_FLAGS,
  checkFlags,
  commandHelp,
  commandHint,
  commandNamed,
  fullHelp,
  helpJson,
  overview,
  usageLine,
} from './help.ts';

interface Args {
  _: string[];
  [k: string]: string | boolean | string[];
}

interface Parsed {
  args: Args;
  /** every flag given, by its long name, to check against the command's options */
  flags: string[];
  /** a flag that takes a value but got none, or an unknown `-x` */
  problem?: string;
}

/**
 * `--name value`, `--name=value`, `-o value` and positionals. Which flags take a value and which repeat is read
 * from the help (`help.ts`), so a flag documented there parses the same everywhere.
 */
function parseArgs(argv: string[]): Parsed {
  const a: Args = { _: [] };
  const flags: string[] = [];
  let problem: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const s = argv[i];
    if (s === '-' || !s.startsWith('-')) {
      a._.push(s);
      continue;
    }
    let name: string;
    let value: string | true | undefined;
    if (s.startsWith('--')) {
      // split at the first `=` only: `--var=brand=violet` keeps `brand=violet` whole
      const eq = s.indexOf('=');
      name = eq < 0 ? s.slice(2) : s.slice(2, eq);
      value = eq < 0 ? undefined : s.slice(eq + 1);
    } else {
      const long = SHORT_FLAGS.get(s.slice(1));
      if (!long) {
        problem ??= `unknown option ${s}`;
        continue;
      }
      name = long;
    }
    if (value === undefined) {
      if (!VALUE_FLAGS.has(name)) {
        value = true;
      } else if (i + 1 < argv.length && (argv[i + 1] === '-' || !argv[i + 1].startsWith('-'))) {
        value = argv[++i];
      } else if (name === 'source') {
        // `-e` with nothing after it: an empty diagram
        value = '';
      } else {
        problem ??= `--${name} needs a value`;
        continue;
      }
    }
    flags.push(name);
    a[name] = REPEATABLE.has(name) && typeof value === 'string' ? [...list(a[name]), value] : value;
  }
  return { args: a, flags, problem };
}

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const list = (v: unknown): string[] => (Array.isArray(v) ? v : []);

function printDiagnostics(file: string, ds: { line: number; message: string; severity: string }[], prefix = '') {
  for (const d of ds) {
    process.stderr.write(`${file}:${d.line}: ${d.severity}: ${prefix}${d.message}\n`);
  }
}

function cmdRender(a: Args) {
  const file = a._[1];
  if (!file) {
    throw new UsageError('missing input file', 'render');
  }
  const n = wholeNumber(a, 'block', 0, 'render');
  let source = readInput(file);
  let at = 0;
  if (isMarkdown(file)) {
    const blocks = blocksOf(a, file, source);
    const b = blocks[n];
    if (!b) {
      throw new Error(
        blocks.length ? `${file} has no yuhwa block #${n} (it has ${blocks.length})` : `${file} has no yuhwa blocks`,
      );
    }
    ({ source, line: at } = b);
  }
  const out = str(a.out);
  if (a.text || a.ascii || /\.txt$/i.test(out ?? '')) {
    const t = renderText(source, { ...fileOpts(file), ascii: !!a.ascii });
    printDiagnostics(file, offsetLines(t.diagnostics, at));
    writeOut(out, t.text + '\n');
    if (!passes(t.diagnostics)) {
      process.exitCode = 1;
    }
    return;
  }
  const r = renderAs(a, file, source);
  printDiagnostics(file, offsetLines(r.diagnostics, at));
  const kind = a.html || /\.html?$/i.test(out ?? '') ? 'html' : a.png || /\.png$/i.test(out ?? '') ? 'png' : 'svg';
  if (kind === 'png') {
    writeOut(
      out,
      svgToPng(r.svg, { scale: Number(str(a.scale) ?? 2), fonts: list(a.font), systemFonts: !a['no-system-fonts'] }),
    );
  } else if (kind === 'html') {
    const title = r.diagram.settings.title ?? basename(file);
    writeOut(out, viewerPage(r.svg, { title, background: r.layout.theme.background }));
  } else {
    writeOut(out, r.svg + '\n');
  }
  if (!passes(r.diagnostics)) {
    process.exitCode = 1;
  }
}

/** sources given on the command line, by the name that stands for them in `a._` and in diagnostics */
const inline = new Map<string, string>();

/** no such file, but it reads as source: an arrow, a `--` edge or a newline */
const looksInline = (arg: string): boolean => !existsSync(arg) && /\n|->|<-|--|=>/.test(arg);

/** `-e`/`--source` and source-like arguments become named inline inputs */
function takeInline(a: Args): void {
  const given = typeof a.source === 'string' ? [stash(a.source)] : [];
  const args = a._.slice(1).map((x) => (x !== '-' && looksInline(x) ? stash(x) : x));
  a._ = [a._[0], ...given, ...args];
}

function stash(source: string): string {
  const name = inline.size ? `<source ${inline.size + 1}>` : '<source>';
  inline.set(name, source);
  return name;
}

/** what every diagram of this run shares: `--kit` files (false: `--no-kit`) and `--var` values */
let shared: { kit?: string[] | false; vars?: Record<string, string> } = {};

/** `--kit`, `--no-kit` and `--var name=value` */
function takeShared(a: Args): void {
  const vars: Record<string, string> = {};
  for (const pair of list(a.var)) {
    const variable = keyValue(pair);
    if (!variable) {
      throw new Error(`--var takes name=value, not "${pair}"`);
    }
    vars[variable[0].replace(/^\$/, '')] = variable[1];
  }
  const kits = list(a.kit).map((k) => resolve(k));
  shared = {
    kit: a['no-kit'] ? false : kits.length ? kits : undefined,
    vars: Object.keys(vars).length ? vars : undefined,
  };
}

const fileOpts = (file: string) => {
  const path = file === '-' || inline.has(file) ? undefined : file;
  return {
    resolve: diskResolve,
    file: path,
    kit: shared.kit === false ? undefined : (shared.kit ?? findKit(path)),
    vars: shared.vars,
  };
};

/**
 * `yuhwa themes`: every theme name, the built-in ones, then those of the
 * nearest kit. `yuhwa themes midnight` prints a theme as a `theme name`
 * definition with every key, ready to copy into a kit and change.
 */
function cmdThemes(a: Args) {
  // an empty diagram in the current folder: it holds the nearest kit's themes
  const kitThemes = parse('', fileOpts(resolve('kit-probe.yu'))).themes;
  const names = themeNames(kitThemes);
  const name = a._[1];
  if (!name) {
    return void process.stdout.write(names.join('\n') + '\n');
  }
  if (!names.includes(name)) {
    throw new Error(`unknown theme "${name}" (themes: ${names.join(', ')})`);
  }
  process.stdout.write(themeSource(name, kitThemes));
}

/** `--theme`: a theme name, or a theme file read from the current folder */
const themeOf = (a: Args): string | undefined => {
  const theme = str(a.theme);
  const file = theme ? themeFilePath(theme) : undefined;
  return file ? resolve(file) : theme;
};

/** what `-` reads in place of fd 0, set by `runCli` */
let stdinText: string | undefined;

const readInput = (file: string): string =>
  inline.get(file) ?? (file === '-' ? (stdinText ?? readFileSync(0, 'utf8')) : readFile(file));

/** a file's text, with a plain message for a missing file or a folder */
function readFile(file: string): string {
  const stat = statSync(file, { throwIfNoEntry: false });
  if (!stat) {
    throw new Error(`${file}: no such file`);
  }
  if (stat.isDirectory()) {
    throw new Error(`${file} is a folder, not a file`);
  }
  return readFileSync(file, 'utf8');
}

/** a flag that takes a whole number, such as `--port` or `--block` */
function wholeNumber(a: Args, name: string, fallback: number, command: string): number {
  const raw = str(a[name]);
  if (raw === undefined) {
    return fallback;
  }
  const n = Number(raw);
  if (!/^\d+$/.test(raw.trim()) || !Number.isSafeInteger(n)) {
    throw new UsageError(`--${name} takes a whole number, not "${raw}"`, command);
  }
  return n;
}

function writeOut(out: string | undefined, text: string | Uint8Array) {
  if (!out) {
    return void process.stdout.write(text);
  }
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(out, text);
  process.stderr.write(`wrote ${out}\n`);
}

/** block diagnostics carry block lines; `at` is the opening fence's page line */
const offsetLines = <D extends { line: number }>(ds: D[], at: number): D[] =>
  at ? ds.map((d) => ({ ...d, line: at + Math.max(d.line, 1) })) : ds;

/** `--scheme light|dark`: one side of a theme with a dark side, not both in one SVG */
const schemeOf = (a: Args): ColorScheme | undefined => {
  const scheme = str(a.scheme);
  return scheme === 'light' || scheme === 'dark' ? scheme : undefined;
};

/** render with the command's `--theme`, `--scheme` and the file's import resolver */
const renderAs = (a: Args, file: string, source: string) =>
  render(source, { theme: themeOf(a), scheme: schemeOf(a), ...fileOpts(file) });

/** the yuhwa blocks of a Markdown page, honouring `--lang` */
const blocksOf = (a: Args, file: string, source = readInput(file)) => pageBlocks(source, parseLanguages(a.lang));

/** `check` on a Markdown page: one report for the page, one entry per block */
function checkPage(file: string, a: Args) {
  const blocks = blocksOf(a, file);
  const diagnostics: { line: number; message: string; severity: string; block: number }[] = [];
  const counts = { nodes: 0, edges: 0, groups: 0, panels: 0 };
  const entries = blocks.map((b) => {
    const r = renderAs(a, file, b.source);
    for (const d of offsetLines(r.diagnostics, b.line)) {
      diagnostics.push({ ...d, block: b.index });
    }
    const n = stats(r.diagram);
    for (const k of Object.keys(counts) as (keyof typeof counts)[]) {
      counts[k] += n[k];
    }
    const { source: _, ...where } = b;
    return { ...where, ok: passes(r.diagnostics, !!a.strict), format: r.format, ...n };
  });
  const ok = entries.every((e) => e.ok);
  if (!ok) {
    process.exitCode = 1;
  }
  if (!a.json) {
    printDiagnostics(file, diagnostics);
    process.stderr.write(
      blocks.length
        ? `${file}: ${ok ? 'ok' : 'errors'} (markdown, ${blocks.length} block(s), ${diagnostics.length} diagnostic(s))\n`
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
function perFile(a: Args, cmd: string, one: (file: string) => object) {
  const files = a._.slice(1);
  if (!files.length) {
    throw new UsageError('missing input file', cmd);
  }
  const reports = files.map(one);
  if (a.json) {
    process.stdout.write(JSON.stringify(reports.length === 1 ? reports[0] : reports, null, 2) + '\n');
  }
}

function cmdCheck(a: Args) {
  perFile(a, 'check', (file) => {
    if (isMarkdown(file)) {
      return checkPage(file, a);
    }
    const r = renderAs(a, file, readInput(file));
    const ok = passes(r.diagnostics, !!a.strict);
    if (!ok) {
      process.exitCode = 1;
    }
    if (!a.json) {
      printDiagnostics(file, r.diagnostics);
      process.stderr.write(`${file}: ${ok ? 'ok' : 'errors'} (${r.format}, ${r.diagnostics.length} diagnostic(s))\n`);
    }
    return {
      file,
      ok,
      format: r.format,
      ...stats(r.diagram),
      diagnostics: r.diagnostics,
    };
  });
}

/** `check` plus hygiene and formatting; exit code 1 on any finding */
function cmdLint(a: Args) {
  const lintOne = (source: string, file: string, at = 0) => {
    const r = renderAs(a, file, source);
    return offsetLines([...r.diagnostics, ...(r.format === 'yuhwa' ? tidy(source, r.diagram) : [])], at);
  };
  perFile(a, 'lint', (file) => {
    let diagnostics: { line: number; message: string; severity: string; code?: string; block?: number }[];
    let fixed = false;
    const source = readInput(file);
    // where an unformatted file or block gets its warning
    let unformatted: { line: number; block?: number }[];
    let formatted: string;
    if (isMarkdown(file)) {
      const blocks = blocksOf(a, file, source);
      diagnostics = blocks.flatMap((b) => lintOne(b.source, file, b.line).map((d) => ({ ...d, block: b.index })));
      const page = formatPage(source, parseLanguages(a.lang));
      formatted = page.text;
      unformatted = page.changed.map((b) => ({ line: b.line, block: b.index }));
    } else {
      diagnostics = lintOne(source, file);
      formatted = format(source);
      unformatted = [{ line: 1 }];
    }
    if (formatted !== source) {
      if (a.fix && file !== '-') {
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
    diagnostics.sort((x, y) => x.line - y.line);
    if (diagnostics.length) {
      process.exitCode = 1;
    }
    if (!a.json) {
      printDiagnostics(file, diagnostics);
      process.stderr.write(
        `${file}: ${diagnostics.length ? `${diagnostics.length} finding(s)` : 'clean'}${fixed ? ', formatted' : ''}\n`,
      );
    }
    return { file, ok: !diagnostics.length, ...(fixed ? { fixed } : {}), diagnostics };
  });
}

function cmdConvert(a: Args) {
  const file = a._[1];
  if (!file) {
    throw new UsageError('missing input file', 'convert');
  }
  const r = toSource(readInput(file));
  printDiagnostics(file, r.diagnostics);
  if (!passes(r.diagnostics)) {
    return void (process.exitCode = 1);
  }
  writeOut(str(a.out), r.source);
}

/** `from git|files|sql|class|data|deps`: yuhwa source from the real thing, or the picture when -o names one */
function cmdFrom(a: Args) {
  const r = runFrom(a, readInput);
  const name = `<from ${a._[1]}>`;
  printDiagnostics(
    name,
    r.warnings.map((w) => ({ ...w, severity: 'warning' })),
  );
  const out = str(a.out);
  if (rendersTo(out) || a.text || a.ascii || a.png || a.html) {
    inline.set(name, r.source);
    a._ = ['render', name];
    return cmdRender(a);
  }
  writeOut(out, r.source);
}

function cmdUrl(a: Args) {
  const file = a._[1];
  if (!file) {
    throw new UsageError('missing input file', 'url');
  }
  const source = readInput(file);
  if (a.view) {
    return void process.stdout.write(`${viewUrl(source, str(a.base))}\n`);
  }
  const base = (str(a.base) ?? 'http://localhost:4749').replace(/\/$/, '');
  process.stdout.write(`${base}/yuhwa/svg/${encodeSource(source)}\n`);
}

function cmdMd(a: Args) {
  const files = a._.slice(1);
  if (!files.length) {
    throw new UsageError('missing Markdown file', 'md');
  }
  for (const file of files) {
    const md = readFile(file);
    const res = processMarkdown(md, {
      outDir: str(a['out-dir']),
      baseName: basename(file, extname(file)).toLowerCase(),
      dark: !!a.dark,
      keepFences: !!a['keep-fences'],
      view: a.view ? (src: string) => viewUrl(src, str(a.view)) : undefined,
      ...fileOpts(file),
    });
    for (const d of res.diagnostics) {
      process.stderr.write(`${file} [${d.block}]:${d.line}: ${d.severity}: ${d.message}\n`);
    }
    if (!passes(res.diagnostics)) {
      process.exitCode = 1;
    }
    const base = dirname(resolve(file));
    for (const f of res.files) {
      const p = join(base, f.path);
      mkdirSync(dirname(p), { recursive: true });
      if (!existsSync(p) || readFileSync(p, 'utf8') !== f.svg) {
        writeFileSync(p, f.svg);
      }
    }
    if (res.markdown !== md) {
      writeFileSync(file, res.markdown);
    }
    process.stderr.write(`${file}: ${res.blocks.length} diagram(s)\n`);
  }
}

function editorDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const p of [join(here, 'editor'), join(here, '..', 'dist', 'editor')]) {
    if (existsSync(join(p, 'index.html'))) {
      return p;
    }
  }
  throw new Error('editor assets not found — run `npm run build` first');
}

function openBrowser(url: string) {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).unref();
}

/** the file `edit` opens: `flow` is `flow.yu` when no file `flow` exists */
function editTarget(a: Args): string {
  const given = a._[1];
  if (!given) {
    throw new UsageError('missing file to edit', 'edit');
  }
  if (a._.length > 2) {
    throw new UsageError(`edit opens one file, not ${a._.length - 1}`, 'edit');
  }
  return !existsSync(given) && !extname(given) ? `${given}.yu` : given;
}

/** how many yuhwa blocks the page has; throws when `--block` names none */
function checkEditBlock(file: string, blockIdx: number): number {
  const count = findBlocks(readFile(file)).length;
  if (!count) {
    throw new Error(`${file} has no yuhwa blocks: add a \`\`\`yuhwa fence first`);
  }
  if (blockIdx >= count) {
    throw new UsageError(
      `${file} has no yuhwa block #${blockIdx} (it has ${count}: --block 0${count > 1 ? ` to ${count - 1}` : ''})`,
      'edit',
    );
  }
  return count;
}

function cmdEdit(a: Args) {
  const file = editTarget(a);
  const isMd = isMarkdown(file);
  const blockIdx = wholeNumber(a, 'block', 0, 'edit');
  const firstPort = wholeNumber(a, 'port', 4747, 'edit');
  if (!existsSync(file)) {
    if (isMd) {
      throw new Error(`${file}: no such file`);
    }
    if (!existsSync(dirname(resolve(file)))) {
      throw new Error(`${dirname(file)}: no such folder`);
    }
    writeFileSync(file, 'direction: right\n\nhello "Hello" -> world "World"\n');
    process.stderr.write(`created ${file}\n`);
  } else if (statSync(file).isDirectory()) {
    throw new Error(`${file} is a folder: give a .yu or Markdown file`);
  }
  const blockCount = isMd ? checkEditBlock(file, blockIdx) : 0;
  const dir = editorDir();

  const base = dirname(resolve(file));
  const readSource = () => {
    const text = readFileSync(file, 'utf8');
    return isMd ? findBlocks(text)[blockIdx].source : text;
  };
  const mainName = isMd ? `${basename(file)} #${blockIdx}` : basename(file);
  const loaded = new Set<string>();

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    // only this machine's browser: a foreign Host is DNS rebinding, a foreign Origin another site
    const local = (h?: string) => !!h && /^(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(h.replace(/^https?:\/\//, ''));
    if (!local(req.headers.host) || (req.headers.origin && !local(req.headers.origin))) {
      res.statusCode = 403;
      res.end('forbidden');
      return;
    }
    if (url.pathname === '/api/source') {
      if (req.method === 'GET') {
        let source: string;
        try {
          source = readSource();
        } catch (e) {
          // the file was deleted or the markdown block is gone: report it, keep serving
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(e) }));
          return;
        }
        // imported files load as extra tabs; paths stay relative to the main file
        void fetchImports(
          source,
          basename(file),
          async (p) => diskResolve(join(base, p)) ?? Promise.reject(new Error(`cannot import ${p}`)),
        )
          .then((files) => {
            // the kit the diagram shares opens as a tab too, and saves back
            const kitPath = findKit(file);
            const kit = kitPath && relative(base, kitPath).split(sep).join('/');
            if (kit) {
              files[kit] = readFileSync(kitPath, 'utf8');
            }
            for (const p of Object.keys(files)) {
              loaded.add(p);
            }
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ source, files, kit, name: mainName, mtime: statSync(file).mtimeMs }));
          })
          .catch((e: unknown) => {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: String(e) }));
          });
        return;
      }
      if (req.method === 'PUT') {
        readBody(req, 16 << 20)
          .then((body) => {
            const j = JSON.parse(body) as { source?: string; files?: Record<string, string> };
            const written = saveEditorFiles(file, mainName, isMd ? blockIdx : undefined, loaded, j);
            res.end(JSON.stringify({ ok: true, written }));
          })
          .catch((e) => {
            res.statusCode = e.status ?? 400;
            res.end(JSON.stringify({ error: String(e) }));
          });
        return;
      }
    }
    const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const p = join(dir, name);
    if (!p.startsWith(dir + sep) || !existsSync(p) || statSync(p).isDirectory()) {
      res.statusCode = 404;
      res.end('not found');
      return;
    }
    res.setHeader(
      'content-type',
      name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html; charset=utf-8',
    );
    res.end(readFileSync(p));
  });
  // a taken default port moves on to the next free one; a port asked for with --port does not
  const portGiven = a.port !== undefined;
  const listen = (port: number) => {
    const failed = (e: NodeJS.ErrnoException) => {
      if (e.code === 'EADDRINUSE' && !portGiven && port < firstPort + 20) {
        return listen(port + 1);
      }
      process.stderr.write(
        `yuhwa edit: ${e.code === 'EADDRINUSE' ? `port ${port} is in use (pick another with --port)` : e.message}\n`,
      );
      process.exitCode = 1;
    };
    server.once('error', failed);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', failed);
      const url = `http://127.0.0.1:${port}/?server=1`;
      const which =
        blockCount > 1 ? ` (block #${blockIdx} of ${blockCount}; --block n edits another)` : isMd ? ' (block #0)' : '';
      process.stderr.write(
        `editing ${file}${which}\n  ${url}\n` +
          `${a['no-open'] ? 'open the URL in your browser; ' : ''}saving writes the file. ctrl+c to stop\n`,
      );
      if (!a['no-open']) {
        openBrowser(url);
      }
    });
  };
  listen(firstPort);
}

/** the commands that take diagram source on the command line */
const TAKES_INLINE = new Set(['render', 'check', 'convert', 'url']);

/** `yuhwa help [command|all]` */
function cmdHelp(topic: string | undefined, json: boolean) {
  const name = topic && topic !== 'all' ? commandNamed(topic) : undefined;
  if (topic && topic !== 'all' && !name) {
    throw new UsageError(`no command "${topic}"${commandHint(topic)}`);
  }
  if (json) {
    return void process.stdout.write(JSON.stringify(helpJson(name), null, 2) + '\n');
  }
  if (!topic) {
    return void process.stdout.write(overview());
  }
  if (topic === 'all') {
    return void process.stdout.write(fullHelp());
  }
  process.stdout.write(commandHelp(name!));
}

/** the command to run: a file or diagram source in place of a command, or `-e` alone, is `render` */
function commandOf(a: Args): string | undefined {
  const first = a._[0];
  if (first ? !commandNamed(first) && (existsSync(first) || looksInline(first)) : typeof a.source === 'string') {
    a._.unshift('render');
  }
  const given = a._[0];
  if (given === undefined || given === 'help' || given === 'version') {
    return given;
  }
  const cmd = commandNamed(given);
  if (!cmd) {
    // a path is a missing file; a word is a mistyped command
    throw /[./\\]/.test(given)
      ? new Error(`${given}: no such file`)
      : new UsageError(`unknown command "${given}"${commandHint(given)}`);
  }
  a._[0] = cmd;
  return cmd;
}

function main(argv = process.argv.slice(2)) {
  const { args: a, flags, problem } = parseArgs(argv);
  let cmd: string | undefined;
  try {
    cmd = commandOf(a);
    if (a.version || cmd === 'version') {
      return void process.stdout.write(VERSION + '\n');
    }
    if (cmd === 'help' || (!cmd && a.help)) {
      return cmdHelp(a._[1], Boolean(a.json));
    }
    if (!cmd) {
      return void process.stdout.write(overview());
    }
    if (a.help) {
      return void process.stdout.write(a.json ? JSON.stringify(helpJson(cmd), null, 2) + '\n' : commandHelp(cmd));
    }
    if (problem) {
      throw new UsageError(problem, cmd);
    }
    checkFlags(cmd, flags);
    takeShared(a);
    if (TAKES_INLINE.has(cmd)) {
      takeInline(a);
    }
    if (cmd === 'render') {
      cmdRender(a);
    } else if (cmd === 'md') {
      cmdMd(a);
    } else if (cmd === 'edit') {
      cmdEdit(a);
    } else if (cmd === 'check') {
      cmdCheck(a);
    } else if (cmd === 'lint') {
      cmdLint(a);
    } else if (cmd === 'convert') {
      cmdConvert(a);
    } else if (cmd === 'from') {
      cmdFrom(a);
    } else if (cmd === 'url') {
      cmdUrl(a);
    } else if (cmd === 'serve') {
      serve(wholeNumber(a, 'port', 4749, 'serve'), str(a.host) ?? '127.0.0.1');
    } else if (cmd === 'guide') {
      process.stdout.write(GUIDE);
    } else if (cmd === 'themes') {
      cmdThemes(a);
    } else {
      throw new Error(`unknown command "${cmd}"`);
    }
  } catch (e) {
    const usage = e instanceof UsageError;
    if (a.json) {
      // an agent asked for JSON: the failure is JSON as well, on stdout where it reads the report
      const command = usage ? (e.command ?? cmd) : cmd;
      const error = { message: (e as Error).message, kind: usage ? 'usage' : 'error', command };
      process.stdout.write(JSON.stringify({ ok: false, error }, null, 2) + '\n');
    }
    process.stderr.write(errorText(e, cmd));
    process.exitCode = usage ? 2 : 1;
  }
}

/** an error as printed: a usage error names the command and how to call it */
function errorText(e: unknown, cmd: string | undefined): string {
  const message = (e as Error).message;
  if (!(e instanceof UsageError)) {
    return `yuhwa: ${message}\n`;
  }
  const command = e.command ?? (cmd && COMMANDS[cmd] ? cmd : undefined);
  return command
    ? `yuhwa ${command}: ${message}\n${usageLine(command)}\nrun 'yuhwa help ${command}' for every option\n`
    : `yuhwa: ${message}\nrun 'yuhwa --help' for the commands\n`;
}

export interface CliRun {
  code: number;
  stdout: string;
  stderr: string;
  /** stdout as bytes, for `--png` */
  bytes: Buffer;
}

/**
 * Run the CLI in this process and capture what it prints: the exit code it would
 * set, stdout and stderr. For the synchronous commands only (not `edit`, `serve`).
 */
export function runCli(argv: string[], opts: { stdin?: string; cwd?: string } = {}): CliRun {
  const out: Buffer[] = [];
  const err: Buffer[] = [];
  const capture =
    (into: Buffer[]) =>
    (chunk: string | Uint8Array): boolean => {
      into.push(Buffer.from(chunk));
      return true;
    };
  const { stdout, stderr } = process;
  const writes = [stdout.write, stderr.write] as const;
  const code = process.exitCode;
  const cwd = process.cwd();
  stdout.write = capture(out) as typeof stdout.write;
  stderr.write = capture(err) as typeof stderr.write;
  process.exitCode = 0;
  inline.clear();
  stdinText = opts.stdin ?? '';
  try {
    if (opts.cwd) {
      process.chdir(opts.cwd);
    }
    main(argv);
    const bytes = Buffer.concat(out);
    return {
      code: Number(process.exitCode ?? 0),
      stdout: bytes.toString('utf8'),
      stderr: Buffer.concat(err).toString('utf8'),
      bytes,
    };
  } finally {
    [stdout.write, stderr.write] = writes;
    process.exitCode = code;
    process.chdir(cwd);
    stdinText = undefined;
    inline.clear();
  }
}

/** run as the bin (or `node src/cli/index.ts`), not when imported */
const isMain =
  (import.meta as { main?: boolean }).main ??
  (!!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)));
if (isMain) {
  main();
}
