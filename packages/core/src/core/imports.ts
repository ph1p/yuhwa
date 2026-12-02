/** `import` and `export` statements; merging the imported diagram lives in merge.ts. */
import type { Tok } from './lex.ts';
import { readImportList, narrow, mergeDiagram } from './merge.ts';
import { isYuhwaPath, joinPath } from './path.ts';
import { PANELS } from './registry.ts';
import { KNOWN_SETTINGS } from './settings.ts';
import type { Parser } from './state.ts';

/**
 * Parse an imported file and merge it in; this file's own statements win.
 * `names` ([name, alias] pairs) narrows a selective import.
 */
function importFile(p: Parser, rel: string, li: number, names?: [string, string][]): void {
  const { opts, merged } = p;
  if (!opts.resolve) {
    return p.warn(li, `Cannot import "${rel}": no resolver (pass { resolve } to render, or use the CLI)`, 'error');
  }
  const path = joinPath(opts.file, rel);
  if (!isYuhwaPath(path)) {
    return p.warn(li, `Cannot import "${rel}": imports must be .yu files`, 'error');
  }
  const chain = [...(opts.chain ?? (opts.file ? [opts.file] : []))];
  if (chain.includes(path)) {
    return p.warn(li, `Import cycle: ${[...chain, path].join(' -> ')}`, 'error');
  }
  const key = names ? `${path}{${names.map((n) => n.join(' as ')).join(',')}}` : path;
  if (merged.has(key)) {
    // already merged through another import
    return;
  }
  let src: unknown;
  try {
    src = opts.resolve(path);
  } catch {
    src = undefined;
  }
  if (src === undefined || src === null) {
    return p.warn(li, `Cannot import "${rel}": file not found (${path})`, 'error');
  }
  // the resolver is caller code: a Promise (an async resolver) or a Buffer must not crash the parse
  if (typeof src !== 'string') {
    const what = src instanceof Promise ? 'a Promise (resolve must be synchronous)' : typeof src;
    return p.warn(li, `Cannot import "${rel}": the resolver returned ${what}, not the source text`, 'error');
  }
  // the sub-parse records what it merges in its own copy: a filtered import
  // must not hide those files from a later full import
  const seen = new Set(merged);
  const sub = p.parse(src, { resolve: opts.resolve, file: path, chain: [...chain, path], seen });
  for (const x of sub.diagnostics) {
    p.warn(li, `${rel}:${x.line}: ${x.message}`, x.severity);
  }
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

/** import "./shared.yu"  |  import { api, db as store, .svc } from "./shared.yu" */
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
  const reread = () => p.step(raw.slice(0, t[0].start) + ' '.repeat(6) + raw.slice(t[0].end), li);
  if (p.stack.length) {
    p.warn(li, 'export must be at the top level', 'error');
  }
  // export theme: midnight  — a setting for importers; the file's nodes stay open
  const setting = t[1].kind === 'ident' && t[2]?.value === ':' && KNOWN_SETTINGS.has(t[1].value.toLowerCase());
  // export theme brand { … }: theme definitions travel with every import anyway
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
    return;
  }
  // a declaration
  return reread();
}
