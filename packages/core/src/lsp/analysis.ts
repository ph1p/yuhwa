/**
 * What the language service knows about one file: its parse, tokens, block
 * structure and every mention of a node, group, panel or class.
 */
import {
  parse,
  lex,
  blockBraces,
  PANELS,
  NODE_PROPS,
  EDGE_PROPS,
  GROUP_PROPS,
  type Diagram,
  type NodeDecl,
  type Tok,
} from '../index.ts';
import type { Position, Range } from 'vscode-languageserver-types';
import { isThemeColorLine } from '../core/theme.ts';
import { PLACEMENT_PROPS } from '../core/lint.ts';
import { STATEMENT_KEYWORDS } from '../core/settings.ts';
import { LIST_LINE } from '../core/align.ts';

export type NameKind = 'node' | 'group' | 'panel' | 'class';

/** One mention of a node, group, panel or class on a source line. */
export interface Occ {
  key: string;
  line: number;
  start: number;
  end: number;
}

export interface Analysis {
  diagram: Diagram;
  file?: string;
  lines: string[];
  toks: Tok[][];
  /** lines inside panel and card bodies: free text, not statements */
  opaque: boolean[];
  /** the prop lines at the top of a panel body: line → the panel's kind */
  panelProps: Map<number, string>;
  /** `{` nesting depth at the start of each line */
  depth: number[];
  /** line of the innermost `{` still open at the start of each line, -1 at the top */
  open: number[];
  /** `{ ... }` blocks as inclusive line ranges */
  blocks: [number, number][];
  /** name (classes with their dot) → what it is */
  kinds: Map<string, NameKind>;
  occ: Occ[];
  /** name → its declaring mention in this file */
  decl: Map<string, Occ>;
}

export const HEAD_KEYWORDS: Set<string> = new Set(STATEMENT_KEYWORDS);
export const ALL_PROPS: string[] = [...new Set([...NODE_PROPS, ...EDGE_PROPS, ...GROUP_PROPS])];
/** props whose value is the id of the node placed against */
const PLACEMENT = new Set(PLACEMENT_PROPS.filter((p) => p !== 'rank'));
const PLACED = new RegExp(
  `(?:^\\[|[,;])\\s*(${[...PLACEMENT].join('|')})\\s*:\\s*([\\p{L}_][\\p{L}\\p{N}_-]*)(?=\\s*(?:[,;\\]]|$))`,
  'gu',
);
/** first line that declares a node: `ref` is its last statement, `labelRef` the one that labelled it */
export const declLine = (n: NodeDecl): number | undefined => {
  const lines = [n.ref, n.labelRef].filter((r) => r && !r.generated).map((r) => r!.line);
  return lines.length ? Math.min(...lines) : undefined;
};
export const pos = (line: number, character: number): Position => ({ line, character });
export const range = (line: number, start: number, end: number): Range => ({
  start: pos(line, start),
  end: pos(line, end),
});
const keyOf = (t: Tok): string => (t.kind === 'class' ? '.' + t.value : t.value);
/** a statement's tokens without a leading `export` */
export const unexported = (t: Tok[]): Tok[] =>
  t[0]?.value === 'export' && t[0].kind === 'ident' && t.length > 1 ? t.slice(1) : t;
export const isKeywordHead = (t: Tok[]): boolean =>
  t[0].kind === 'ident' &&
  (HEAD_KEYWORDS.has(t[0].value) || (PANELS.has(t[0].value) && t[t.length - 1].value === '{')) &&
  !!t[1] &&
  t[1].kind !== 'arrow' &&
  t[1].value !== ':' &&
  t[1].value !== ',';

/** Parse `text` and index every name it mentions. */
export function analyze(
  text: string,
  file: string | undefined,
  resolve?: (path: string) => string | undefined,
  kit?: string,
): Analysis {
  const diagram = parse(text, { file, resolve, kit });
  const lines = text.split(/\r?\n/);
  const opaque = lines.map(() => false);
  const body = (r?: [number, number]) => {
    if (r) {
      for (let i = r[0] + 1; i < r[1]; i++) {
        opaque[i] = true;
      }
    }
  };
  const panelProps = new Map<number, string>();
  for (const p of diagram.panels) {
    if (!p.lines) {
      continue;
    }
    // the body is free text only after its prop lines
    const bodyAt = p.bodyAt ?? p.lines[0] + 1;
    for (let i = p.lines[0] + 1; i < bodyAt; i++) {
      panelProps.set(i, p.kind);
    }
    body([bodyAt - 1, p.lines[1]]);
  }
  for (const n of diagram.nodes.values()) {
    body(n.bodyLines);
  }
  const toks = lines.map((l, i) => (opaque[i] ? [] : lex(l).tokens));

  const depth: number[] = [];
  const open: number[] = [];
  const blocks: [number, number][] = [];
  const stack: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    depth.push(stack.length);
    open.push(stack.at(-1) ?? -1);
    for (const b of blockBraces(toks[i])) {
      if (b === '{') {
        stack.push(i);
      } else if (stack.length) {
        blocks.push([stack.pop()!, i]);
      }
    }
  }

  const kinds = new Map<string, NameKind>();
  for (const id of diagram.nodes.keys()) {
    kinds.set(id, 'node');
  }
  for (const id of diagram.groups.keys()) {
    kinds.set(id, 'group');
  }
  for (const p of diagram.panels) {
    kinds.set(p.id, 'panel');
  }
  for (const c of Object.keys(diagram.classes)) {
    kinds.set('.' + c, 'class');
  }

  const occ: Occ[] = [];
  const add = (line: number, t: Tok) => occ.push({ key: keyOf(t), line, start: t.start, end: t.end });
  const [ls, le] = diagram.layoutBlock ?? [-1, -1];
  for (let li = 0; li < lines.length; li++) {
    const t = toks[li];
    if (!t.length) {
      continue;
    }
    const known = (x: Tok | undefined): x is Tok => !!x && x.kind === 'ident' && kinds.has(x.value);
    if (li > ls && li < le) {
      // layout lines: `id at x y`, `a->b via …`, `rank a b`, `align left a b`, `panel:part dx`
      if (LIST_LINE.test(lines[li])) {
        for (const x of t.slice(1)) {
          if (known(x)) {
            add(li, x);
          }
        }
      } else {
        if (known(t[0])) {
          add(li, t[0]);
        }
        if (t[1]?.kind === 'arrow' && known(t[2])) {
          add(li, t[2]);
        }
      }
      continue;
    }
    const head = t[0].value;
    // settings, indented props, variables and `def` headers name no nodes
    let ids =
      head !== 'def' &&
      !(head === 'export' && t[1]?.value === 'def') &&
      t[1]?.value !== ':' &&
      !(head === 'export' && t[2]?.value === ':');
    let arrow = false;
    const skipHead = isKeywordHead(t);
    for (const [k, x] of t.entries()) {
      if (x.kind === 'arrow') {
        arrow = true;
      }
      // after the colon of an edge comes its label
      else if (x.kind === 'punct' && x.value === ':' && arrow) {
        ids = false;
      }
      if (x.kind === 'class') {
        add(li, x);
      } else if (ids && known(x) && !(k === 0 && skipHead)) {
        add(li, x);
      } else if (x.kind === 'props') {
        // `[below: a]` names the node it is placed against
        // blank out quoted values first, so `sub: "x, below: a"` names nothing
        const bare = lines[li].slice(x.start, x.end).replace(/(["'])(?:\\.|(?!\1).)*\1?/g, (q) => ' '.repeat(q.length));
        for (const m of bare.matchAll(PLACED)) {
          const start = x.start + m.index + m[0].length - m[2].length;
          if (kinds.get(m[2]) === 'node') {
            occ.push({ key: m[2], line: li, start, end: start + m[2].length });
          }
        }
      }
    }
    // the indented line form: `  below: a`
    if (PLACEMENT.has(head) && t[1]?.value === ':' && known(t[2]) && t.length === 3) {
      add(li, t[2]);
    }
  }

  const decl = new Map<string, Occ>();
  // first occurrence of each key on each line, so declaring stays linear
  const first = new Map<string, Occ>();
  for (const x of occ) {
    if (!first.has(`${x.line}\0${x.key}`)) {
      first.set(`${x.line}\0${x.key}`, x);
    }
  }
  const declare = (key: string, line: number | undefined) => {
    const o = line === undefined ? undefined : first.get(`${line}\0${key}`);
    if (o) {
      decl.set(key, o);
    }
  };
  for (const n of diagram.nodes.values()) {
    declare(n.id, declLine(n));
  }
  for (const g of diagram.groups.values()) {
    if (!g.ref?.generated && !g.labelRef?.id) {
      declare(g.id, g.ref?.line);
    }
  }
  for (const p of diagram.panels) {
    declare(p.id, p.lines?.[0]);
  }
  for (const [c, line] of Object.entries(diagram.classLines ?? {})) {
    declare('.' + c, line);
  }

  const a: Analysis = { diagram, file, lines, toks, opaque, panelProps, depth, open, blocks, kinds, occ, decl };
  return a;
}

export function occAt(a: Analysis, p: Position): Occ | undefined {
  return a.occ.find((o) => o.line === p.line && o.start <= p.character && p.character <= o.end);
}

export function tokAt(a: Analysis, p: Position): Tok | undefined {
  return a.toks[p.line]?.find((t) => t.start <= p.character && p.character <= t.end);
}

/**
 * true when `line` holds a key of a theme definition: indented under
 * `theme name extends paper`
 */
export function inThemeBlock(a: Analysis, line: number): boolean {
  const isTheme = (t: Tok[]) => t[t[0]?.value === 'export' ? 1 : 0]?.value === 'theme' && t[1]?.value !== ':';
  const decl = a.depth[line] === 0 ? declAbove(a, line) : -1;
  return decl >= 0 && isTheme(a.toks[decl]);
}

/**
 * The declaration that `line` is indented under, whose props its `key: value`
 * lines set (as `parse` does), or -1.
 */
export function declAbove(a: Analysis, line: number): number {
  const indent = (l: number) => a.lines[l].match(/^\s*/)![0].length;
  for (let l = line - 1; l >= 0; l--) {
    const t = a.toks[l];
    // `key: value` lines, and a theme's `color NAME: VALUE`, belong to the declaration above
    const keyLine = t[0]?.kind === 'ident' && t[1]?.value === ':';
    if (!t.length || keyLine || isThemeColorLine(t)) {
      continue;
    }
    // `}` closes a block and forgets the declaration
    return t[0].value !== '}' && indent(l) < indent(line) ? l : -1;
  }
  return -1;
}

/** Props an indented line under the declaration on `line` can set. */
export function declProps(a: Analysis, line: number): string[] {
  const t = unexported(a.toks[line]);
  if (t[0].kind === 'class') {
    return ALL_PROPS;
  }
  if (t[0].value === 'group') {
    return GROUP_PROPS;
  }
  return t.some((x) => x.kind === 'arrow') ? EDGE_PROPS : NODE_PROPS;
}

/**
 * Where a name quoted in a diagnostic sits on its line: a whole word, so `shap`
 * is not found inside `shape`, and with `props` the one inside `[...]`, so the
 * value in `red [shape: red]` wins over the node id.
 */
export function findQuoted(code: string, q: string, props: boolean): number {
  const re = new RegExp(`(?<![\\w-])${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'g');
  let first = -1;
  for (const m of code.matchAll(re)) {
    const depth = code
      .slice(0, m.index)
      .split('')
      .reduce((n, c) => n + (c === '[' ? 1 : c === ']' ? -1 : 0), 0);
    if (props && depth > 0) {
      return m.index;
    }
    if (first < 0) {
      first = m.index;
    }
  }
  return first >= 0 ? first : code.indexOf(q);
}
