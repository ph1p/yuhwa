import { lint, didYouMean, ENUMS, EDGE_PROPS, GROUP_PROPS, NODE_PROPS } from './lint.ts';
import { ALIGN_SIDES_HINT, alignSide, listsIds } from './align.ts';
import { collecting, errorText, ownerOf, table } from './guard.ts';
import { dedent } from './inline.ts';
import type { PanelKind, StatementKind } from './plugin.ts';
import { TONES, THEME_KEYS, isColor, themeNames } from './theme.ts';
import { SHAPE_ALIASES } from './shapes.ts';
import { SHAPE_KINDS } from './extend.ts';
import { toId } from '../convert/mermaid/util.ts';
import type {
  Component,
  Diagram,
  PanelDecl,
  EdgeDecl,
  GroupDecl,
  LineStyle,
  NodeDecl,
  Props,
  Side,
  SourceRef,
  LabelRef,
} from './types.ts';

const THEME_KEY_NAMES = Object.keys(THEME_KEYS);

export type TokKind = 'ident' | 'string' | 'props' | 'arrow' | 'class' | 'number' | 'punct' | 'word';

export interface Tok {
  kind: TokKind;
  value: string;
  start: number;
  end: number;
}

export interface LexedLine {
  tokens: Tok[];
  /** index where a trailing comment starts (or line length) */
  codeEnd: number;
}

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
const TONE_SET = new Set([...TONES, 'violet']);
const CURVES = new Set(SETTING_VALUES.curve);
const isShape = (k: string) => SHAPE_KINDS.has(k) || k in SHAPE_ALIASES;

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

const SIDES = new Set(['top', 'right', 'bottom', 'left', 'auto']);

const IDENT_RE = /^[\p{L}_][\p{L}\p{N}_]*(?:-[\p{L}\p{N}_]+)*/u;
const ARROW_RE = /^(<)?(--|-|\.\.|==|=)(>)?/;
const CLASS_RE = /^\.[\p{L}_][\p{L}\p{N}_-]*/u;
/** `Label text .cls .cls [props]` after `id:` → label, classes, props */
const KEYED_TAIL_RE = /^(.*?)((?:\s+\.[\p{L}_][\p{L}\p{N}_-]*)*)\s*(\[[^\]]*\])?$/su;
const NUMBER_RE = /^-?\d+(?:\.\d+)?/;

function unescape(s: string): string {
  return s.replace(/\\(n|t|"|'|\\)/g, (_, c: string) => (c === 'n' ? '\n' : c === 't' ? '\t' : c));
}

/** Split one source line into tokens (strings, `[...]` props, ids, classes, arrows, …). */
export function lex(line: string): LexedLine {
  const tokens: Tok[] = [];
  let i = 0;
  const n = line.length;
  while (i < n) {
    const c = line[i];
    // any whitespace: NBSP and em spaces come with text pasted from web pages
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    // `//` starts a comment only at a word boundary: `link: https://x` and `a//b` stay text
    if (c === '/' && line[i + 1] === '/' && (i === 0 || /\s/.test(line[i - 1]))) {
      return { tokens, codeEnd: i };
    }
    const rest = line.slice(i);
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && line[j] !== c) {
        j += line[j] === '\\' ? 2 : 1;
      }
      tokens.push({ kind: 'string', value: unescape(line.slice(i + 1, j)), start: i, end: Math.min(j + 1, n) });
      i = j + 1;
      continue;
    }
    if (c === '[') {
      let j = i + 1;
      let q: string | null = null;
      while (j < n) {
        const d = line[j];
        if (q) {
          if (d === '\\') {
            j++;
          } else if (d === q) {
            q = null;
          }
        } else if (d === '"' || d === "'") {
          q = d;
        } else if (d === ']') {
          break;
        }
        j++;
      }
      tokens.push({ kind: 'props', value: line.slice(i + 1, j), start: i, end: Math.min(j + 1, n) });
      i = j + 1;
      continue;
    }
    let m: RegExpMatchArray | null;
    // `$name` only survives into tokens in export/import lists
    if (c === '$' && (m = rest.match(/^\$[A-Za-z_]\w*/))) {
      tokens.push({ kind: 'ident', value: m[0], start: i, end: i + m[0].length });
      i += m[0].length;
      continue;
    }
    if ((m = rest.match(CLASS_RE))) {
      tokens.push({ kind: 'class', value: m[0].slice(1), start: i, end: i + m[0].length });
      i += m[0].length;
      continue;
    }
    if ((m = rest.match(IDENT_RE))) {
      tokens.push({ kind: 'ident', value: m[0], start: i, end: i + m[0].length });
      i += m[0].length;
      continue;
    }
    if ((m = rest.match(NUMBER_RE))) {
      tokens.push({ kind: 'number', value: m[0], start: i, end: i + m[0].length });
      i += m[0].length;
      continue;
    }
    if ((m = rest.match(ARROW_RE))) {
      tokens.push({ kind: 'arrow', value: m[0], start: i, end: i + m[0].length });
      i += m[0].length;
      continue;
    }
    if ('{},:'.includes(c)) {
      tokens.push({ kind: 'punct', value: c, start: i, end: i + 1 });
      i++;
      continue;
    }
    const w = rest.match(/^\S+/)!;
    tokens.push({ kind: 'word', value: w[0], start: i, end: i + w[0].length });
    i += w[0].length;
  }
  return { tokens, codeEnd: n };
}

/**
 * The `{` and `}` of a lexed line that open or close a block. Braces after the
 * first `:` belong to a label or a value (`footer: {teal: v1.0}`), not to the
 * structure.
 */
export function blockBraces(tokens: Tok[]): ('{' | '}')[] {
  const out: ('{' | '}')[] = [];
  for (const t of tokens) {
    if (t.kind !== 'punct') {
      continue;
    }
    if (t.value === ':') {
      break;
    }
    if (t.value === '{' || t.value === '}') {
      out.push(t.value);
    }
  }
  return out;
}

/** Merge `[...]` props into a node, noting the line each one came from. */
function addNodeProps(n: NodeDecl, props: Props, li: number): void {
  Object.assign(n.props, props);
  for (const k in props) {
    (n.propAt ??= {})[k] = li;
  }
}

/** `[...]` after a node id. `A[Web Server]` is Mermaid for a label, not a prop list. */
function nodeProps(tok: Tok, id: string, li: number, warn: (line: number, msg: string) => void): Props {
  const v = tok.value.trim();
  if (/\s/.test(v) && !/[:,;]/.test(v)) {
    warn(li, `[${v}] looks like a Mermaid label. Write: ${id} "${v}" (props are separated by commas)`);
    return {};
  }
  return parseProps(tok.value);
}

/** a prop name as written → its canonical key: `tone` is the old name of `color` */
export const propKey = (k: string): string => {
  const key = k.trim().toLowerCase();
  return key === 'tone' ? 'color' : key;
};

/** Parse the inside of a `[...]` block: `key: value, key: value, flag` */
export function parseProps(raw = ''): Props {
  const out: Props = {};
  const parts: string[] = [];
  let cur = '';
  let q: string | null = null;
  // commas inside `rgb(…)` / `hsl(…)` do not split
  let depth = 0;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (q) {
      cur += c;
      if (c === '\\') {
        cur += raw[++i] ?? '';
      } else if (c === q) {
        q = null;
      }
    } else if (c === '"' || c === "'") {
      q = c;
      cur += c;
    } else if (c === '(') {
      depth++;
      cur += c;
    } else if (c === ')') {
      depth = Math.max(0, depth - 1);
      cur += c;
    } else if ((c === ',' || c === ';') && !depth) {
      parts.push(cur);
      cur = '';
    } else {
      cur += c;
    }
  }
  parts.push(cur);
  for (const part of parts) {
    const p = part.trim();
    if (!p) {
      continue;
    }
    // `shape=cylinder` (the attribute habit) reads as `shape: cylinder`
    const c = p.indexOf(':');
    const colon = c >= 0 ? c : /^[\w-]+\s*=/.test(p) ? p.indexOf('=') : -1;
    if (colon < 0) {
      const k = p.toLowerCase();
      // a bare value names its key: [blue] == [color: blue], [cylinder] == [shape: cylinder]
      if (TONE_SET.has(k)) {
        out.color = k;
      } else if (isShape(k)) {
        out.shape = k;
      } else if (CURVES.has(k)) {
        out.curve = k;
      } else if (isColor(p)) {
        out.color = p;
      } else {
        out[k] = 'true';
      }
      continue;
    }
    const key = propKey(p.slice(0, colon));
    let value = p.slice(colon + 1).trim();
    if (/^(["']).*\1$/s.test(value)) {
      value = unescape(value.slice(1, -1));
    }
    out[key] = value;
  }
  return out;
}

/** `text // comment` → `text`; a search for one fixed-width mark, so a long whitespace run stays linear */
const stripComment = (s: string): string => {
  const i = s.search(/\s\/\//);
  return i < 0 ? s : s.slice(0, i).trimEnd();
};

/** a `[props]` group ending a line; `[[x]]` (an inline chip) is not one */
const TRAILING_PROPS = /(?<!\[)\[([^[\]]*)\]\s*$/;

/**
 * `text [props]` → the text before the bracket and its props. `accept` may
 * refuse a bracket (it then stays part of the text), e.g. one whose keys
 * the statement does not know.
 */
export function splitTrailingProps(text: string, accept?: (p: Props) => boolean): [string, Props] {
  // the blank run before the bracket is trimmed here: a leading `\s*` in the
  // regex retries from every blank of a long run, which is quadratic
  const m = text.match(TRAILING_PROPS);
  const p = m ? parseProps(m[1]) : undefined;
  return p && (!accept || accept(p)) ? [text.slice(0, m!.index).trimEnd(), p] : [text, {}];
}

/**
 * Set or remove one prop in the `[...]` at the end of a line, adding or
 * dropping the brackets as needed: `commit "x" [tag: v1]` → `commit "x" [tag: v1, red]`.
 */
export function setTrailingProp(line: string, name: string, value: string | null): string {
  const key = propKey(name);
  const [rest, props] = splitTrailingProps(line);
  if (value === null) {
    delete props[key];
  } else {
    props[key] = value;
  }
  const head = rest.replace(/\s+$/, '');
  const s = serializeProps(props);
  return s ? `${head} [${s}]` : head;
}

/** accepts a `[props]` group that only sets a colour, so `Launch [beta]` stays text */
export const onlyColor = (p: Props): boolean => {
  const keys = Object.keys(p);
  return keys.length === 1 && keys[0] === 'color' && isColor(p.color);
};

/**
 * Set or remove one prop on a panel line that takes its `[props]` before the
 * colon or at the end: `EU [red]: 46` and `EU: 46 [red]` both work. The end
 * bracket wins when the line has one; otherwise the prop goes before the
 * colon, first in the list. `head` splits the line into
 * `(before)(?:\s*\[(props)\])?(colon and the rest)`; `accept` is the
 * one the line's reader passes to `splitTrailingProps`.
 */
export function setLineProp(
  line: string,
  head: RegExp,
  name: string,
  value: string | null,
  accept?: (p: Props) => boolean,
): string {
  const key = propKey(name);
  const [rest, tail] = splitTrailingProps(line, accept);
  const atEnd = Object.keys(tail).length > 0 && head.test(rest);
  const out = (atEnd ? rest.trimEnd() : line).replace(head, (_, a: string, p: string | undefined, b: string) => {
    const { [key]: _old, ...pr } = parseProps(p);
    const s = serializeProps(atEnd || value === null ? pr : { [key]: value, ...pr });
    return `${a}${s ? ` [${s}]` : ''}${b}`;
  });
  if (!atEnd) {
    return out;
  }
  if (value === null) {
    delete tail[key];
  } else {
    tail[key] = value;
  }
  const s = serializeProps(tail);
  return s ? `${out} [${s}]` : out;
}

export function serializeProps(props: Props): string {
  return Object.entries(props)
    .map(([k, v]) => {
      if (v === 'true' && !TONE_SET.has(k) && !isShape(k) && !CURVES.has(k) && !isColor(k)) {
        return k;
      }
      // a colour goes bare: [red], [#f80], [rgb(1, 2, 3)]
      if (k === 'color' && isColor(v) && !isShape(v) && !CURVES.has(v.toLowerCase()) && !/[;[\]]/.test(v)) {
        return v;
      }
      return `${k}: ${serializeValue(v)}`;
    })
    .join(', ');
}

/** a prop value as written after `key: `, quoted when it holds what parseProps splits on */
export function serializeValue(v: string): string {
  // quotes and parens would change how parseProps splits what follows
  return /[,;[\]"'()\n\r]|^\s|\s$|^$/.test(v) ? quote(v) : v;
}

function arrowInfo(a: string): { start: boolean; end: boolean; line: LineStyle } {
  const m = a.match(ARROW_RE)!;
  const start = !!m[1];
  const end = !!m[3];
  const body = m[2];
  let line: LineStyle;
  if (body.startsWith('=')) {
    line = 'thick';
  } else if (body === '..') {
    line = 'dotted';
  } else if (body === '--' && (start || end)) {
    line = 'dashed';
  } else {
    line = 'solid';
  }
  return { start, end, line };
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

/** `s` as a double-quoted string the lexer reads back unchanged (the inverse of `unescape`) */
export const quote = (s: string): string =>
  `"${s
    .replace(/[\\"]/g, '\\$&')
    .replace(/\r\n?|\n/g, '\\n')
    .replace(/\t/g, '\\t')}"`;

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

const emptyDiagram = (): Diagram => ({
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

/** `import { a, b as c, .svc } from "path"` → names and path, or null after an error */
function readImportList(
  t: Tok[],
  li: number,
  warn: (line: number, msg: string, sev?: 'error' | 'warning') => void,
): { path: string; names: [string, string][] } | null {
  const close = t.findIndex((x) => x.value === '}');
  const fail = (msg: string) => (warn(li, `${msg}: import { a, b as c, .style } from "./file.yu"`, 'error'), null);
  if (close < 0) {
    return fail('import list is missing "}"');
  }
  const names: [string, string][] = [];
  let k = 2;
  while (k < close) {
    const x = t[k];
    if (x.value === ',') {
      k++;
      continue;
    }
    if (x.kind !== 'ident' && x.kind !== 'class') {
      return fail(`Unexpected "${x.value}" in import list`);
    }
    const name = x.kind === 'class' ? `.${x.value}` : x.value;
    let alias = name;
    k++;
    if (t[k]?.kind === 'ident' && t[k].value === 'as') {
      const a = t[k + 1];
      if (
        !a ||
        (a.kind !== 'ident' && a.kind !== 'class') ||
        (a.kind === 'class') !== name.startsWith('.') ||
        a.value.startsWith('$') !== name.startsWith('$')
      ) {
        return fail(
          `"as" needs a new ${name.startsWith('.') ? 'class' : name.startsWith('$') ? 'variable' : 'name'} after "${name}"`,
        );
      }
      alias = a.kind === 'class' ? `.${a.value}` : a.value;
      k += 2;
    }
    names.push([name, alias]);
  }
  if (t[close + 1]?.value !== 'from' || t[close + 2]?.kind !== 'string') {
    return fail('Expected from "path" after the import list');
  }
  if (t.length > close + 3) {
    return fail(`Unexpected "${t[close + 3].value}" after import path`);
  }
  if (!names.length) {
    return fail('Empty import list');
  }
  return { path: t[close + 2].value, names };
}

/**
 * What an importer gets from `sub`: everything, or only exported names, or the
 * names a selective import asks for (renamed by `as`). Groups bring their
 * members, edges come along when both ends do, classes when something uses them.
 */
function narrow(sub: Diagram, wanted: [string, string][] | undefined, fail: (msg: string) => void): Diagram {
  const exp = sub.exports;
  if (!wanted && !exp) {
    return sub;
  }
  const isOpen = (name: string) => !exp || exp.includes(name);
  const rename = new Map<string, string>();
  const names = new Set<string>();
  const panelIds = new Set(sub.panels.map((p) => p.id));
  if (wanted) {
    for (const [name, alias] of wanted) {
      const id = name.replace(/^\./, '');
      // a shared setting: `import { theme } from "./kit.yu"`
      if (sub.sharedSettings?.includes(name) && !sub.nodes.has(name) && !sub.groups.has(name)) {
        if (alias !== name) {
          fail(`a setting keeps its name: import { ${name} }`);
        } else {
          names.add(name);
        }
        continue;
      }
      const exists = name.startsWith('.')
        ? id in sub.classes
        : name.startsWith('$')
          ? name.slice(1) in (sub.vars ?? {})
          : sub.nodes.has(id) || sub.groups.has(id) || panelIds.has(id) || id in (sub.defs ?? {});
      // themes are definitions like classes: every import brings them, so naming one is fine
      if (!exists && name in (sub.themes ?? {})) {
        continue;
      }
      if (!exists) {
        fail(`no "${name}" to import${exp?.length ? ` (exports: ${exp.join(', ')})` : ''}`);
      } else if (!isOpen(name)) {
        fail(`"${name}" is not exported (exports: ${exp!.join(', ') || 'none'})`);
      } else {
        names.add(name);
        if (alias !== name) {
          rename.set(name, alias);
        }
      }
    }
  } else {
    for (const x of exp!) {
      names.add(x);
    }
  }

  const inPicked = (group: string | undefined): boolean => {
    for (let g = group; g; g = sub.groups.get(g)?.parent) {
      if (names.has(g)) {
        return true;
      }
    }
    return false;
  };
  const out = emptyDiagram();
  const id = (x: string) => rename.get(x)?.replace(/^\./, '') ?? x;
  const cls = (c: string) => rename.get(`.${c}`)?.slice(1) ?? c;
  const used = new Set<string>();
  for (const g of sub.groups.values()) {
    if (names.has(g.id) || inPicked(g.parent)) {
      out.groups.set(id(g.id), {
        ...g,
        id: id(g.id),
        parent: g.parent && out.groups.has(id(g.parent)) ? id(g.parent) : undefined,
        classes: g.classes?.map(cls),
      });
      g.classes?.forEach((c) => used.add(c));
    }
  }
  const picked = (node: string) => names.has(node) || inPicked(sub.nodes.get(node)?.group);
  for (const n of sub.nodes.values()) {
    if (picked(n.id)) {
      const group = n.group && out.groups.has(id(n.group)) ? id(n.group) : undefined;
      out.nodes.set(id(n.id), { ...n, id: id(n.id), group, classes: n.classes.map(cls) });
      n.classes.forEach((c) => used.add(c));
    }
  }
  for (const e of sub.edges) {
    if (picked(e.from) && picked(e.to)) {
      // a renamed end renames the key too, so layout lines address the new ids
      const key = id(e.from) + '->' + id(e.to) + (e.key.match(/#\d+$/)?.[0] ?? '');
      out.edges.push({ ...e, key, from: id(e.from), to: id(e.to), classes: e.classes?.map(cls) });
      e.classes?.forEach((c) => used.add(c));
    }
  }
  for (const p of sub.panels) {
    if (names.has(p.id)) {
      out.panels.push({ ...p, id: id(p.id) });
    }
  }
  // a picked component brings the classes its body names
  for (const [k, def] of Object.entries(sub.defs ?? {})) {
    if (names.has(k)) {
      for (const l of def.body) {
        for (const x of lex(l).tokens) {
          if (x.kind === 'class') {
            used.add(x.value);
          }
        }
      }
    }
  }
  // shared settings: all of them for a plain import, the named ones otherwise
  out.sharedSettings = (sub.sharedSettings ?? []).filter((k) => !wanted || names.has(k));
  for (const k of out.sharedSettings) {
    out.settings[k] = sub.settings[k];
  }
  for (const [c, props] of Object.entries(sub.classes)) {
    if (names.has(`.${c}`) || used.has(c)) {
      out.classes[cls(c)] = props;
    }
  }
  out.vars = {};
  for (const [k, v] of Object.entries(sub.vars ?? {})) {
    if (names.has(`$${k}`)) {
      out.vars[(rename.get(`$${k}`) ?? `$${k}`).slice(1)] = v;
    }
  }
  out.defs = {};
  for (const [k, v] of Object.entries(sub.defs ?? {})) {
    if (names.has(k)) {
      out.defs[rename.get(k) ?? k] = v;
    }
  }
  out.themes = sub.themes;
  return out;
}

/** `a->b` for the first edge between two nodes, then `a->b#2`, `a->b#3`, … */
function edgeKey(edgeCount: Map<string, number>, from: string, to: string): string {
  const base = `${from}->${to}`;
  const n = (edgeCount.get(base) ?? 0) + 1;
  edgeCount.set(base, n);
  return n === 1 ? base : `${base}#${n}`;
}

/**
 * Merge an imported diagram into `d`. Things `d` already has keep their
 * values; imported declarations carry no source refs, so editors write
 * overrides into the importing file instead of the imported one.
 */
function mergeDiagram(d: Diagram, sub: Diagram, edgeCount: Map<string, number>): void {
  // settings belong to their file; only shared ones (`export theme: …`) come along
  for (const k of sub.sharedSettings ?? []) {
    if (!(k in d.settings) && k in sub.settings) {
      d.settings[k] = sub.settings[k];
    }
  }
  for (const [c, props] of Object.entries(sub.classes)) {
    d.classes[c] = { ...props, ...d.classes[c] };
  }
  for (const g of sub.groups.values()) {
    if (!d.groups.has(g.id)) {
      d.groups.set(g.id, { ...g, props: { ...g.props }, ref: undefined, labelRef: undefined });
    }
  }
  for (const n of sub.nodes.values()) {
    const own = d.nodes.get(n.id);
    if (!own) {
      d.nodes.set(n.id, {
        ...n,
        props: { ...n.props },
        classes: [...n.classes],
        ref: undefined,
        labelRef: undefined,
        bodyLines: undefined,
      });
      continue;
    }
    if (own.implicit && !n.implicit) {
      own.label = n.label;
      own.implicit = false;
    }
    own.props = { ...n.props, ...own.props };
    for (const c of n.classes) {
      if (!own.classes.includes(c)) {
        own.classes.push(c);
      }
    }
    own.group ??= n.group;
    if (!own.body && n.body) {
      own.body = n.body;
    }
  }
  for (const e of sub.edges) {
    d.edges.push({ ...e, key: edgeKey(edgeCount, e.from, e.to), ref: undefined, labelRef: undefined });
  }
  for (const p of sub.panels) {
    d.panels.push({ ...p, lines: undefined, ref: undefined, labelRef: undefined });
  }
  for (const [k, v] of Object.entries(sub.data ?? {})) {
    if (!(k in (d.data ??= {}))) {
      d.data[k] = v;
    }
  }
  if (sub.layout.ranks?.length) {
    (d.layout.ranks ??= []).push(...sub.layout.ranks);
  }
  if (sub.layout.aligns?.length) {
    (d.layout.aligns ??= []).push(...sub.layout.aligns);
  }
  for (const [k, v] of Object.entries(sub.vars ?? {})) {
    (d.vars ??= {})[k] ??= v;
  }
  for (const [k, v] of Object.entries(sub.defs ?? {})) {
    (d.defs ??= {})[k] ??= v;
  }
  for (const [k, v] of Object.entries(sub.themes ?? {})) {
    (d.themes ??= table({}))[k] ??= v;
  }
}

function parseEdgeStatement(
  t: Tok[],
  li: number,
  raw: string,
  d: Diagram,
  touchNode: (id: string) => NodeDecl,
  edgeCount: Map<string, number>,
  warn: (line: number, msg: string, sev?: 'error' | 'warning') => void,
  relabel: (n: NodeDecl, tok: Tok, line: number, onEdge: boolean) => void,
  useClass: (c: string, line: number) => void,
) {
  let k = 0;
  let inlineLabel = false;
  /** `a`, `a "Label" .cls [props]`, `a, b, c` — inline declarations bind to their node */
  const readNodes = (target = false): string[] => {
    const ids: string[] = [];
    let sep = true;
    while (k < t.length) {
      if (t[k].kind === 'punct' && t[k].value === ',') {
        k++;
        sep = true;
        continue;
      }
      if (t[k].kind !== 'ident') {
        break;
      }
      // `Web Server -> DB`: two words with no comma are a label, not two nodes
      if (!sep) {
        const prev = ids.pop()!;
        const words = [prev];
        while (t[k]?.kind === 'ident') {
          words.push(t[k++].value);
        }
        const lbl = words.join(' ');
        warn(
          li,
          `"${lbl}" looks like a label: write ${words.join('_').toLowerCase()} "${lbl}" (or separate nodes with commas)`,
          'error',
        );
        ids.push(prev);
        continue;
      }
      sep = false;
      const id = t[k++].value;
      ids.push(id);
      const startK = k;
      const fresh = !d.nodes.has(id);
      const n = touchNode(id);
      if (t[k]?.kind === 'string') {
        const tok = t[k++];
        const lbl = tok.value;
        // `a -> b "calls"` ends the line with a lowercase phrase: an edge label in the wrong place
        // (not in `a "build" -> b "deploy"`, where every node is labelled)
        if (target && fresh && k === t.length && !inlineLabel && /^[a-z][a-z ]*$/.test(lbl)) {
          warn(li, `"${lbl}" becomes the label of node "${id}". For an edge label write: ... -> ${id}: ${lbl}`);
        }
        relabel(n, tok, li, true);
        inlineLabel = true;
      }
      while (t[k]?.kind === 'class') {
        const c = t[k++].value;
        useClass(c, li);
        if (!n.classes.includes(c)) {
          n.classes.push(c);
        }
      }
      const own = !n.ref || n.implicit;
      if (t[k]?.kind === 'props') {
        addNodeProps(n, nodeProps(t[k], id, li, warn), li);
        if (own) {
          n.ref = { line: li, props: [t[k].start, t[k].end], insertAt: t[k].start };
        }
        k++;
      } else if (k > startK && own) {
        n.ref = { line: li, insertAt: t[k - 1].end };
      }
      if (k > startK) {
        n.implicit = false;
      }
      if (k > startK && own && !n.labelRef) {
        n.labelRef = { line: li, at: t[startK - 1].end };
      }
    }
    return ids;
  };
  let sources = readNodes();
  if (!sources.length) {
    // `"Web Server" -> db`: a quoted label with no id
    const s = t[0]?.kind === 'string' ? t[0].value : '';
    const fix = s.trim() ? `: a label needs an id, write ${toId(s.toLowerCase())} ${quote(s)}` : '';
    warn(li, `Edge needs a source node${fix}`, 'error');
    return;
  }
  const segs: { from: string[]; to: string[]; arrow: string }[] = [];
  while (k < t.length && t[k].kind === 'arrow') {
    const arrow = t[k++].value;
    const targets = readNodes(true);
    if (!targets.length) {
      warn(li, `Edge "${arrow}" needs a target node`, 'error');
      return;
    }
    segs.push({ from: sources, to: targets, arrow });
    sources = targets;
  }

  // `: label .cls [props]` — applies to every edge of the statement
  let label: string | undefined;
  const classes: string[] = [];
  let props: Props = {};
  const ref: SourceRef = { line: li, insertAt: t[k - 1].end, prefix: ':' };
  const labelRef: LabelRef = { line: li, at: t[k - 1].end, colon: false };
  if (t[k]?.kind === 'punct' && t[k].value === ':') {
    ref.insertAt = labelRef.at = t[k].end;
    labelRef.colon = undefined;
    ref.prefix = undefined;
    k++;
    const lblStart = k;
    while (k < t.length && t[k].kind !== 'class' && t[k].kind !== 'props') {
      k++;
    }
    if (k > lblStart) {
      label =
        k - lblStart === 1 && t[lblStart].kind === 'string'
          ? t[lblStart].value
          : raw.slice(t[lblStart].start, t[k - 1].end).trim();
      ref.insertAt = t[k - 1].end;
      labelRef.range = [t[lblStart].start, t[k - 1].end];
    }
    while (t[k]?.kind === 'class') {
      useClass(t[k].value, li);
      classes.push(t[k].value);
      ref.insertAt = t[k++].end;
    }
    if (t[k]?.kind === 'props') {
      props = parseProps(t[k].value);
      ref.props = [t[k].start, t[k].end];
      k++;
    }
  }
  if (k < t.length) {
    const hint = t[k].kind === 'string' ? ' (edge labels go after a colon: a -> b: "label")' : '';
    warn(li, `Unexpected "${t[k].value}" in edge${hint}`, 'error');
  }

  for (const seg of segs) {
    const info = arrowInfo(seg.arrow);
    for (const a of seg.from) {
      for (const b of seg.to) {
        let from = a;
        let to = b;
        let startHead = info.start;
        let endHead = info.end;
        if (startHead && !endHead) {
          [from, to] = [to, from];
          [startHead, endHead] = [false, true];
        }
        const e: EdgeDecl = {
          key: edgeKey(edgeCount, from, to),
          from,
          to,
          label,
          startHead,
          endHead,
          line: info.line,
          props: { ...props },
          classes: [...classes],
          ref,
          labelRef,
        };
        d.edges.push(e);
      }
    }
  }
}

const panelOverride = (d: Diagram, id: string) => ((d.layout.panels ??= {})[id] ??= {});

function parseLayoutLine(
  code: string,
  li: number,
  d: Diagram,
  warn: (line: number, msg: string, sev?: 'error' | 'warning') => void,
) {
  const words = code.replace(/\s*->\s*/g, '->').split(/\s+/);
  const head = words[0];
  const nums = (from: number, count: number): number[] | null => {
    const out: number[] = [];
    for (let i = 0; i < count; i++) {
      const v = Number(words[from + i]);
      if (!Number.isFinite(v)) {
        return null;
      }
      out.push(v);
    }
    return out;
  };
  let i = 1;
  // rank a b c: keep these nodes in one rank (a node called "rank" still takes at/size)
  const list = listsIds(head, words[1]);
  if (list && head === 'rank') {
    const ids = words.slice(1).filter(Boolean);
    if (ids.length < 2) {
      return warn(li, 'rank needs two or more node ids: rank a b c');
    }
    (d.layout.ranks ??= []).push(ids);
    return;
  }
  // align [side] a b c: line up nodes or groups (a node called "align" still takes at/size)
  if (list && head === 'align') {
    const [side, ids] = alignSide(words.slice(1).filter(Boolean));
    if (ids.length < 2) {
      return warn(li, `align needs two or more ids: align ${ALIGN_SIDES_HINT} a b c`);
    }
    (d.layout.aligns ??= []).push({ side, ids });
    return;
  }
  if (head.includes('->')) {
    const m = head.match(/^(.+?)->(.+?)(?:#(\d+))?$/);
    if (!m) {
      return warn(li, `Bad edge key "${head}"`);
    }
    const key = `${m[1]}->${m[2]}${m[3] && m[3] !== '1' ? '#' + m[3] : ''}`;
    const o = (d.layout.edges[key] ??= {});
    while (i < words.length) {
      const kw = words[i++];
      if (kw === 'via') {
        o.via = [];
        while (i + 1 < words.length && Number.isFinite(Number(words[i])) && Number.isFinite(Number(words[i + 1]))) {
          o.via.push({ x: Number(words[i]), y: Number(words[i + 1]) });
          i += 2;
        }
      } else if (kw === 'label') {
        const v = nums(i, 2);
        if (!v) {
          return warn(li, 'label expects two numbers: dx dy');
        }
        o.label = { x: v[0], y: v[1] };
        i += 2;
      } else if (kw === 'ports') {
        const a = words[i];
        const b = words[i + 1];
        if (!SIDES.has(a) || !SIDES.has(b)) {
          return warn(li, 'ports expects two sides: top|right|bottom|left|auto');
        }
        o.ports = [a as Side, b as Side];
        i += 2;
      } else {
        return warn(li, `Unknown layout keyword "${kw}"`);
      }
    }
    return;
  }
  // flow:c3 24 (or 24 -6): nudge one part of a panel (the plugin names the parts); `offset` is optional
  const colon = head.indexOf(':');
  if (colon > 0) {
    const panel = head.slice(0, colon);
    const part = head.slice(colon + 1);
    const from = words[1] === 'offset' ? 2 : 1;
    const count = words.length - from;
    // one number for a part that moves along one line, two for a free one
    const v = part && (count === 1 || count === 2) ? nums(from, count) : null;
    if (!v) {
      return warn(li, `Bad panel part "${code.trim()}" (expected panel:part d, or panel:part dx dy)`);
    }
    (panelOverride(d, panel).parts ??= {})[part] = { x: v[0], y: v[1] ?? 0 };
    return;
  }
  // flow at x y: pin a panel; panels take no size, their content decides it
  if (d.panels.some((p) => p.id === head)) {
    const v = words[1] === 'at' && words.length === 4 ? nums(2, 2) : null;
    if (!v) {
      return warn(li, `panel "${head}" takes only "at x y" in layout (its content sets the size)`);
    }
    panelOverride(d, head).at = { x: v[0], y: v[1] };
    return;
  }
  const o = (d.layout.nodes[head] ??= {});
  while (i < words.length) {
    const kw = words[i++];
    if (kw === 'at') {
      const v = nums(i, 2);
      if (!v) {
        return warn(li, 'at expects two numbers: x y');
      }
      o.x = v[0];
      o.y = v[1];
      i += 2;
    } else if (kw === 'size') {
      const v = nums(i, 2);
      if (!v) {
        return warn(li, 'size expects two numbers: width height');
      }
      o.w = v[0];
      o.h = v[1];
      i += 2;
    } else {
      return warn(li, `Unknown layout keyword "${kw}"`);
    }
  }
}
