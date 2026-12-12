#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, realpathSync } from 'node:fs';
import { diskResolve, sharedFor } from '../integrations/node.ts';
import { themeFilePath } from '../core/path.ts';
import { createServer } from 'node:http';
import { dirname, join, relative, resolve, basename, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkFit, parse, render, renderText, toSource, themeNames, themeSource, type ColorScheme } from '../index.ts';
import { findBlocks, isMarkdown, pageBlocks, processMarkdown } from '../markdown.ts';
import { parseLanguages } from './blocks.ts';
import { stats, passes } from './report.ts';
import { guide, guideKinds, guideFor } from '../core/guide.ts';
import { loadPlugins } from '../integrations/plugins.ts';
import { registry } from '../core/plugin.ts';
import { tidy } from '../core/tidy.ts';
import { format, formatPage } from '../lsp/format.ts';
import { serve, encodeSource, readBody, viewUrl } from './server.ts';
import { viewerPage } from './view.ts';
import { VERSION } from '../version.ts';
import { saveEditorFiles } from './save.ts';
import { openBrowser } from './open.ts';
import { fetchImports } from '../files.ts';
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
  [key: string]: string | boolean | string[];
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
  const args: Args = { _: [] };
  const flags: string[] = [];
  let problem: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-' || !arg.startsWith('-')) {
      args._.push(arg);
      continue;
    }
    let name: string;
    let value: string | true | undefined;
    if (arg.startsWith('--')) {
      // split at the first `=` only: `--var=brand=violet` keeps `brand=violet` whole
      const equals = arg.indexOf('=');
      name = equals < 0 ? arg.slice(2) : arg.slice(2, equals);
      value = equals < 0 ? undefined : arg.slice(equals + 1);
    } else {
      const long = SHORT_FLAGS.get(arg.slice(1));
      if (!long) {
        problem ??= `unknown option ${arg}`;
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
    args[name] = REPEATABLE.has(name) && typeof value === 'string' ? [...list(args[name]), value] : value;
  }
  return { args, flags, problem };
}

const str = (value: unknown) => (typeof value === 'string' ? value : undefined);
const list = (value: unknown): string[] => (Array.isArray(value) ? value : []);

function printDiagnostics(
  file: string,
  diagnostics: { line: number; message: string; severity: string }[],
  prefix = '',
) {
  for (const diagnostic of diagnostics) {
    process.stderr.write(`${file}:${diagnostic.line}: ${diagnostic.severity}: ${prefix}${diagnostic.message}\n`);
  }
}

function cmdRender(args: Args) {
  const file = args._[1];
  if (!file) {
    throw new UsageError('missing input file', 'render');
  }
  const blockIndex = wholeNumber(args, 'block', 0, 'render');
  let source = readInput(file);
  let at = 0;
  if (isMarkdown(file)) {
    const blocks = blocksOf(args, file, source);
    const block = blocks[blockIndex];
    if (!block) {
      throw new Error(
        blocks.length
          ? `${file} has no yuhwa block #${blockIndex} (it has ${blocks.length})`
          : `${file} has no yuhwa blocks`,
      );
    }
    ({ source, line: at } = block);
  }
  const out = str(args.out);
  if (args.text || args.ascii || /\.txt$/i.test(out ?? '')) {
    const drawn = renderText(source, { ...fileOpts(file), ascii: !!args.ascii });
    printDiagnostics(file, offsetLines(drawn.diagnostics, at));
    writeOut(out, drawn.text + '\n');
    if (!passes(drawn.diagnostics)) {
      process.exitCode = 1;
    }
    return;
  }
  const result = renderAs(args, file, source);
  printDiagnostics(file, offsetLines(result.diagnostics, at));
  const kind =
    args.html || /\.html?$/i.test(out ?? '') ? 'html' : args.png || /\.png$/i.test(out ?? '') ? 'png' : 'svg';
  if (kind === 'png') {
    writeOut(
      out,
      svgToPng(result.svg, {
        scale: Number(str(args.scale) ?? 2),
        fonts: list(args.font),
        systemFonts: !args['no-system-fonts'],
      }),
    );
  } else if (kind === 'html') {
    const title = result.diagram.settings.title ?? basename(file);
    writeOut(out, viewerPage(result.svg, { title, background: result.layout.theme.background }));
  } else {
    writeOut(out, result.svg + '\n');
  }
  if (!passes(result.diagnostics)) {
    process.exitCode = 1;
  }
}

/** sources given on the command line, by the name that stands for them in `a._` and in diagnostics */
const inline = new Map<string, string>();

/** no such file, but it reads as source: an arrow, a `--` edge or a newline */
const looksInline = (arg: string) => !existsSync(arg) && /\n|->|<-|--|=>/.test(arg);

/** `-e`/`--source` and source-like arguments become named inline inputs */
function takeInline(args: Args) {
  const given = typeof args.source === 'string' ? [stash(args.source)] : [];
  const rest = args._.slice(1).map((arg) => (arg !== '-' && looksInline(arg) ? stash(arg) : arg));
  args._ = [args._[0], ...given, ...rest];
}

function stash(source: string) {
  const name = inline.size ? `<source ${inline.size + 1}>` : '<source>';
  inline.set(name, source);
  return name;
}

/** what every diagram of this run shares: `--kit` files (false: `--no-kit`) and `--var` values */
let shared: { kit?: string[] | false; vars?: Record<string, string> } = {};

/** `--kit`, `--no-kit` and `--var name=value` */
function takeShared(args: Args) {
  const vars: Record<string, string> = {};
  for (const pair of list(args.var)) {
    const variable = keyValue(pair);
    if (!variable) {
      throw new Error(`--var takes name=value, not "${pair}"`);
    }
    vars[variable[0].replace(/^\$/, '')] = variable[1];
  }
  const kits = list(args.kit).map((kit) => resolve(kit));
  shared = {
    kit: args['no-kit'] ? false : kits.length ? kits : undefined,
    vars: Object.keys(vars).length ? vars : undefined,
  };
}

const fileOpts = (file: string) => {
  const path = file === '-' || inline.has(file) ? undefined : file;
  // --kit and --var win over the config's
  return sharedFor({ resolve: diskResolve, file: path, kit: shared.kit, vars: shared.vars }, path);
};

/**
 * `yuhwa themes`: every theme name, the built-in ones, then those of the
 * nearest kit. `yuhwa themes midnight` prints a theme as a `theme name`
 * definition with every key, ready to copy into a kit and change.
 */
function cmdThemes(args: Args) {
  // an empty diagram in the current folder: it holds the nearest kit's themes
  const kitThemes = parse('', fileOpts(resolve('kit-probe.yu'))).themes;
  const names = themeNames(kitThemes);
  const name = args._[1];
  if (!name) {
    return void process.stdout.write(names.join('\n') + '\n');
  }
  if (!names.includes(name)) {
    throw new Error(`unknown theme "${name}" (themes: ${names.join(', ')})`);
  }
  process.stdout.write(themeSource(name, kitThemes));
}

/** `--theme`: a theme name, or a theme file read from the current folder */
const themeOf = (args: Args) => {
  const theme = str(args.theme);
  const file = theme ? themeFilePath(theme) : undefined;
  return file ? resolve(file) : theme;
};

/** what `-` reads in place of fd 0, set by `runCli` */
let stdinText: string | undefined;

const readInput = (file: string) =>
  inline.get(file) ?? (file === '-' ? (stdinText ?? readFileSync(0, 'utf8')) : readFile(file));

/** a file's text, with a plain message for a missing file or a folder */
function readFile(file: string) {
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
function wholeNumber(args: Args, name: string, fallback: number, command: string) {
  const raw = str(args[name]);
  if (raw === undefined) {
    return fallback;
  }
  const value = Number(raw);
  if (!/^\d+$/.test(raw.trim()) || !Number.isSafeInteger(value)) {
    throw new UsageError(`--${name} takes a whole number, not "${raw}"`, command);
  }
  return value;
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
const offsetLines = <D extends { line: number }>(diagnostics: D[], at: number): D[] =>
  at ? diagnostics.map((diagnostic) => ({ ...diagnostic, line: at + Math.max(diagnostic.line, 1) })) : diagnostics;

/** `--scheme light|dark`: one side of a theme with a dark side, not both in one SVG */
const schemeOf = (args: Args): ColorScheme | undefined => {
  const scheme = str(args.scheme);
  return scheme === 'light' || scheme === 'dark' ? scheme : undefined;
};

/** render with the command's `--theme`, `--scheme` and the file's import resolver */
const renderAs = (args: Args, file: string, source: string) =>
  render(source, { theme: themeOf(args), scheme: schemeOf(args), ...fileOpts(file) });

/** `renderAs`, with the layout lint's findings added under `--fit` */
function checkAs(args: Args, file: string, source: string) {
  const result = renderAs(args, file, source);
  return args.fit
    ? { ...result, diagnostics: [...result.diagnostics, ...checkFit(result.svg, result.diagram)] }
    : result;
}

/** the yuhwa blocks of a Markdown page, honouring `--lang` */
const blocksOf = (args: Args, file: string, source = readInput(file)) => pageBlocks(source, parseLanguages(args.lang));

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

/** `plugins` lists the registered plugins and what each adds */
function cmdPlugins(args: Args) {
  const plugins = registry.plugins.map((plugin) => ({
    name: plugin.name,
    description: plugin.description,
    panels: (plugin.panels ?? []).map((panel) => panel.name),
    statements: (plugin.statements ?? []).map((statement) => statement.keyword),
    themes: (plugin.themes ?? []).map((theme) => theme.name),
  }));
  if (args.json) {
    return void process.stdout.write(JSON.stringify(plugins, null, 2) + '\n');
  }
  const lines = plugins.map((plugin) => {
    const adds = [
      ...plugin.panels,
      ...plugin.statements.map((keyword) => `${keyword} (statement)`),
      ...plugin.themes.map((theme) => `${theme} (theme)`),
    ];
    const about = [plugin.description?.replace(/\.$/, ''), adds.length ? `adds ${adds.join(', ')}` : '']
      .filter(Boolean)
      .join('; ');
    return about ? `${plugin.name}: ${about}` : plugin.name;
  });
  process.stdout.write(lines.join('\n') + '\n');
}

/** `guide` prints the whole reference, `guide <kind>` one panel kind in full */
function cmdGuide(args: Args) {
  const kind = args._[1];
  if (kind === undefined) {
    process.stdout.write(guide());
    return;
  }
  const page = guideFor(String(kind));
  if (!page) {
    throw new UsageError(`unknown panel kind "${kind}" (one of: ${guideKinds().join(', ')})`, 'guide');
  }
  process.stdout.write(page);
}

function cmdCheck(args: Args) {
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
        `${file}: ${ok ? 'ok' : 'errors'} (${result.format}, ${result.diagnostics.length} diagnostic(s))\n`,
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
function cmdLint(args: Args) {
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

function cmdConvert(args: Args) {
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
function cmdFrom(args: Args) {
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

function cmdUrl(args: Args) {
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

function cmdMd(args: Args) {
  const files = args._.slice(1);
  if (!files.length) {
    throw new UsageError('missing Markdown file', 'md');
  }
  for (const file of files) {
    const md = readFile(file);
    const result = processMarkdown(md, {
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
    if (result.markdown !== md) {
      writeFileSync(file, result.markdown);
    }
    process.stderr.write(`${file}: ${result.blocks.length} diagram(s)\n`);
  }
}

function editorDir() {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const folder of [join(here, 'editor'), join(here, '..', 'dist', 'editor')]) {
    if (existsSync(join(folder, 'index.html'))) {
      return folder;
    }
  }
  throw new Error('editor assets not found — run `npm run build` first');
}

/** the file `edit` opens: `flow` is `flow.yu` when no file `flow` exists */
function editTarget(args: Args) {
  const given = args._[1];
  if (!given) {
    throw new UsageError('missing file to edit', 'edit');
  }
  if (args._.length > 2) {
    throw new UsageError(`edit opens one file, not ${args._.length - 1}`, 'edit');
  }
  return !existsSync(given) && !extname(given) ? `${given}.yu` : given;
}

/** how many yuhwa blocks the page has; throws when `--block` names none */
function checkEditBlock(file: string, blockIdx: number) {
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

function cmdEdit(args: Args) {
  const file = editTarget(args);
  const isMd = isMarkdown(file);
  const blockIdx = wholeNumber(args, 'block', 0, 'edit');
  const firstPort = wholeNumber(args, 'port', 4747, 'edit');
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
    const local = (host?: string) =>
      !!host && /^(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(host.replace(/^https?:\/\//, ''));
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
        } catch (error) {
          // the file was deleted or the markdown block is gone: report it, keep serving
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(error) }));
          return;
        }
        // imported files load as extra tabs; paths stay relative to the main file
        void fetchImports(
          source,
          basename(file),
          async (path) => diskResolve(join(base, path)) ?? Promise.reject(new Error(`cannot import ${path}`)),
        )
          .then((files) => {
            // the kit the diagram shares opens as a tab too, and saves back
            const { kit: kits, settings, vars, classes, themes } = sharedFor({}, file);
            const [kitPath] = kits ? [kits].flat() : [];
            const kit = kitPath && relative(base, kitPath).split(sep).join('/');
            if (kit) {
              files[kit] = readFileSync(kitPath, 'utf8');
            }
            for (const name of Object.keys(files)) {
              loaded.add(name);
            }
            res.setHeader('content-type', 'application/json');
            res.end(
              JSON.stringify({
                source,
                files,
                kit,
                shared: { settings, vars, classes, themes },
                name: mainName,
                mtime: statSync(file).mtimeMs,
              }),
            );
          })
          .catch((error: unknown) => {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: String(error) }));
          });
        return;
      }
      if (req.method === 'PUT') {
        readBody(req, 16 << 20)
          .then((body) => {
            const update = JSON.parse(body) as { source?: string; files?: Record<string, string> };
            const written = saveEditorFiles(file, mainName, isMd ? blockIdx : undefined, loaded, update);
            res.end(JSON.stringify({ ok: true, written }));
          })
          .catch((error) => {
            res.statusCode = error.status ?? 400;
            res.end(JSON.stringify({ error: String(error) }));
          });
        return;
      }
    }
    const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const assetPath = join(dir, name);
    if (!assetPath.startsWith(dir + sep) || !existsSync(assetPath) || statSync(assetPath).isDirectory()) {
      res.statusCode = 404;
      res.end('not found');
      return;
    }
    res.setHeader(
      'content-type',
      name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html; charset=utf-8',
    );
    res.end(readFileSync(assetPath));
  });
  // a taken default port moves on to the next free one; a port asked for with --port does not
  const portGiven = args.port !== undefined;
  const listen = (port: number) => {
    const failed = (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE' && !portGiven && port < firstPort + 20) {
        return listen(port + 1);
      }
      process.stderr.write(
        `yuhwa edit: ${error.code === 'EADDRINUSE' ? `port ${port} is in use (pick another with --port)` : error.message}\n`,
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
          `${args['no-open'] ? 'open the URL in your browser; ' : ''}saving writes the file. ctrl+c to stop\n`,
      );
      if (!args['no-open']) {
        openBrowser(url);
      }
    });
  };
  listen(firstPort);
}

/** the commands that take diagram source on the command line */
const TAKES_INLINE = new Set(['render', 'check', 'convert', 'url']);
/** commands that only encode or print text: they skip the plugin lookup */
const NO_DIAGRAMS = new Set(['url']);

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
function commandOf(args: Args) {
  const first = args._[0];
  if (first ? !commandNamed(first) && (existsSync(first) || looksInline(first)) : typeof args.source === 'string') {
    args._.unshift('render');
  }
  const given = args._[0];
  if (given === undefined || given === 'help' || given === 'version') {
    return given;
  }
  const command = commandNamed(given);
  if (!command) {
    // a path is a missing file; a word is a mistyped command
    throw /[./\\]/.test(given)
      ? new Error(`${given}: no such file`)
      : new UsageError(`unknown command "${given}"${commandHint(given)}`);
  }
  args._[0] = command;
  return command;
}

function main(argv = process.argv.slice(2)) {
  const { args, flags, problem } = parseArgs(argv);
  let cmd: string | undefined;
  try {
    cmd = commandOf(args);
    if (args.version || cmd === 'version') {
      return void process.stdout.write(VERSION + '\n');
    }
    if (cmd === 'help' || (!cmd && args.help)) {
      return cmdHelp(args._[1], Boolean(args.json));
    }
    if (!cmd) {
      return void process.stdout.write(overview());
    }
    if (args.help) {
      return void process.stdout.write(args.json ? JSON.stringify(helpJson(cmd), null, 2) + '\n' : commandHelp(cmd));
    }
    if (problem) {
      throw new UsageError(problem, cmd);
    }
    checkFlags(cmd, flags);
    if (!NO_DIAGRAMS.has(cmd)) {
      loadPlugins(process.cwd(), list(args.plugin));
    }
    takeShared(args);
    if (TAKES_INLINE.has(cmd)) {
      takeInline(args);
    }
    if (cmd === 'render') {
      cmdRender(args);
    } else if (cmd === 'md') {
      cmdMd(args);
    } else if (cmd === 'edit') {
      cmdEdit(args);
    } else if (cmd === 'check') {
      cmdCheck(args);
    } else if (cmd === 'lint') {
      cmdLint(args);
    } else if (cmd === 'convert') {
      cmdConvert(args);
    } else if (cmd === 'from') {
      cmdFrom(args);
    } else if (cmd === 'url') {
      cmdUrl(args);
    } else if (cmd === 'serve') {
      serve(wholeNumber(args, 'port', 4749, 'serve'), str(args.host) ?? '127.0.0.1');
    } else if (cmd === 'guide') {
      cmdGuide(args);
    } else if (cmd === 'themes') {
      cmdThemes(args);
    } else if (cmd === 'plugins') {
      cmdPlugins(args);
    } else {
      throw new Error(`unknown command "${cmd}"`);
    }
  } catch (thrown) {
    const usage = thrown instanceof UsageError;
    if (args.json) {
      // an agent asked for JSON: the failure is JSON as well, on stdout where it reads the report
      const command = usage ? (thrown.command ?? cmd) : cmd;
      const error = { message: (thrown as Error).message, kind: usage ? 'usage' : 'error', command };
      process.stdout.write(JSON.stringify({ ok: false, error }, null, 2) + '\n');
    }
    process.stderr.write(errorText(thrown, cmd));
    process.exitCode = usage ? 2 : 1;
  }
}

/** an error as printed: a usage error names the command and how to call it */
function errorText(thrown: unknown, cmd: string | undefined) {
  const message = (thrown as Error).message;
  if (!(thrown instanceof UsageError)) {
    return `yuhwa: ${message}\n`;
  }
  const command = thrown.command ?? (cmd && COMMANDS[cmd] ? cmd : undefined);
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
  const outChunks: Buffer[] = [];
  const errChunks: Buffer[] = [];
  const capture =
    (into: Buffer[]) =>
    (chunk: string | Uint8Array): boolean => {
      into.push(Buffer.from(chunk));
      return true;
    };
  const { stdout, stderr } = process;
  const writes = [stdout.write, stderr.write] as const;
  const previousCode = process.exitCode;
  const previousCwd = process.cwd();
  stdout.write = capture(outChunks) as typeof stdout.write;
  stderr.write = capture(errChunks) as typeof stderr.write;
  process.exitCode = 0;
  inline.clear();
  stdinText = opts.stdin ?? '';
  try {
    if (opts.cwd) {
      process.chdir(opts.cwd);
    }
    main(argv);
    const bytes = Buffer.concat(outChunks);
    return {
      code: Number(process.exitCode ?? 0),
      stdout: bytes.toString('utf8'),
      stderr: Buffer.concat(errChunks).toString('utf8'),
      bytes,
    };
  } finally {
    [stdout.write, stderr.write] = writes;
    process.exitCode = previousCode;
    process.chdir(previousCwd);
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
