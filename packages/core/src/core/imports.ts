/** `import` and `export` statements; merging the imported diagram lives in merge.ts. */
import type { Tok } from './lex.ts';
import type { Diagram } from './types.ts';
import { table } from './guard.ts';
import { readImportList, narrow, mergeDiagram } from './merge.ts';
import { isYuhwaPath, joinPath } from './path.ts';
import { PANELS } from './registry.ts';
import { didYouMean } from './lint.ts';
import { KNOWN_SETTINGS, SETTING_NAMES } from './settings.ts';
import { emptyDiagram, type OptionValue, type Parser } from './state.ts';

/** how `loadFile` reports and tracks a file */
interface LoadOptions {
  /** what diagnostics of the file start with (default: `rel`) */
  label?: string;
  /** the files merged so far (default: a copy of the parser's) */
  seen?: Set<string>;
  /** the word messages use: `import` or `read` */
  verb?: 'import' | 'read';
}

/**
 * Read and parse a `.yu` file named by `rel` (an import, a kit, a theme file),
 * relative to this file. Its diagnostics are reported on line `lineIndex`, after
 * `label` and the file's own line. Undefined, after a diagnostic, when it
 * cannot be read.
 */
function loadFile(
  parser: Parser,
  rel: string,
  lineIndex: number,
  { label = rel, seen = new Set(parser.merged), verb = 'read' }: LoadOptions = {},
): { sub: Diagram; path: string; seen: Set<string> } | undefined {
  const { opts } = parser;
  if (!opts.resolve) {
    return void parser.warn(
      lineIndex,
      `Cannot ${verb} "${rel}": no resolver (pass { resolve } to render, or use the CLI)`,
      'error',
    );
  }
  const path = joinPath(opts.file, rel);
  if (!isYuhwaPath(path)) {
    return void parser.warn(
      lineIndex,
      `Cannot ${verb} "${rel}": ${verb === 'import' ? 'imports must be .yu files' : 'it must be a .yu file'}`,
      'error',
    );
  }
  const chain = [...(opts.chain ?? (opts.file ? [opts.file] : []))];
  if (chain.includes(path)) {
    return void parser.warn(lineIndex, `Import cycle: ${[...chain, path].join(' -> ')}`, 'error');
  }
  let src: unknown;
  try {
    src = opts.resolve(path);
  } catch {
    src = undefined;
  }
  if (src === undefined || src === null) {
    return void parser.warn(lineIndex, `Cannot ${verb} "${rel}": file not found (${path})`, 'error');
  }
  // the resolver is caller code: a Promise (an async resolver) or a Buffer must not crash the parse
  if (typeof src !== 'string') {
    const what = src instanceof Promise ? 'a Promise (resolve must be synchronous)' : typeof src;
    return void parser.warn(
      lineIndex,
      `Cannot ${verb} "${rel}": the resolver returned ${what}, not the source text`,
      'error',
    );
  }
  const sub = parser.parse(src, {
    resolve: opts.resolve,
    file: path,
    chain: [...chain, path],
    seen,
    globals: opts.globals,
  });
  for (const diagnostic of sub.diagnostics) {
    parser.warn(lineIndex, `${label}:${diagnostic.line}: ${diagnostic.message}`, diagnostic.severity);
  }
  return { sub, path, seen };
}

/**
 * Parse an imported file and merge it in; this file's own statements win.
 * `names` ([name, alias] pairs) narrows a selective import.
 */
function importFile(parser: Parser, rel: string, lineIndex: number, names?: [string, string][]) {
  const { merged, opts } = parser;
  const path = joinPath(opts.file, rel);
  const key = names ? `${path}{${names.map((pair) => pair.join(' as ')).join(',')}}` : path;
  // a file importing one it is imported by is a cycle (loadFile says so), not a repeat
  const inChain = (opts.chain ?? (opts.file ? [opts.file] : [])).includes(path);
  if (isYuhwaPath(path) && !inChain && merged.has(key)) {
    // already merged through another import
    return;
  }
  // the sub-parse records what it merges in its own copy: a filtered import
  // must not hide those files from a later full import
  const loaded = loadFile(parser, rel, lineIndex, { seen: new Set(merged), verb: 'import' });
  if (!loaded) {
    return;
  }
  const { sub, seen } = loaded;
  // a panel has no override syntax: editors edit it where it is written
  for (const panel of sub.panels) {
    panel.home ??= { file: path, id: panel.id };
  }
  const narrowed = narrow(sub, names, (msg) => parser.warn(lineIndex, `${rel}: ${msg}`, 'error'));
  if (narrowed === sub) {
    for (const file of seen) {
      merged.add(file);
    }
  }
  merged.add(key);
  mergeDiagram(parser.d, narrowed, parser.edgeCount);
  (parser.d.imports ??= []).push(path, ...(sub.imports ?? []));
}

/**
 * The theme a theme file stands for: the one its `theme:` setting picks,
 * else the last one it defines.
 */
function pickTheme(sub: Diagram): string | undefined {
  const own = Object.keys(sub.themes ?? {});
  return sub.settings.theme ?? own.at(-1);
}

/**
 * `theme: ./brand.yu` (or `--theme ./brand.yu`): bring in the themes of a
 * file and return the name of the one it stands for. Only themes come along;
 * the file's nodes, classes and variables stay there.
 */
export function useThemeFile(parser: Parser, rel: string, lineIndex: number): string | undefined {
  const loaded = loadFile(parser, rel, lineIndex);
  if (!loaded) {
    return undefined;
  }
  const { sub, path } = loaded;
  const name = pickTheme(sub);
  if (!name) {
    return void parser.warn(
      lineIndex,
      `${rel} defines no theme: write theme name extends paper in it, with its keys on indented lines`,
      'error',
    );
  }
  for (const [themeName, theme] of Object.entries(sub.themes ?? {})) {
    (parser.d.themes ??= table({}))[themeName] ??= theme;
  }
  if (!parser.d.imports?.includes(path)) {
    (parser.d.imports ??= []).push(path, ...(sub.imports ?? []));
  }
  return name;
}

type Resolve = (path: string) => string | undefined;

/**
 * A resolver that wraps another one for a single render (to track or limit
 * reads) names it as `base`, so kit reads are kept across renders.
 */
type SharedResolve = Resolve & { base?: Resolve };

/** one read of the kits: what it read, what it built and what it warned about */
interface KitRead {
  files: Map<string, unknown>;
  globals: Diagram;
  diagnostics: Diagram['diagnostics'];
}

/** kit reads by resolver, then by kits and variables: an editor re-parses on every key */
const kitReads = new WeakMap<Resolve, Map<string, KitRead>>();

/** the resolver's answer for a path, or undefined when it throws, as `loadFile` reads it */
function tryResolve(resolve: Resolve, path: string): unknown {
  try {
    return resolve(path);
  } catch {
    return undefined;
  }
}

/**
 * What every diagram of a project shares: the kit files' themes, classes,
 * variables, components and settings, plus the caller's variables. Read once
 * by the outermost parse and handed to every imported file. The result is
 * kept while every file it read still has the same text, so its warnings
 * are replayed rather than read again.
 */
export function loadGlobals(parser: Parser): Diagram | undefined {
  const { kit, vars, settings, classes, themes, resolve, file } = parser.opts;
  const kits = (typeof kit === 'string' ? [kit] : kit || []).filter(Boolean);
  if (!kits.length && !vars && !settings && !classes && !themes) {
    return undefined;
  }
  if (!resolve) {
    return readGlobals(parser, kits);
  }
  const key = JSON.stringify([
    kits.map((rel) => [rel, joinPath(file, rel)]),
    vars ?? null,
    settings ?? null,
    classes ?? null,
    themes ?? null,
  ]);
  // checked below through this render's resolver, so its tracking and limits still apply
  const owner = (resolve as SharedResolve).base ?? resolve;
  let byKey = kitReads.get(owner);
  if (!byKey) {
    kitReads.set(owner, (byKey = new Map()));
  }
  const kept = byKey.get(key);
  if (kept && [...kept.files].every(([path, text]) => tryResolve(resolve, path) === text)) {
    parser.d.diagnostics.push(...kept.diagnostics.map((diagnostic) => ({ ...diagnostic })));
    return kept.globals;
  }
  const files = new Map<string, unknown>();
  const recording: Resolve = (path) => {
    const text = tryResolve(resolve, path);
    files.set(path, text);
    return text as string | undefined;
  };
  const before = parser.d.diagnostics.length;
  const globals = readGlobals({ ...parser, opts: { ...parser.opts, resolve: recording } }, kits);
  const diagnostics = parser.d.diagnostics.slice(before).map((diagnostic) => ({ ...diagnostic }));
  byKey.set(key, { files, globals, diagnostics });
  return globals;
}

function readGlobals(parser: Parser, kits: string[]) {
  const { vars, settings, classes, themes } = parser.opts;
  const globals = emptyDiagram();
  globals.vars = table(asText(vars ?? {}));
  globals.defs = table({});
  globals.themes = table({});
  for (const rel of kits) {
    // a kit is read as if from outside the diagram: no import chain, a fresh set of seen files
    const loaded = loadFile({ ...parser, opts: { ...parser.opts, chain: [], globals } }, rel, 0, {
      label: `kit ${rel}`,
      seen: new Set(),
    });
    if (!loaded) {
      continue;
    }
    const { sub, path } = loaded;
    if (sub.nodes.size || sub.edges.length || sub.groups.size || sub.panels.length) {
      parser.warn(0, `kit ${rel}: a kit only shares definitions; its nodes, edges, groups and panels are not drawn`);
    }
    // the caller's variables win over the kit's
    for (const [name, value] of Object.entries(sub.vars ?? {})) {
      if (!vars || !(name in vars)) {
        globals.vars[name] = value;
      }
    }
    Object.assign(globals.defs, sub.defs);
    Object.assign(globals.themes, sub.themes);
    for (const [className, props] of Object.entries(sub.classes)) {
      globals.classes[className] = { ...globals.classes[className], ...props };
    }
    Object.assign(globals.settings, sub.settings);
    (globals.imports ??= []).push(path, ...(sub.imports ?? []));
  }
  // the caller's settings, classes and themes win over the kit's
  for (const [key, value] of Object.entries(settings ?? {})) {
    if (KNOWN_SETTINGS.has(key)) {
      globals.settings[key] = String(value);
    } else {
      parser.warn(0, `settings option: unknown setting "${key}"${didYouMean(key, SETTING_NAMES)}`);
    }
  }
  for (const [className, props] of Object.entries(classes ?? {})) {
    globals.classes[className] = { ...globals.classes[className], ...asText(props) };
  }
  for (const [name, keys] of Object.entries(themes ?? {})) {
    globals.themes[name] = asText(keys);
  }
  return globals;
}

/** props from JavaScript as the text a `.yu` file would hold */
function asText(props: Record<string, OptionValue>): Record<string, string> {
  return Object.fromEntries(Object.entries(props).map(([key, value]) => [key, String(value)]));
}

/**
 * Seed a parse with the globals: the file's own definitions replace them,
 * and its own settings win. An imported file takes the definitions but not
 * the settings, which belong to the diagram being drawn.
 */
export function applyGlobals(parser: Parser, globals: Diagram, settings: boolean): void {
  Object.assign(parser.vars, globals.vars);
  Object.assign(parser.defs, globals.defs);
  for (const [className, props] of Object.entries(globals.classes)) {
    parser.d.classes[className] = { ...props };
  }
  if (globals.themes && Object.keys(globals.themes).length) {
    parser.d.themes = table({ ...globals.themes });
  }
  if (settings) {
    Object.assign(parser.d.settings, globals.settings);
    if (globals.imports?.length) {
      (parser.d.imports ??= []).push(...globals.imports);
    }
  }
}

/** import "./shared.yu"  |  import api, db as store, .svc from "./shared.yu" */
export function importStmt(parser: Parser, tokens: Tok[], lineIndex: number, selective: boolean): void {
  if (parser.stack.length) {
    parser.warn(lineIndex, 'import must be at the top level', 'error');
  } else if (!tokens[1]) {
    parser.warn(lineIndex, 'import needs a path: import "./shared.yu"', 'error');
  } else if (!selective) {
    if (tokens.length > 2) {
      parser.warn(lineIndex, `Unexpected "${tokens[2].value}" after import path`, 'error');
    }
    importFile(parser, tokens[1].value, lineIndex);
  } else {
    const names = readImportList(tokens, lineIndex, parser.warn);
    if (names) {
      importFile(parser, names.path, lineIndex, names.names);
    }
  }
}

/** export api, .svc  |  export api "API" [blue]  |  export group g { ... } */
export function exportStmt(parser: Parser, tokens: Tok[], raw: string, lineIndex: number): void {
  // blank the keyword (offsets stay valid) and read the line again
  const reread = () => {
    parser.exportIndent = tokens[0].start;
    try {
      parser.step(raw.slice(0, tokens[0].start) + ' '.repeat(6) + raw.slice(tokens[0].end), lineIndex);
    } finally {
      parser.exportIndent = undefined;
    }
  };
  if (parser.stack.length) {
    parser.warn(lineIndex, 'export must be at the top level', 'error');
  }
  // export theme: midnight  — a setting for importers; the file's nodes stay open
  const setting =
    tokens[1].kind === 'ident' && tokens[2]?.value === ':' && KNOWN_SETTINGS.has(tokens[1].value.toLowerCase());
  // export theme brand extends paper: theme definitions travel with every import anyway
  if (setting || (tokens[1].value === 'theme' && tokens[2]?.kind === 'ident')) {
    const key = tokens[1].value.toLowerCase();
    if (setting && !parser.d.sharedSettings?.includes(key)) {
      (parser.d.sharedSettings ??= []).push(key);
    }
    return reread();
  }
  parser.hasExport = true;
  const list = tokens
    .slice(1)
    .every((token) => token.kind === 'ident' || token.kind === 'class' || token.value === ',');
  // `export def name(...) {` and `export $name: value` name one thing
  const markExported = (name: string) => parser.exported.has(name) || parser.exported.set(name, lineIndex);
  if (tokens[1].value === 'def' && tokens[2]) {
    markExported(tokens[2].value);
  } else if (tokens[1].value.startsWith('$') && (tokens[2]?.value === ':' || tokens[2]?.value === '=')) {
    markExported(tokens[1].value);
  } else {
    for (const token of tokens.slice(1)) {
      if (token.kind === 'ident' || token.kind === 'class') {
        markExported(token.kind === 'class' ? `.${token.value}` : token.value);
      }
    }
  }
  if (list && !tokens.slice(1).some((token) => token.kind === 'ident' && PANELS.has(token.value))) {
    // `export a, b` declares nothing: indented lines below it belong to no one
    parser.lastDecl = null;
    return;
  }
  // a declaration
  return reread();
}
