/** `import` and `export` statements; merging the imported diagram lives in merge.ts. */
import type { Tok } from './lex.ts';
import type { Diagram } from './types.ts';
import { table } from './guard.ts';
import { readImportList, narrow, mergeDiagram } from './merge.ts';
import { isYuhwaPath, joinPath } from './path.ts';
import { PANELS } from './registry.ts';
import { KNOWN_SETTINGS } from './settings.ts';
import { emptyDiagram, type Parser } from './state.ts';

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
 * relative to this file. Its diagnostics are reported on line `li`, after
 * `label` and the file's own line. Undefined, after a diagnostic, when it
 * cannot be read.
 */
function loadFile(
  p: Parser,
  rel: string,
  li: number,
  { label = rel, seen = new Set(p.merged), verb = 'read' }: LoadOptions = {},
): { sub: Diagram; path: string; seen: Set<string> } | undefined {
  const { opts } = p;
  if (!opts.resolve) {
    return void p.warn(
      li,
      `Cannot ${verb} "${rel}": no resolver (pass { resolve } to render, or use the CLI)`,
      'error',
    );
  }
  const path = joinPath(opts.file, rel);
  if (!isYuhwaPath(path)) {
    return void p.warn(
      li,
      `Cannot ${verb} "${rel}": ${verb === 'import' ? 'imports must be .yu files' : 'it must be a .yu file'}`,
      'error',
    );
  }
  const chain = [...(opts.chain ?? (opts.file ? [opts.file] : []))];
  if (chain.includes(path)) {
    return void p.warn(li, `Import cycle: ${[...chain, path].join(' -> ')}`, 'error');
  }
  let src: unknown;
  try {
    src = opts.resolve(path);
  } catch {
    src = undefined;
  }
  if (src === undefined || src === null) {
    return void p.warn(li, `Cannot ${verb} "${rel}": file not found (${path})`, 'error');
  }
  // the resolver is caller code: a Promise (an async resolver) or a Buffer must not crash the parse
  if (typeof src !== 'string') {
    const what = src instanceof Promise ? 'a Promise (resolve must be synchronous)' : typeof src;
    return void p.warn(li, `Cannot ${verb} "${rel}": the resolver returned ${what}, not the source text`, 'error');
  }
  const sub = p.parse(src, {
    resolve: opts.resolve,
    file: path,
    chain: [...chain, path],
    seen,
    globals: opts.globals,
  });
  for (const x of sub.diagnostics) {
    p.warn(li, `${label}:${x.line}: ${x.message}`, x.severity);
  }
  return { sub, path, seen };
}

/**
 * Parse an imported file and merge it in; this file's own statements win.
 * `names` ([name, alias] pairs) narrows a selective import.
 */
function importFile(p: Parser, rel: string, li: number, names?: [string, string][]): void {
  const { merged, opts } = p;
  const path = joinPath(opts.file, rel);
  const key = names ? `${path}{${names.map((n) => n.join(' as ')).join(',')}}` : path;
  // a file importing one it is imported by is a cycle (loadFile says so), not a repeat
  const inChain = (opts.chain ?? (opts.file ? [opts.file] : [])).includes(path);
  if (isYuhwaPath(path) && !inChain && merged.has(key)) {
    // already merged through another import
    return;
  }
  // the sub-parse records what it merges in its own copy: a filtered import
  // must not hide those files from a later full import
  const loaded = loadFile(p, rel, li, { seen: new Set(merged), verb: 'import' });
  if (!loaded) {
    return;
  }
  const { sub, seen } = loaded;
  const narrowed = narrow(sub, names, (msg) => p.warn(li, `${rel}: ${msg}`, 'error'));
  if (narrowed === sub) {
    for (const k of seen) {
      merged.add(k);
    }
  }
  merged.add(key);
  mergeDiagram(p.d, narrowed, p.edgeCount);
  (p.d.imports ??= []).push(path, ...(sub.imports ?? []));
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
export function useThemeFile(p: Parser, rel: string, li: number): string | undefined {
  const loaded = loadFile(p, rel, li);
  if (!loaded) {
    return undefined;
  }
  const { sub, path } = loaded;
  const name = pickTheme(sub);
  if (!name) {
    return void p.warn(
      li,
      `${rel} defines no theme: write theme name extends paper in it, with its keys on indented lines`,
      'error',
    );
  }
  for (const [k, v] of Object.entries(sub.themes ?? {})) {
    (p.d.themes ??= table({}))[k] ??= v;
  }
  if (!p.d.imports?.includes(path)) {
    (p.d.imports ??= []).push(path, ...(sub.imports ?? []));
  }
  return name;
}

type Resolve = (path: string) => string | undefined;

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
export function loadGlobals(p: Parser): Diagram | undefined {
  const { kit, vars, resolve, file } = p.opts;
  const kits = (typeof kit === 'string' ? [kit] : (kit ?? [])).filter(Boolean);
  if (!kits.length && !vars) {
    return undefined;
  }
  if (!resolve) {
    return readGlobals(p, kits);
  }
  const key = JSON.stringify([kits.map((rel) => [rel, joinPath(file, rel)]), vars ?? null]);
  let byKey = kitReads.get(resolve);
  if (!byKey) {
    kitReads.set(resolve, (byKey = new Map()));
  }
  const kept = byKey.get(key);
  if (kept && [...kept.files].every(([path, text]) => tryResolve(resolve, path) === text)) {
    p.d.diagnostics.push(...kept.diagnostics.map((diagnostic) => ({ ...diagnostic })));
    return kept.globals;
  }
  const files = new Map<string, unknown>();
  const recording: Resolve = (path) => {
    const text = tryResolve(resolve, path);
    files.set(path, text);
    return text as string | undefined;
  };
  const before = p.d.diagnostics.length;
  const globals = readGlobals({ ...p, opts: { ...p.opts, resolve: recording } }, kits);
  const diagnostics = p.d.diagnostics.slice(before).map((diagnostic) => ({ ...diagnostic }));
  byKey.set(key, { files, globals, diagnostics });
  return globals;
}

function readGlobals(p: Parser, kits: string[]): Diagram {
  const { vars } = p.opts;
  const globals = emptyDiagram();
  globals.vars = table({ ...vars });
  globals.defs = table({});
  globals.themes = table({});
  for (const rel of kits) {
    // a kit is read as if from outside the diagram: no import chain, a fresh set of seen files
    const loaded = loadFile({ ...p, opts: { ...p.opts, chain: [], globals } }, rel, 0, {
      label: `kit ${rel}`,
      seen: new Set(),
    });
    if (!loaded) {
      continue;
    }
    const { sub, path } = loaded;
    if (sub.nodes.size || sub.edges.length || sub.groups.size || sub.panels.length) {
      p.warn(0, `kit ${rel}: a kit only shares definitions; its nodes, edges, groups and panels are not drawn`);
    }
    // the caller's variables win over the kit's
    for (const [k, v] of Object.entries(sub.vars ?? {})) {
      if (!vars || !(k in vars)) {
        globals.vars[k] = v;
      }
    }
    Object.assign(globals.defs, sub.defs);
    Object.assign(globals.themes, sub.themes);
    for (const [c, props] of Object.entries(sub.classes)) {
      globals.classes[c] = { ...globals.classes[c], ...props };
    }
    Object.assign(globals.settings, sub.settings);
    (globals.imports ??= []).push(path, ...(sub.imports ?? []));
  }
  return globals;
}

/**
 * Seed a parse with the globals: the file's own definitions replace them,
 * and its own settings win. An imported file takes the definitions but not
 * the settings, which belong to the diagram being drawn.
 */
export function applyGlobals(p: Parser, globals: Diagram, settings: boolean): void {
  Object.assign(p.vars, globals.vars);
  Object.assign(p.defs, globals.defs);
  for (const [c, props] of Object.entries(globals.classes)) {
    p.d.classes[c] = { ...props };
  }
  if (globals.themes && Object.keys(globals.themes).length) {
    p.d.themes = table({ ...globals.themes });
  }
  if (settings) {
    Object.assign(p.d.settings, globals.settings);
    if (globals.imports?.length) {
      (p.d.imports ??= []).push(...globals.imports);
    }
  }
}

/** import "./shared.yu"  |  import api, db as store, .svc from "./shared.yu" */
export function importStmt(p: Parser, t: Tok[], li: number, selective: boolean): void {
  if (p.stack.length) {
    p.warn(li, 'import must be at the top level', 'error');
  } else if (!t[1]) {
    p.warn(li, 'import needs a path: import "./shared.yu"', 'error');
  } else if (!selective) {
    if (t.length > 2) {
      p.warn(li, `Unexpected "${t[2].value}" after import path`, 'error');
    }
    importFile(p, t[1].value, li);
  } else {
    const names = readImportList(t, li, p.warn);
    if (names) {
      importFile(p, names.path, li, names.names);
    }
  }
}

/** export api, .svc  |  export api "API" [blue]  |  export group g { ... } */
export function exportStmt(p: Parser, t: Tok[], raw: string, li: number): void {
  // blank the keyword (offsets stay valid) and read the line again
  const reread = () => {
    p.exportIndent = t[0].start;
    try {
      p.step(raw.slice(0, t[0].start) + ' '.repeat(6) + raw.slice(t[0].end), li);
    } finally {
      p.exportIndent = undefined;
    }
  };
  if (p.stack.length) {
    p.warn(li, 'export must be at the top level', 'error');
  }
  // export theme: midnight  — a setting for importers; the file's nodes stay open
  const setting = t[1].kind === 'ident' && t[2]?.value === ':' && KNOWN_SETTINGS.has(t[1].value.toLowerCase());
  // export theme brand extends paper: theme definitions travel with every import anyway
  if (setting || (t[1].value === 'theme' && t[2]?.kind === 'ident')) {
    const key = t[1].value.toLowerCase();
    if (setting && !p.d.sharedSettings?.includes(key)) {
      (p.d.sharedSettings ??= []).push(key);
    }
    return reread();
  }
  p.hasExport = true;
  const list = t.slice(1).every((x) => x.kind === 'ident' || x.kind === 'class' || x.value === ',');
  // `export def name(...) {` and `export $name: value` name one thing
  const exp = (name: string) => p.exported.has(name) || p.exported.set(name, li);
  if (t[1].value === 'def' && t[2]) {
    exp(t[2].value);
  } else if (t[1].value.startsWith('$') && (t[2]?.value === ':' || t[2]?.value === '=')) {
    exp(t[1].value);
  } else {
    for (const x of t.slice(1)) {
      if (x.kind === 'ident' || x.kind === 'class') {
        exp(x.kind === 'class' ? `.${x.value}` : x.value);
      }
    }
  }
  if (list && !t.slice(1).some((x) => x.kind === 'ident' && PANELS.has(x.value))) {
    // `export a, b` declares nothing: indented lines below it belong to no one
    p.lastDecl = null;
    return;
  }
  // a declaration
  return reread();
}
