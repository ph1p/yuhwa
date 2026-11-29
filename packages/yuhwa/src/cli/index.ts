#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { diskResolve } from '../integrations/node.ts';
import { createServer } from 'node:http';
import { dirname, join, resolve, basename, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { render, toSource, THEME_NAMES } from '../index.ts';
import { findBlocks, processMarkdown, replaceBlockSource } from '../markdown.ts';
import { GUIDE } from '../core/guide.ts';
import { serve, encodeSource } from './server.ts';
import { fetchImports } from '../browser.ts';

/** package version: package.json sits one level up from dist/, two from src/cli/ */
const VERSION: string = (() => {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const up of ['..', '../..']) {
    try {
      return JSON.parse(readFileSync(join(here, up, 'package.json'), 'utf8')).version;
    } catch {}
  }
  return 'unknown';
})();

const HELP = `yuhwa — diagrams that look good and stay where you put them

Usage
  yuhwa render <file|-> [-o out.svg] [--theme name]
  yuhwa check <file|-...> [--json]
  yuhwa convert <file.mmd|file.json|-> [-o out.yuhwa]
  yuhwa md <file.md...> [--out-dir diagrams] [--dark] [--keep-fences]
  yuhwa edit <file.yuhwa|file.md> [--block n] [--port 4747] [--no-open]
  yuhwa serve [--port 4749] [--host 127.0.0.1]
  yuhwa url <file|-> [--base http://localhost:4749]
  yuhwa <file>                 same as yuhwa render <file>
  yuhwa guide                  language reference for AI tools (alias: llms)
  yuhwa themes
  yuhwa --version | -v
  yuhwa --help | -h

Input can be yuhwa, a Mermaid flowchart or JSON; the format is detected.

render   Render one diagram to SVG (stdout unless -o is given).
check    Validate without rendering. --json prints machine-readable diagnostics.
convert  Turn a Mermaid flowchart or JSON diagram into yuhwa source.
md       Render every yuhwa block in Markdown files, write the SVGs and
         insert or update the image reference below each block.
edit     Open the visual editor in your browser. Drag boxes, bend edges,
         move labels; saving writes the layout back into your file.
serve    HTTP render service: <img src="http://host/svg?src=..."> anywhere.
url      Print an embeddable image URL for a diagram (for \`serve\`).
guide    Print the language reference (same as llms.txt). AI agents: read
         this first, then write source and run \`check --json\` until it is clean.
`;

interface Args {
  _: string[];
  [k: string]: string | boolean | string[];
}

function parseArgs(argv: string[]): Args {
  const a: Args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const s = argv[i];
    if (s === '-o') a.out = argv[++i];
    else if (s === '-h') a.help = true;
    else if (s === '-v') a.version = true;
    else if (s.startsWith('--')) {
      const [k, v] = s.slice(2).split('=', 2);
      if (v !== undefined) a[k] = v;
      else if (
        argv[i + 1] &&
        !argv[i + 1].startsWith('-') &&
        ['theme', 'out', 'out-dir', 'block', 'port', 'host', 'base'].includes(k)
      )
        a[k] = argv[++i];
      else a[k] = true;
    } else a._.push(s);
  }
  return a;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

function printDiagnostics(file: string, ds: { line: number; message: string; severity: string }[], prefix = '') {
  for (const d of ds) process.stderr.write(`${file}:${d.line}: ${d.severity}: ${prefix}${d.message}\n`);
}

function cmdRender(a: Args) {
  const file = a._[1];
  if (!file) throw new Error('render: missing input file');
  const r = render(readInput(file), { theme: str(a.theme), ...fileOpts(file) });
  printDiagnostics(file, r.diagnostics);
  writeOut(str(a.out), r.svg + '\n');
  if (r.diagnostics.some((d) => d.severity === 'error')) process.exitCode = 1;
}

const fileOpts = (file: string) => ({ resolve: diskResolve, file: file === '-' ? undefined : file });

const readInput = (file: string) => (file === '-' ? readFileSync(0, 'utf8') : readFileSync(file, 'utf8'));

function writeOut(out: string | undefined, text: string) {
  if (!out) return void process.stdout.write(text);
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(out, text);
  process.stderr.write(`wrote ${out}\n`);
}

function cmdCheck(a: Args) {
  const files = a._.slice(1);
  if (!files.length) throw new Error('check: missing input file');
  const reports = files.map((file) => {
    const r = render(readInput(file), { theme: str(a.theme), ...fileOpts(file) });
    const ok = !r.diagnostics.some((d) => d.severity === 'error');
    if (!ok) process.exitCode = 1;
    const { nodes, edges, groups } = r.diagram;
    if (!a.json) {
      printDiagnostics(file, r.diagnostics);
      process.stderr.write(`${file}: ${ok ? 'ok' : 'errors'} (${r.format}, ${r.diagnostics.length} diagnostic(s))\n`);
    }
    return {
      file,
      ok,
      format: r.format,
      nodes: nodes.size,
      edges: edges.length,
      groups: groups.size,
      diagnostics: r.diagnostics,
    };
  });
  // one file: one object (unchanged shape); several: an array
  if (a.json) process.stdout.write(JSON.stringify(reports.length === 1 ? reports[0] : reports, null, 2) + '\n');
}

function cmdConvert(a: Args) {
  const file = a._[1];
  if (!file) throw new Error('convert: missing input file');
  const r = toSource(readInput(file));
  printDiagnostics(file, r.diagnostics);
  if (r.diagnostics.some((d) => d.severity === 'error')) return void (process.exitCode = 1);
  writeOut(str(a.out), r.source);
}

function cmdUrl(a: Args) {
  const file = a._[1];
  if (!file) throw new Error('url: missing input file');
  const base = (str(a.base) ?? 'http://localhost:4749').replace(/\/$/, '');
  process.stdout.write(`${base}/yuhwa/svg/${encodeSource(readInput(file))}\n`);
}

function cmdMd(a: Args) {
  const files = a._.slice(1);
  if (!files.length) throw new Error('md: missing markdown file');
  for (const file of files) {
    const md = readFileSync(file, 'utf8');
    const res = processMarkdown(md, {
      outDir: str(a['out-dir']),
      baseName: basename(file, extname(file)).toLowerCase(),
      dark: !!a.dark,
      keepFences: !!a['keep-fences'],
      ...fileOpts(file),
    });
    for (const d of res.diagnostics)
      process.stderr.write(`${file} [${d.block}]:${d.line}: ${d.severity}: ${d.message}\n`);
    if (res.diagnostics.some((d) => d.severity === 'error')) process.exitCode = 1;
    const base = dirname(resolve(file));
    for (const f of res.files) {
      const p = join(base, f.path);
      mkdirSync(dirname(p), { recursive: true });
      if (!existsSync(p) || readFileSync(p, 'utf8') !== f.svg) writeFileSync(p, f.svg);
    }
    if (res.markdown !== md) writeFileSync(file, res.markdown);
    process.stderr.write(`${file}: ${res.blocks.length} diagram(s)\n`);
  }
}

function editorDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const p of [join(here, 'editor'), join(here, '..', 'dist', 'editor')])
    if (existsSync(join(p, 'index.html'))) return p;
  throw new Error('editor assets not found — run `npm run build` first');
}

function openBrowser(url: string) {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).unref();
}

function cmdEdit(a: Args) {
  const file = a._[1];
  if (!file) throw new Error('edit: missing file');
  const isMd = /\.(md|markdown|mdx)$/i.test(file);
  if (!existsSync(file)) {
    if (isMd) throw new Error(`${file} does not exist`);
    writeFileSync(file, 'direction: right\n\nhello "Hello" -> world "World"\n');
  }
  const blockIdx = Number(str(a.block) ?? 0);
  if (isMd && !findBlocks(readFileSync(file, 'utf8'))[blockIdx])
    throw new Error(`${file} has no yuhwa block #${blockIdx}`);
  const dir = editorDir();
  const port = Number(str(a.port) ?? 4747);

  const base = dirname(resolve(file));
  const readSource = () => {
    const text = readFileSync(file, 'utf8');
    return isMd ? findBlocks(text)[blockIdx].source : text;
  };
  const writeSource = (src: string) => {
    if (!isMd) return writeFileSync(file, src);
    const md = replaceBlockSource(readFileSync(file, 'utf8'), blockIdx, src);
    const res = processMarkdown(md, { baseName: basename(file, extname(file)).toLowerCase() });
    for (const f of res.files) {
      mkdirSync(dirname(join(base, f.path)), { recursive: true });
      writeFileSync(join(base, f.path), f.svg);
    }
    writeFileSync(file, res.markdown);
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
        const source = readSource();
        // imported files load as extra tabs; paths stay relative to the main file
        void fetchImports(
          source,
          basename(file),
          async (p) => diskResolve(join(base, p)) ?? Promise.reject(new Error(`cannot import ${p}`)),
        ).then((files) => {
          for (const p of Object.keys(files)) loaded.add(p);
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ source, files, name: mainName, mtime: statSync(file).mtimeMs }));
        });
        return;
      }
      if (req.method === 'PUT') {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          try {
            const j = JSON.parse(body) as { source?: string; files?: Record<string, string> };
            if (typeof j.source === 'string') writeSource(j.source);
            const written: string[] = [];
            for (const [name, text] of Object.entries(j.files ?? {})) {
              if (name === mainName) {
                if (text !== readSource()) (writeSource(text), written.push(name));
                continue;
              }
              // only files the editor was handed may be written back
              if (!loaded.has(name)) throw new Error(`${name} is not part of this diagram`);
              const p = join(base, name);
              if (!existsSync(p) || readFileSync(p, 'utf8') !== text) (writeFileSync(p, text), written.push(name));
            }
            res.end(JSON.stringify({ ok: true, written }));
          } catch (e) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: String(e) }));
          }
        });
        return;
      }
    }
    const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const p = join(dir, name);
    if (!p.startsWith(dir) || !existsSync(p) || statSync(p).isDirectory()) {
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
  server.listen(port, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${port}/?server=1`;
    process.stderr.write(`editing ${file}${isMd ? ` (block #${blockIdx})` : ''} — ${url}\nctrl+c to stop\n`);
    if (!a['no-open']) openBrowser(url);
  });
}

function main() {
  const a = parseArgs(process.argv.slice(2));
  const cmd = a._[0];
  try {
    if (a.version || cmd === 'version') process.stdout.write(VERSION + '\n');
    else if (!cmd || cmd === 'help' || a.help) process.stdout.write(HELP);
    else if (cmd === 'render') cmdRender(a);
    else if (cmd === 'md') cmdMd(a);
    else if (cmd === 'edit') cmdEdit(a);
    else if (cmd === 'check') cmdCheck(a);
    else if (cmd === 'convert') cmdConvert(a);
    else if (cmd === 'url') cmdUrl(a);
    else if (cmd === 'serve') serve(Number(str(a.port) ?? 4749), str(a.host) ?? '127.0.0.1');
    else if (cmd === 'guide' || cmd === 'llms') process.stdout.write(GUIDE);
    else if (cmd === 'themes') process.stdout.write(THEME_NAMES.join('\n') + '\n');
    else if (existsSync(cmd)) cmdRender({ ...a, _: ['render', ...a._] });
    else throw new Error(`unknown command "${cmd}"`);
  } catch (e) {
    process.stderr.write(`yuhwa: ${(e as Error).message}\n`);
    process.exitCode = 1;
  }
}

main();
