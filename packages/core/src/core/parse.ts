import { lint, didYouMean, ENUMS, EDGE_PROPS, GROUP_PROPS, NODE_PROPS } from './lint.ts';
import { collecting, errorText, ownerOf, table } from './guard.ts';
import { dedent } from './inline.ts';
import type { PanelKind, StatementKind } from './plugin.ts';
import { TONES, THEME_KEYS, isColor, themeNames } from './theme.ts';
import type { Component, Diagram, PanelDecl, GroupDecl, NodeDecl, Props, SourceRef, LabelRef } from './types.ts';
import {
  type Tok,
  KEYED_TAIL_RE,
  unescape,
  lex,
  blockBraces,
  addNodeProps,
  nodeProps,
  propKey,
  parseProps,
  stripComment,
  quote,
} from './lex.ts';
import { readImportList, narrow, mergeDiagram } from './merge.ts';
import { parseEdgeStatement, panelOverride, parseLayoutLine } from './statements.ts';

const THEME_KEY_NAMES = Object.keys(THEME_KEYS);

export const KNOWN_SETTINGS: Set<string> = new Set([
  'title',
  'subtitle',
  'theme',
  'accent',
  'direction',
  'curve',
  'gap',
  'rank-gap',
  'max-width',
  'font',
  'font-size',
  'background',
  'padding',
  'shadow',
  'radius',
  'stroke-width',
  'shape',
  'grid',
  'panels',
  'panel-gap',
  'wrap',
  'edge-color',
  'edge-width',
  'merge',
]);
export const SETTING_NAMES: string[] = [...KNOWN_SETTINGS];
/** prop names that, written alone at the top level, are a misplaced prop rather than a node id */
const PROP_NAMES: Set<string> = new Set([...NODE_PROPS, ...EDGE_PROPS]);

/** other tools' diagram names → the yuhwa panel header to write instead (`ID` is the panel id) */
const PANEL_ALIASES: Record<string, string> = table({
  pie: 'chart ID [type: pie]',
  donut: 'chart ID [type: donut]',
  bar: 'chart ID',
  line: 'chart ID [type: line]',
  xychart: 'chart ID',
  sequenceDiagram: 'sequence ID',
  gitGraph: 'git ID',
  quadrantChart: 'quadrant ID',
  mindMap: 'mindmap ID',
  roadmap: 'gantt ID',
  board: 'kanban ID',
  tree: 'treeview ID',
  filetree: 'treeview ID',
});

/** panel kinds by keyword, filled by `use` (see plugin.ts) */
export const PANELS: Map<string, PanelKind> = new Map();
/** plugin statements by keyword, filled by `use` */
export const STATEMENTS: Map<string, StatementKind> = new Map();
/** diagram transforms, run in order at the end of `parse` */
export const TRANSFORMS: ((d: Diagram) => void)[] = [];

/** settings with a fixed set of values; `theme` is checked against the registered themes */
export const SETTING_VALUES: Record<string, string[]> = table({
  direction: ['right', 'down', 'left', 'up'],
  curve: ['smooth', 'orthogonal', 'straight'],
  panels: ['row', 'column', 'grid', 'wrap'],
  merge: ENUMS.merge,
});
/**
 * What a setting does, for hover, completion and the editor. Settings hold for
 * the whole diagram; the note names the group prop that overrides one.
 * A rank is one step of the flow: a column in `right`/`left`, a row in `down`/`up`.
 */
export const SETTING_HELP: Record<string, string> = table({
  direction: 'which way the flow runs: `right`, `down`, `left` or `up`',
  curve: 'how edges bend: `smooth`, `orthogonal` or `straight`',
  gap: "space between nodes in the same rank, px. A group's `gap` overrides it for its members",
  'rank-gap':
    "space between ranks, px: between columns in `right`/`left`, between rows in `down`/`up`. Default 72, or 96 with groups. A group's `gap` overrides it where only the group's own edges cross",
  padding: "space around the whole diagram, px. A group's `padding` is the space inside its border",
  'max-width': 'fit the diagram into this width, px: ranks wrap into rows',
  wrap: 'wrap node labels wider than this, px',
  merge: "edges that share a node and side join into one line there. A node's, group's or edge's `merge` overrides it",
  panels: 'how panels line up next to the graph: `row`, `column`, `grid` or `wrap`',
  'panel-gap': 'space between the graph and the panels, px',
});

/** Mermaid-style direction names are accepted too */
const DIRECTION_ALIASES: Record<string, string> = table({ lr: 'right', rl: 'left', tb: 'down', td: 'down', bt: 'up' });
export const CURVES: Set<string> = new Set(SETTING_VALUES.curve);

export interface ParseOptions {
  /**
   * Reads a file named by `import "..."`. Gets the resolved path (relative
   * imports are joined to `file`) and returns its source, or undefined when it
   * does not exist. Without it, imports are an error.
   */
  resolve?: (path: string) => string | undefined;
  /** path of this source; relative imports resolve against its folder */
  file?: string;
  /** @internal files on the current import chain, for cycle detection */
  chain?: string[];
  /** @internal files already merged anywhere in the import tree */
  seen?: Set<string>;
}

/**
 * Imports only read `.yu` (or the older `.yuhwa`) files: a diagram must not pull other files
 * (keys, configs) into its output or errors, whatever the resolver.
 */
export const isYuhwaPath = (path: string): boolean => /\.(yu|yuhwa)$/i.test(path);

/** Join an import path to the importing file's folder and normalise `.`/`..`. */
export function joinPath(from: string | undefined, rel: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(rel)) {
    return rel;
  }
  const base = rel.startsWith('/') || !from ? '' : from.replace(/[^/]*$/, '');
  const abs = (base + rel).startsWith('/');
  const out: string[] = [];
  for (const part of (base + rel).split('/')) {
    if (!part || part === '.') {
      continue;
    }
    if (part === '..' && out.length && out[out.length - 1] !== '..') {
      out.pop();
    } else if (part === '..' && abs) {
      continue;
    } else {
      out.push(part);
    }
  }
  return (abs ? '/' : '') + out.join('/');
}

/** caps that keep a hostile source from hanging `render()` */
const MAX_LINE = 100_000;
const MAX_EXPANSION = 50_000;
const VAR_RE = /\$\$|\$\{([A-Za-z_]\w*)\}|\$([A-Za-z_]\w*)/g;
// the value keeps its trailing space: a lazy `(.*?)\s*$` is quadratic on a long blank run
const VAR_DEF_RE = /^\s*\$([A-Za-z_]\w*)\s*[:=]\s*(.*)$/;
const DEF_RE = /^\s*def\s+([\p{L}_][\p{L}\p{N}_-]*)\s*\(([^)]*)\)\s*\{\s*$/u;
const CALL_RE = /^\s*([\p{L}_][\p{L}\p{N}_-]*)\s*\((.*)\)\s*$/u;
/** the components a component sees: those of the file it was defined in */
const SCOPE = new WeakMap<object, Record<string, Component>>();

/** `a, "b, c", [x: 1]` → three parts; commas inside quotes and brackets stay */
function splitList(s: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q: string | null = null;
  let nest = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '\\') {
        cur += c + (s[++i] ?? '');
      } else {
        ((cur += c), c === q && (q = null));
      }
      continue;
    }
    if (c === '"' || c === "'") {
      q = c;
    } else if ('[({'.includes(c)) {
      nest++;
    } else if ('])}'.includes(c)) {
      nest--;
    } else if (c === ',' && !nest) {
      out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += c;
  }
  if (cur.trim() || out.length) {
    out.push(cur.trim());
  }
  return out;
}

/**
 * Mermaid node shapes glued to an id (`A[Start]`, `B{Ok?}`, `C((Hub))`,
 * `D[(DB)]`): one message that rewrites them all, or undefined
 */
function mermaidShapes(t: Tok[], raw: string): string | undefined {
  const head = t[0]?.value;
  if (['def', 'export', 'import'].includes(head) || STATEMENTS.has(head) || PANELS.has(head)) {
    return undefined;
  }
  const fixes: string[] = [];
  // plain `A[Web Server]` alone stays a warning from nodeProps
  let shaped = false;
  for (let i = 0; i < t.length - 1; i++) {
    const [a, b] = [t[i], t[i + 1]];
    if (a.kind !== 'ident' || b.start !== a.end) {
      continue;
    }
    let label: string | undefined;
    let shape = '';
    if (b.kind === 'props' && !/[:=,]/.test(b.value) && /[A-Z\s?!]/.test(b.value) && !isColor(b.value)) {
      const db = b.value.match(/^\((.*)\)$/s);
      label = db ? db[1] : b.value;
      shape = db ? ' [cylinder]' : '';
    } else if (b.kind === 'punct' && b.value === '{' && raw.includes('}', b.end)) {
      label = raw.slice(b.end, raw.indexOf('}', b.end));
      shape = ' [diamond]';
    } else if (b.kind === 'word' && b.value.startsWith('(')) {
      const m = b.value.match(/^(\(\(|\(\[|\()(.*?)(\)\)|\]\)|\))$/);
      if (m) {
        label = m[2];
        shape = m[1] === '((' ? ' [circle]' : m[1] === '([' ? ' [pill]' : '';
      }
    }
    if (label !== undefined) {
      shaped ||= shape !== '' || b.kind !== 'props';
      fixes.push(`${a.value} ${quote(label.trim())}${shape}`);
    }
  }
  return shaped ? `Mermaid node shapes: write ${fixes.join(', ')}` : undefined;
}

export const unquote = (s: string): string =>
  /^(["']).*\1$/s.test(s.trim()) ? unescape(s.trim().slice(1, -1)) : s.trim();

interface Ctx {
  kind: 'group' | 'layout' | 'body' | 'panel' | 'def' | 'theme';
  id?: string;
  /** def: open braces and parameters */
  depth?: number;
  params?: Component['params'];
  start?: number;
  lines?: string[];
  panel?: PanelDecl;
  /** theme: the props read so far */
  props?: Props;
}

export const emptyDiagram = (): Diagram => ({
  settings: {},
  nodes: new Map(),
  edges: [],
  groups: new Map(),
  classes: table({}),
  layout: { nodes: {}, edges: {} },
  panels: [],
  diagnostics: [],
});

export function parse(source: string, opts: ParseOptions = {}): Diagram {
  const d = emptyDiagram();
  const lines = source.split(/\r?\n/);
  const merged = (opts.seen ??= new Set());
  if (opts.file) {
    merged.add(opts.file);
  }
  /** exported name to the line that exports it */
  const exported = new Map<string, number>();
  /** every `.class` written on a node, edge or group, with its line: checked once all classes are known */
  const classUses: [string, number][] = [];
  const useClass = (c: string, li: number) => classUses.push([c, li]);
  let hasExport = false;
  const stack: Ctx[] = [];
  const edgeCount = new Map<string, number>();

  const warn = (line: number, message: string, severity: 'error' | 'warning' = 'warning') =>
    d.diagnostics.push({ line: line + 1, message, severity });

  /** the line of the `theme:` setting, checked once every theme is known */
  let themeLine: number | undefined;
  const themeProp = (props: Props, key: string, value: string, li: number) => {
    if (!(key in THEME_KEYS)) {
      return warn(
        li,
        `Unknown theme key "${key}"${didYouMean(key, THEME_KEY_NAMES) || ` (keys: ${THEME_KEY_NAMES.join(', ')})`}`,
      );
    }
    if (
      THEME_KEYS[key].kind === 'color' &&
      !['none', 'transparent'].includes(value) &&
      !value.includes('$') &&
      !isColor(value)
    ) {
      warn(li, `Unknown color "${value}" for ${key}${didYouMean(value, TONES)}`);
    }
    props[key] = value;
  };
  /** theme name → the line of its definition in this file */
  const themeLines = new Map<string, number>();
  const defineTheme = (name: string, props: Props, li: number) => {
    if (themeLines.has(name)) {
      warn(li, `Theme "${name}" is defined twice`);
    }
    (d.themes ??= table({}))[name] = props;
    themeLines.set(name, li);
  };

  const currentGroup = (): string | undefined => {
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].kind === 'group') {
        return stack[i].id;
      }
    }
    return undefined;
  };

  const touchNode = (id: string): NodeDecl => {
    let n = d.nodes.get(id);
    if (!n) {
      n = { id, label: id, props: {}, classes: [], implicit: true, group: currentGroup() };
      d.nodes.set(id, n);
    }
    return n;
  };

  /** a second, different label in this file is almost always a misplaced edge label */
  const labelled = new Map<string, number>();
  const relabel = (n: NodeDecl, tok: Tok, lineNo: number, onEdge: boolean) => {
    const label = tok.value;
    n.labelRef = { line: lineNo, at: tok.start, range: [tok.start, tok.end], generated: gen || undefined };
    const before = labelled.get(n.id);
    if (before !== undefined && n.label !== label) {
      warn(
        lineNo,
        `"${n.id}" already has the label "${n.label}" (line ${before + 1}); this renames it to "${label}"` +
          (onEdge ? `. For an edge label write: ... -> ${n.id}: ${label}` : ''),
      );
    }
    n.label = label;
    labelled.set(n.id, lineNo);
  };
  const layoutLines = new Map<string, number>();

  /**
   * Parse an imported file and merge it in; this file's own statements win.
   * `names` ([name, alias] pairs) narrows a selective import.
   */
  const importFile = (rel: string, li: number, names?: [string, string][]) => {
    if (!opts.resolve) {
      return warn(li, `Cannot import "${rel}": no resolver (pass { resolve } to render, or use the CLI)`, 'error');
    }
    const path = joinPath(opts.file, rel);
    if (!isYuhwaPath(path)) {
      return warn(li, `Cannot import "${rel}": imports must be .yu files`, 'error');
    }
    const chain = [...(opts.chain ?? (opts.file ? [opts.file] : []))];
    if (chain.includes(path)) {
      return warn(li, `Import cycle: ${[...chain, path].join(' -> ')}`, 'error');
    }
    const key = names ? `${path}{${names.map((n) => n.join(' as ')).join(',')}}` : path;
    if (merged.has(key)) {
      return;
    } // already merged through another import
    let src: string | undefined;
    try {
      src = opts.resolve(path);
    } catch {
      src = undefined;
    }
    if (src === undefined) {
      return warn(li, `Cannot import "${rel}": file not found (${path})`, 'error');
    }
    // the sub-parse records what it merges in its own copy: a filtered import
    // must not hide those files from a later full import
    const seen = new Set(merged);
    const sub = parse(src, { resolve: opts.resolve, file: path, chain: [...chain, path], seen });
    for (const x of sub.diagnostics) {
      warn(li, `${rel}:${x.line}: ${x.message}`, x.severity);
    }
    const narrowed = narrow(sub, names, (msg) => warn(li, `${rel}: ${msg}`, 'error'));
    if (narrowed === sub) {
      for (const k of seen) {
        merged.add(k);
      }
    }
    merged.add(key);
    mergeDiagram(d, narrowed, edgeCount);
    (d.imports ??= []).push(path, ...(sub.imports ?? []));
  };

  const vars = (d.vars = table<string>({}));
  const defs = (d.defs = table<Component>({}));
  const used = (d.used = new Set<string>());
  SCOPE.set(defs, defs);
  /** set while a line comes from a variable or a component: refs then carry `generated` */
  let gen = false;
  let depth = 0;
  /** lines stamped out by component calls so far: recursion that fans out stops at MAX_EXPANSION */
  let expanded = 0;
  const tooDeep = new Set<string>();
  /** the last declaration, so indented `key: value` lines below it become its props */
  type Target = { props: Props; ref?: SourceRef };
  let lastDecl: { indent: number; targets: Target[] } | null = null;
  const indentOf = (line: string) => line.match(/^\s*/)![0].length;

  /** `$name` → its value; params of a component call shadow the file's variables */
  const substitute = (line: string, li: number, local?: Record<string, string>, quiet = false): string => {
    const v = line.match(VAR_DEF_RE);
    if (v) {
      return line.slice(0, line.length - v[2].length) + substitute(v[2], li, local, quiet);
    }
    let size = line.length;
    const out = line.replace(VAR_RE, (all, braced: string | undefined, bare: string | undefined) => {
      const name = braced ?? bare;
      if (!name) {
        return '$';
      }
      const value = local?.[name] ?? vars[name];
      if (local?.[name] === undefined && value !== undefined) {
        used.add('$' + name);
      }
      if (value !== undefined) {
        return (size += value.length) > MAX_LINE ? all : value;
      }
      if (!quiet) {
        warn(li, `Unknown variable "$${name}"${didYouMean(name, [...Object.keys(local ?? {}), ...Object.keys(vars)])}`);
      }
      return all;
    });
    if (size > MAX_LINE) {
      warn(li, `Variables make this line longer than ${MAX_LINE} characters`, 'error');
    }
    return out;
  };

  const expand = (def: Component, argText: string, li: number) => {
    // both limits report once: a runaway recursion would otherwise warn on every call
    if (depth >= 16) {
      if (!tooDeep.has(def.name)) {
        warn(li, `${def.name}(): calls nest too deep`, 'error');
      }
      return void tooDeep.add(def.name);
    }
    if ((expanded += def.body.length) > MAX_EXPANSION) {
      if (expanded - def.body.length <= MAX_EXPANSION) {
        warn(li, `${def.name}(): components expand to more than ${MAX_EXPANSION} lines`, 'error');
      }
      return;
    }
    const args = splitList(argText);
    const local: Record<string, string> = table({});
    let pos = 0;
    for (const a of args) {
      const named = a.match(/^([A-Za-z_]\w*)\s*[:=]\s*([\s\S]*)$/);
      if (named && def.params.some((p) => p.name === named[1])) {
        local[named[1]] = unquote(named[2]);
      } else if (pos < def.params.length) {
        local[def.params[pos++].name] = unquote(a);
      } else {
        return void warn(li, `${def.name}() takes ${def.params.length} argument(s), got ${args.length}`, 'error');
      }
    }
    for (const p of def.params) {
      if (p.name in local) {
        continue;
      }
      if (p.default === undefined) {
        return void warn(
          li,
          `${def.name}(): missing argument "${p.name}" (${def.params.map((x) => x.name).join(', ')})`,
          'error',
        );
      }
      local[p.name] = p.default;
    }
    const open = stack.length;
    const was = gen;
    gen = true;
    depth++;
    const lines = def.body.map((l) => substitute(l, li, local));
    const scope = SCOPE.get(def) ?? defs;
    for (const l of lines) {
      step(l, li, true, scope);
    }
    depth--;
    gen = was;
    if (stack.length > open) {
      warn(li, `${def.name}(): a block inside the component is not closed`, 'error');
      stack.length = open;
    }
  };

  /** one source line: variables, components, then the statement itself */
  const step = (raw0: string, li: number, done = false, scope: Record<string, Component> = defs): void => {
    // `//` is the only comment; a `#` line is most likely a comment from another language
    if (/^\s*#(\s|$)/.test(raw0)) {
      return void warn(li, 'Comments start with "//", not "#"', 'error');
    }
    const top = stack[stack.length - 1];
    // def body: kept raw until the brace that opened it closes
    if (top?.kind === 'def') {
      for (const b of blockBraces(lex(raw0).tokens)) {
        top.depth! += b === '{' ? 1 : -1;
      }
      if (top.depth! > 0) {
        return void top.lines!.push(raw0);
      }
      stack.pop();
      if (raw0.trim() !== '}') {
        warn(li, `Expected "}" alone on the line that closes ${top.id}()`, 'error');
      }
      const params = top.params!;
      // the file's variables are fixed now, so an exported component carries them along
      const own = table(Object.fromEntries(params.map((p) => [p.name, `\${${p.name}}`])));
      const def: Component = {
        name: top.id!,
        params,
        body: dedent(top.lines!).map((l) => substitute(l, li, own, true)),
      };
      SCOPE.set(def, scope);
      if (defs[def.name]) {
        warn(top.start!, `Component "${def.name}" is defined twice`);
      }
      defs[def.name] = def;
      (d.defLines ??= {})[def.name] = top.start!;
      return;
    }
    const verbatim = top?.kind === 'body' || top?.kind === 'panel';
    if (!verbatim && top?.kind !== 'layout') {
      // $name: value
      const v = raw0.match(VAR_DEF_RE);
      if (v) {
        vars[v[1]] = unquote(stripComment(done ? v[2] : substitute(v[2], li)).trimEnd());
        (d.varLines ??= {})[v[1]] = li;
        return;
      }
      // def name(a, b = "x") {
      const h = raw0.match(DEF_RE);
      if (h) {
        if (stack.length) {
          warn(li, 'def must be at the top level', 'error');
        }
        const params = splitList(h[2]).map((p) => {
          const m = p.match(/^([A-Za-z_]\w*)\s*(?:[:=]\s*([\s\S]*))?$/);
          if (!m) {
            warn(li, `Bad parameter "${p}": def name(a, b = "default") {`, 'error');
          }
          return { name: m?.[1] ?? p, default: m?.[2] !== undefined ? unquote(m[2]) : undefined };
        });
        stack.push({ kind: 'def', id: h[1], start: li, lines: [], depth: 1, params });
        return;
      }
      // name(args): a component call
      const c = stripComment(raw0).match(CALL_RE);
      if (c) {
        const def = scope[c[1]] ?? defs[c[1]];
        if (def) {
          used.add(c[1]);
          return void expand(def, done ? c[2] : substitute(c[2], li), li);
        }
        if (!lex(raw0).tokens.some((x) => x.kind === 'arrow')) {
          return void warn(li, `Unknown component "${c[1]}"${didYouMean(c[1], Object.keys(defs))}`, 'error');
        }
      }
    }
    const raw =
      done || top?.kind === 'layout' || (!verbatim && /^\s*(import|export)\b/.test(raw0))
        ? raw0
        : substitute(raw0, li, undefined, verbatim);
    const was = gen;
    gen ||= raw !== raw0;
    statement(raw, li);
    gen = was;
  };

  // ---- lines inside a block ----

  /** node body: verbatim lines until a line that is only "}" */
  const bodyLine = (top: Ctx, raw: string, li: number): void => {
    if (raw.trim() === '}') {
      stack.pop();
      const n = d.nodes.get(top.id!)!;
      n.body = dedent(top.lines!);
      n.bodyLines = [top.start!, li];
    } else {
      top.lines!.push(raw);
    }
  };

  /** panel body: verbatim too, handed to the panel plugin on close */
  const panelLine = (top: Ctx, raw: string, li: number): void => {
    if (raw.trim() === '}') {
      stack.pop();
      closePanel(top, li);
    } else {
      top.lines!.push(raw.slice(0, lex(raw).codeEnd).trimEnd());
    } // plugins never see comments
  };
  /** hand a panel's body to its plugin; `end` is the line of its "}" (or the last line when it is missing) */
  const closePanel = (top: Ctx, end: number): void => {
    const p = top.panel!;
    const lead = top.lines!.findIndex((l) => l.trim());
    p.body = dedent(top.lines!);
    p.lines = [top.start!, end];
    try {
      p.data = PANELS.get(p.kind)!.parse(p.body, p.props, (i, msg) =>
        warn(i < 0 ? top.start! : top.start! + 1 + Math.max(0, lead) + i, msg),
      );
    } catch (e) {
      const who = ownerOf('panel', p.kind);
      warn(top.start!, `${who ? `plugin "${who}": ` : ''}${p.kind} panel failed to parse: ${errorText(e)}`, 'error');
      p.failed = true;
    }
  };

  /** theme body: `key: value` lines */
  const themeBodyLine = (top: Ctx, raw: string, li: number): void => {
    const code = raw.slice(0, lex(raw).codeEnd).trim();
    if (!code) {
      return;
    }
    if (code === '}') {
      stack.pop();
      defineTheme(top.id!, top.props!, top.start!);
      return;
    }
    const m = code.match(/^([A-Za-z][\w-]*)\s*:\s*(.*)$/);
    if (!m) {
      return void warn(li, `Expected "key: value" in theme ${top.id} (keys: ${THEME_KEY_NAMES.join(', ')})`, 'error');
    }
    themeProp(top.props!, m[1].toLowerCase(), unquote(m[2].trim()), li);
  };

  const layoutLine = (raw: string, li: number): void => {
    const code = raw.slice(0, lex(raw).codeEnd).trim();
    if (!code) {
      return;
    }
    if (code.startsWith('}')) {
      stack.pop();
      d.layoutBlock![1] = li;
      return;
    }
    layoutLines.set(code.split(/\s+/)[0], li);
    parseLayoutLine(code, li, d, warn);
  };

  // ---- statements ----

  const closeBlock = (li: number): void => {
    if (!stack.length) {
      warn(li, 'Unmatched "}"', 'error');
    } else {
      const top = stack.pop()!;
      const g = top.kind === 'group' ? d.groups.get(top.id!) : undefined;
      if (g?.ref) {
        g.ref.end = li;
      }
    }
    lastDecl = null;
  };

  /** import "./shared.yu"  |  import { api, db as store, .svc } from "./shared.yu" */
  const importStmt = (t: Tok[], li: number, selective: boolean): void => {
    if (stack.length) {
      warn(li, 'import must be at the top level', 'error');
    } else if (!t[1]) {
      warn(li, 'import needs a path: import "./shared.yu"', 'error');
    } else if (!selective) {
      if (t.length > 2) {
        warn(li, `Unexpected "${t[2].value}" after import path`, 'error');
      }
      importFile(t[1].value, li);
    } else {
      const names = readImportList(t, li, warn);
      if (names) {
        importFile(names.path, li, names.names);
      }
    }
  };

  /** export api, .svc  |  export api "API" [blue]  |  export group g { ... } */
  const exportStmt = (t: Tok[], raw: string, li: number): void => {
    // blank the keyword (offsets stay valid) and read the line again
    const reread = () => step(raw.slice(0, t[0].start) + ' '.repeat(6) + raw.slice(t[0].end), li);
    if (stack.length) {
      warn(li, 'export must be at the top level', 'error');
    }
    // export theme: midnight  — a setting for importers; the file's nodes stay open
    const setting = t[1].kind === 'ident' && t[2]?.value === ':' && KNOWN_SETTINGS.has(t[1].value.toLowerCase());
    // export theme brand { … }: theme definitions travel with every import anyway
    if (setting || (t[1].value === 'theme' && t[2]?.kind === 'ident')) {
      const key = t[1].value.toLowerCase();
      if (setting && !d.sharedSettings?.includes(key)) {
        (d.sharedSettings ??= []).push(key);
      }
      return reread();
    }
    hasExport = true;
    const list = t.slice(1).every((x) => x.kind === 'ident' || x.kind === 'class' || x.value === ',');
    // `export def name(...) {` and `export $name: value` name one thing
    const exp = (name: string) => exported.has(name) || exported.set(name, li);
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
  };

  /** theme brand [base: midnight] {   |   theme brand [base: midnight, accent: red] */
  const themeStmt = (t: Tok[], li: number): void => {
    if (stack.length) {
      warn(li, 'theme must be at the top level', 'error');
    }
    const props: Props = {};
    let k = 2;
    if (t[k]?.kind === 'props') {
      for (const [key, v] of Object.entries(parseProps(t[k].value))) {
        themeProp(props, key, v, li);
      }
      k++;
    }
    if (t[k]?.value === '{') {
      k++;
      if (t[k]?.value === '}') {
        k++;
      } else if (k === t.length) {
        return void stack.push({ kind: 'theme', id: t[1].value, start: li, props });
      }
    }
    if (k < t.length) {
      warn(li, `Unexpected "${t[k].value}" in theme ${t[1].value}`, 'error');
    }
    defineTheme(t[1].value, props, li);
  };

  /** `gantt g {`: looks like a panel of a kind nobody registered */
  const unknownPanelHint = (t: Tok[], li: number): void => {
    warn(
      li,
      `"${t[0].value} ${t[1].value} {" reads as two nodes; "${t[0].value}" is not a panel kind (${[...PANELS.keys()].join(', ')})` +
        (PANEL_ALIASES[t[0].value] && PANELS.has(PANEL_ALIASES[t[0].value].split(' ')[0])
          ? `: write "${PANEL_ALIASES[t[0].value].replace('ID', t[1].value)} {"`
          : ''),
    );
  };

  /** sequence id "Title" [props] {  — a panel drawn by a plugin */
  const panelStmt = (t: Tok[], li: number): void => {
    const kind = t[0].value;
    let k = 1;
    const id = t[k]?.kind === 'ident' ? t[k++].value : `${kind}${d.panels.length + 1}`;
    const labelRef: LabelRef | undefined = gen
      ? undefined
      : t[k]?.kind === 'string'
        ? { line: li, at: t[k].start, range: [t[k].start, t[k].end] }
        : { line: li, at: t[k - 1].end };
    const label = t[k]?.kind === 'string' ? t[k++].value : undefined;
    const ref: SourceRef = { line: li, insertAt: t[k - 1].end };
    let props: Props = {};
    if (t[k]?.kind === 'props') {
      props = parseProps(t[k].value);
      ref.props = [t[k].start, t[k].end];
      k++;
    }
    // the flag `vertical` is the old spelling of `direction: down`
    if (props.vertical !== undefined && props.direction === undefined && props.vertical !== 'false') {
      props.direction = 'down';
    }
    delete props.vertical;
    if (k !== t.length - 1) {
      warn(li, `Unexpected "${t[k].value}" in ${kind} header`, 'error');
    }
    if (stack.length) {
      warn(li, `${kind} must be at the top level`, 'error');
    }
    const panel: PanelDecl = {
      kind,
      id,
      label,
      props,
      body: [],
      data: undefined,
      ref: gen ? undefined : ref,
      labelRef,
    };
    d.panels.push(panel);
    stack.push({ kind: 'panel', id, start: li, lines: [], panel });
  };

  /** layout { ... } */
  const layoutStmt = (t: Tok[], li: number): void => {
    if (stack.length) {
      warn(li, 'layout block must be at top level', 'error');
    }
    d.layoutBlock = [li, li];
    if (t[2]?.value === '}') {
      return;
    }
    stack.push({ kind: 'layout' });
  };

  /** group id "Label" [.class ...] [props] { ... }  |  group "Label" { ... } */
  const groupStmt = (t: Tok[], raw: string, li: number): void => {
    let k = 2;
    let id = t[1].value;
    if (t[1].kind === 'string') {
      // no id: derive one from the label
      id =
        t[1].value
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'group';
      k = 1;
    }
    const g: GroupDecl = d.groups.get(id) ?? { id, label: id, props: {}, parent: currentGroup() };
    if (t[k]?.kind === 'string') {
      const s = t[k++];
      g.label = s.value;
      g.labelRef = { line: li, at: s.start, range: [s.start, s.end], id: k === 2 ? id : undefined };
    } else {
      g.labelRef ??= { line: li, at: t[1].end };
    }
    if (gen) {
      g.labelRef.generated = true;
    }
    while (t[k]?.kind === 'class') {
      useClass(t[k].value, li);
      (g.classes ??= []).push(t[k++].value);
    }
    const ref: SourceRef = { line: li, insertAt: t[k - 1].end, generated: gen || undefined };
    if (t[k]?.kind === 'props') {
      Object.assign(g.props, parseProps(t[k].value));
      ref.props = [t[k].start, t[k].end];
      k++;
    }
    g.ref = ref;
    lastDecl = { indent: indentOf(raw), targets: [g] };
    d.groups.set(id, g);
    if (t[k]?.value !== '{') {
      warn(li, `Expected "{" after group ${id}`, 'error');
      return;
    }
    k++;
    // inline members: group g "G" { a, b, c }
    const close = t.findIndex((x, idx) => idx >= k && x.value === '}');
    if (close >= 0) {
      ref.end = li;
      for (let j = k; j < close; j++) {
        if (t[j].kind === 'ident') {
          const n = touchNode(t[j].value);
          n.group = id;
        }
      }
      return;
    }
    stack.push({ kind: 'group', id });
  };

  /** .class [props]  |  .primary .svc [bold]: a class built on other classes  |  .class alone, props on lines below */
  const classStmt = (t: Tok[], raw: string, li: number): void => {
    const last = t[t.length - 1];
    const base: Props = {};
    for (const x of t.slice(1)) {
      if (x.kind !== 'class') {
        continue;
      }
      if (!d.classes[x.value]) {
        warn(li, `Unknown class ".${x.value}"${didYouMean(x.value, Object.keys(d.classes))}`);
      } else {
        Object.assign(base, d.classes[x.value]);
      }
    }
    d.classes[t[0].value] = {
      ...d.classes[t[0].value],
      ...base,
      ...(last.kind === 'props' ? parseProps(last.value) : {}),
    };
    (d.classLines ??= {})[t[0].value] = li;
    lastDecl = { indent: indentOf(raw), targets: [{ props: d.classes[t[0].value] }] };
  };

  /** `id: Label [props]` or `id: {props}` read as `id "Label" [props]`; false when it is not one */
  const keyedNode = (t: Tok[], raw: string, li: number, codeEnd: number): boolean => {
    const rest = raw.slice(t[1].end, codeEnd).trim();
    if (t[0].kind !== 'ident' || !rest) {
      return false;
    }
    let decl: string;
    const braces = rest.match(/^\{(.*)\}$/s);
    if (braces) {
      decl = `[${braces[1].trim()}]`;
    } else if (/^["']/.test(rest)) {
      decl = rest;
    } else {
      const m = rest.match(KEYED_TAIL_RE)!;
      decl = `${quote(m[1].trim())}${m[2]}${m[3] ? ` ${m[3]}` : ''}`;
    }
    const was = gen;
    gen = true;
    statement(`${raw.match(/^\s*/)![0]}${t[0].value} ${decl}`, li);
    gen = was;
    return true;
  };

  /** key: value — a setting, or a prop of the declaration above or the enclosing group */
  const settingStmt = (t: Tok[], raw: string, li: number, codeEnd: number, top: Ctx | undefined): void => {
    const key = propKey(t[0].value);
    let value = raw.slice(t[1].end, codeEnd).trim();
    if (/^(["']).*\1$/.test(value)) {
      value = unescape(value.slice(1, -1));
    }
    // indented under a declaration: a prop of it; directly inside a group: a prop of the group
    const deeper = lastDecl && indentOf(raw) > lastDecl.indent ? lastDecl.targets : null;
    const grp = top?.kind === 'group' ? d.groups.get(top.id!) : undefined;
    // `api: Orders API` (the YAML / D2 habit) declares a node when the key is
    // no setting or group prop, nor a typo of one
    const known = grp ? GROUP_PROPS : SETTING_NAMES;
    const isKnown = KNOWN_SETTINGS.has(key) || known.includes(key);
    const typo = isKnown ? '' : didYouMean(key, known);
    const ownLine = !deeper || deeper[0] === grp;
    if (ownLine && !isKnown && !typo && !PROP_NAMES.has(key) && keyedNode(t, raw, li, codeEnd)) {
      return;
    }
    const targets = deeper ?? (grp ? [grp] : null);
    if (targets) {
      for (const x of targets) {
        x.props[key] = value || 'true';
        if (x.ref && !gen) {
          (x.ref.propLines ??= {})[key] = li;
        }
      }
      return;
    }
    if (stack.length) {
      warn(li, `Setting "${key}" should be at the top level`);
    }
    if (!KNOWN_SETTINGS.has(key)) {
      // only typos and empty values get here: `api: Orders` became a node above
      const hint = PROP_NAMES.has(key)
        ? `. "${key}" is a prop: put it in brackets after a node, e.g. a [${key}: ${value || '…'}]`
        : `. For a node write ${t[0].value} "Label"`;
      warn(li, `Unknown setting "${key}"${(grp ? didYouMean(key, SETTING_NAMES) : typo) || hint}`);
      return;
    }
    if (key === 'direction') {
      value = DIRECTION_ALIASES[value.toLowerCase()] ?? value;
    }
    if (key === 'theme') {
      themeLine = li;
    } // checked at the end: the file may define it further down
    const allowed = key === 'theme' ? undefined : SETTING_VALUES[key];
    if (allowed && value && !value.includes('$') && !allowed.includes(value)) {
      warn(li, `Unknown ${key} "${value}"${didYouMean(value, allowed) || ` (use one of: ${allowed.join(', ')})`}`);
    }
    d.settings[key] = value;
  };

  const edgeStmt = (t: Tok[], raw: string, li: number, codeEnd: number): void => {
    const ne = d.edges.length;
    parseEdgeStatement(t, li, raw.slice(0, codeEnd), d, touchNode, edgeCount, warn, relabel, useClass);
    lastDecl = { indent: indentOf(raw), targets: d.edges.slice(ne) };
    if (!gen) {
      return;
    }
    for (const e of d.edges.slice(ne)) {
      if (e.ref) {
        e.ref.generated = true;
      }
      if (e.labelRef) {
        e.labelRef.generated = true;
      }
    }
    for (const x of t) {
      if (x.kind === 'ident') {
        const n = d.nodes.get(x.value);
        if (n?.ref?.line === li) {
          n.ref.generated = true;
        }
        if (n?.labelRef?.line === li) {
          n.labelRef.generated = true;
        }
      }
    }
  };

  /** node declarations: id "Label" .cls [props]  (several per line allowed) */
  const nodeStmt = (t: Tok[], raw: string, li: number): void => {
    let k = 0;
    let sep = true;
    while (k < t.length) {
      const tk = t[k];
      if (tk.kind === 'punct' && tk.value === ',') {
        k++;
        sep = true;
        continue;
      }
      // `Web Server` / `subgraph X`: words without a comma are a label or a foreign keyword
      if (!sep && tk.kind === 'ident') {
        const words = [t[k - 1].value];
        while (t[k]?.kind === 'ident') {
          words.push(t[k++].value);
        }
        const lbl = words.join(' ');
        const kw = words[0].toLowerCase();
        warn(
          li,
          kw === 'subgraph' || kw === 'end'
            ? `"${words[0]}" is Mermaid syntax: write group id "Label" { ... }`
            : `"${lbl}" looks like a label: write ${words.join('_').toLowerCase()} "${lbl}" (or separate nodes with commas)`,
          'error',
        );
        break;
      }
      if (tk.kind === 'punct' && tk.value === '{' && k === t.length - 1 && k > 0 && t[k - 1].kind !== 'punct') {
        // `id "Label" [props] {` opens a body for the node before it
        const prev = t
          .slice(0, k)
          .reverse()
          .find((x) => x.kind === 'ident');
        stack.push({ kind: 'body', id: prev!.value, start: li, lines: [] });
        break;
      }
      if (tk.kind !== 'ident') {
        warn(li, `Unexpected "${tk.value}"`, 'error');
        break;
      }
      sep = false;
      const n = touchNode(tk.value);
      n.implicit = false;
      const grp = currentGroup();
      if (grp && n.group && n.group !== grp) {
        warn(li, `"${tk.value}" is already in group "${n.group}": a node lives in one group, so it moves to "${grp}"`);
      }
      if (grp) {
        n.group = grp;
      }
      k++;
      if (t[k]?.kind === 'string') {
        relabel(n, t[k++], li, false);
      } else {
        n.labelRef ??= { line: li, at: tk.end, generated: gen || undefined };
      }
      while (t[k]?.kind === 'class') {
        const c = t[k++].value;
        useClass(c, li);
        if (!n.classes.includes(c)) {
          n.classes.push(c);
        }
      }
      const ref: SourceRef = { line: li, insertAt: t[k - 1].end, generated: gen || undefined };
      if (t[k]?.kind === 'props') {
        addNodeProps(n, nodeProps(t[k], n.id, li, warn), li);
        ref.props = [t[k].start, t[k].end];
        k++;
      }
      n.ref = ref;
      lastDecl = { indent: indentOf(raw), targets: [n] };
    }
  };

  /** one line after substitution: picks the handler; the order of the checks matters */
  const statement = (raw: string, li: number): void => {
    const top = stack[stack.length - 1];
    if (top?.kind === 'body') {
      return bodyLine(top, raw, li);
    }
    if (top?.kind === 'panel') {
      return panelLine(top, raw, li);
    }
    if (top?.kind === 'theme') {
      return themeBodyLine(top, raw, li);
    }
    if (top?.kind === 'layout') {
      return layoutLine(raw, li);
    }

    const { tokens: t, codeEnd } = lex(raw);
    if (!t.length) {
      return;
    }

    // habits from Mermaid: say what to write instead of misreading the line
    const foreign = /^\s*%%/.test(raw)
      ? 'Comments start with //'
      : /(--|==|-\.|->|=>)\|[^|]*\|/.test(raw)
        ? 'Edge labels go after a colon: a -> b: label'
        : mermaidShapes(t, raw);
    if (foreign) {
      return void warn(li, foreign, 'error');
    }

    if (t[0].kind === 'punct' && t[0].value === '}') {
      return closeBlock(li);
    }

    const head = t[0].kind === 'ident' ? t[0].value : undefined;
    const selective = t[1]?.value === '{' && t.some((x) => x.kind === 'ident' && x.value === 'from');
    if (head === 'import' && (t[1]?.kind === 'string' || t.length === 1 || selective)) {
      return importStmt(t, li, selective);
    }
    if (head === 'export' && t.length > 1 && t[1].kind !== 'arrow' && t[1].value !== ':') {
      return exportStmt(t, raw, li);
    }

    // a statement a plugin registered: `legend …`, `note …`
    const stmt = head !== undefined ? STATEMENTS.get(head) : undefined;
    if (stmt && t[1]?.kind !== 'arrow' && t[1]?.value !== ':' && t[1]?.value !== ',') {
      return void stmt.parse(raw.slice(t[0].end, codeEnd).trim(), d, {
        line: li,
        warn: (msg: string, sev?: 'error' | 'warning') => warn(li, msg, sev),
      });
    }

    if (head === 'theme' && t[1]?.kind === 'ident' && (t[2]?.kind === 'props' || t[2]?.value === '{')) {
      return themeStmt(t, li);
    }

    const opensBlock = t[t.length - 1].value === '{';
    if (
      head !== undefined &&
      t.length > 2 &&
      !PANELS.has(head) &&
      t[1].kind === 'ident' &&
      opensBlock &&
      head !== 'group' &&
      head !== 'layout'
    ) {
      unknownPanelHint(t, li);
    }

    if (
      head !== undefined &&
      PANELS.has(head) &&
      opensBlock &&
      (t[1]?.kind === 'ident' || t[1]?.kind === 'string' || t[1]?.kind === 'props' || t[1]?.value === '{')
    ) {
      return panelStmt(t, li);
    }

    if (head === 'layout' && t[1]?.value === '{') {
      return layoutStmt(t, li);
    }

    if (head === 'group' && (t[1]?.kind === 'ident' || (t[1]?.kind === 'string' && t.some((x) => x.value === '{')))) {
      return groupStmt(t, raw, li);
    }

    const last = t[t.length - 1];
    if (
      t[0].kind === 'class' &&
      t.slice(1, -1).every((x) => x.kind === 'class') &&
      (last.kind === 'props' || last.kind === 'class')
    ) {
      return classStmt(t, raw, li);
    }

    if (head !== undefined && t[1]?.kind === 'punct' && t[1].value === ':') {
      return settingStmt(t, raw, li, codeEnd, top);
    }

    if (t.some((x) => x.kind === 'arrow')) {
      return edgeStmt(t, raw, li, codeEnd);
    }

    nodeStmt(t, raw, li);
  };

  for (let li = 0; li < lines.length; li++) {
    step(lines[li], li);
  }

  for (const ctx of stack) {
    if (ctx.kind === 'group') {
      warn(lines.length - 1, `Group "${ctx.id}" is missing "}"`, 'error');
    } else if (ctx.kind === 'body') {
      warn(ctx.start!, `Body of "${ctx.id}" is missing a closing "}" line`, 'error');
    } else if (ctx.kind === 'panel') {
      warn(ctx.start!, `${ctx.panel!.kind} "${ctx.id}" is missing a closing "}" line`, 'error');
      // still parse what is there: layout and render expect every panel to have its data
      closePanel(ctx, lines.length - 1);
    } else if (ctx.kind === 'def') {
      warn(ctx.start!, `def ${ctx.id}() is missing "}"`, 'error');
    } else if (ctx.kind === 'theme') {
      warn(ctx.start!, `theme ${ctx.id} is missing "}"`, 'error');
    } else {
      warn(lines.length - 1, 'layout block is missing "}"', 'error');
    }
  }

  // checked at the end: a theme may name a base defined further down
  const names = themeNames(d.themes);
  for (const [name, li] of themeLines) {
    const base = d.themes![name].base;
    if (base && base !== name && !names.includes(base)) {
      warn(li, `Unknown base theme "${base}"${didYouMean(base, names)}`);
    }
  }
  const theme = d.settings.theme;
  if (themeLine !== undefined && theme && !theme.includes('$') && !names.includes(theme)) {
    warn(themeLine, `Unknown theme "${theme}"${didYouMean(theme, names) || ` (use one of: ${names.join(', ')})`}`);
  }

  const seen = new Set<string>();
  for (const [c, line] of classUses) {
    if (d.classes[c] || seen.has(`${line}.${c}`)) {
      continue;
    }
    seen.add(`${line}.${c}`);
    warn(line, `Unknown class ".${c}"`);
  }

  if (hasExport) {
    const panelIds = new Set(d.panels.map((p) => p.id));
    d.exports = [...exported.keys()].filter((x) =>
      x.startsWith('.')
        ? x.slice(1) in d.classes
        : x.startsWith('$')
          ? x.slice(1) in vars
          : d.nodes.has(x) || d.groups.has(x) || panelIds.has(x) || x in defs || x in (d.themes ?? {}),
    );
    for (const [x, line] of exported) {
      if (!d.exports.includes(x) && !PANELS.has(x) && x !== 'group' && x !== 'def') {
        warn(line, `export: "${x}" is not declared in this file`);
      }
    }
  }

  for (const p of d.panels) {
    // an edge to a panel id connects to the panel: drop the box the edge made for it
    if (d.nodes.get(p.id)?.implicit) {
      d.nodes.delete(p.id);
    }
    // a panel declared below the layout block was read as a node entry: move its pin over
    const o = d.layout.nodes[p.id];
    if (!o) {
      continue;
    }
    if (o.x !== undefined && o.y !== undefined) {
      panelOverride(d, p.id).at = { x: o.x, y: o.y };
    }
    delete d.layout.nodes[p.id];
  }

  // panels sharing an id share their layout entry, edges and edits: reported on the later one
  const panelAt = new Map<string, PanelDecl>();
  for (const p of d.panels) {
    const first = panelAt.get(p.id);
    if (!first) {
      panelAt.set(p.id, p);
    } else if (p.lines) {
      warn(
        p.lines[0],
        `panel id "${p.id}" is already used${first.lines ? ` on line ${first.lines[0] + 1}` : ' by an import'}: layout, edges and edits can't tell them apart, rename one`,
      );
    }
  }

  // a node and a group share a name: reported once, where an edge uses it
  for (const [id, g] of d.groups) {
    if (d.nodes.has(id)) {
      const at = d.edges.find((e) => e.ref && (e.from === id || e.to === id))?.ref?.line ?? g.ref?.line ?? 0;
      warn(
        at,
        `"${id}" is both a node and a group. Edges connect nodes, not groups: use a node inside "${id}", or rename one of them`,
      );
    }
  }
  lint(d, (kind) => PANELS.get(kind)?.options);
  // once per render: an imported file is folded into the importer, which runs them
  if (!opts.chain) {
    collecting(d.diagnostics, () => TRANSFORMS.forEach((t) => t(d)));
  }
  // positions for nodes that no longer exist: usually left over after a rename
  for (const id of Object.keys(d.layout.nodes)) {
    const at = layoutLines.get(id);
    if (at !== undefined && !d.nodes.has(id) && !d.groups.has(id)) {
      warn(
        at,
        `layout: there is no node "${id}" (renamed or deleted?); remove this line${didYouMean(id, [...d.nodes.keys()])}`,
      );
    }
  }
  return d;
}
