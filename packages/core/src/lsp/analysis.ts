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
import type { ParseOptions } from '../core/state.ts';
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
  /** a panel body line → the words its kind starts a statement with, when the kind lists them */
  bodyKeywords: Map<number, ReadonlySet<string>>;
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
const PLACEMENT = new Set(PLACEMENT_PROPS.filter((prop) => prop !== 'rank'));
const PLACED = new RegExp(
  `(?:^\\[|[,;])\\s*(${[...PLACEMENT].join('|')})\\s*:\\s*([\\p{L}_][\\p{L}\\p{N}_-]*)(?=\\s*(?:[,;\\]]|$))`,
  'gu',
);
/** first line that declares a node: `ref` is its last statement, `labelRef` the one that labelled it */
export const declLine = (node: NodeDecl): number | undefined => {
  const lines = [node.ref, node.labelRef].filter((ref) => ref && !ref.generated).map((ref) => ref!.line);
  return lines.length ? Math.min(...lines) : undefined;
};
export const pos = (line: number, character: number): Position => ({ line, character });
export const range = (line: number, start: number, end: number): Range => ({
  start: pos(line, start),
  end: pos(line, end),
});
const keyOf = (tok: Tok) => (tok.kind === 'class' ? '.' + tok.value : tok.value);
/** a statement's tokens without a leading `export` */
export const unexported = (toks: Tok[]): Tok[] =>
  toks[0]?.value === 'export' && toks[0].kind === 'ident' && toks.length > 1 ? toks.slice(1) : toks;
export const isKeywordHead = (toks: Tok[]): boolean =>
  toks[0].kind === 'ident' &&
  (HEAD_KEYWORDS.has(toks[0].value) || (PANELS.has(toks[0].value) && toks[toks.length - 1].value === '{')) &&
  !!toks[1] &&
  toks[1].kind !== 'arrow' &&
  toks[1].value !== ':' &&
  toks[1].value !== ',';

const KEYWORD_SETS = new WeakMap<readonly string[], ReadonlySet<string>>();

/** a panel kind's `keywords` as a set, built once per kind */
function keywordSet(keywords: readonly string[]): ReadonlySet<string> {
  let words = KEYWORD_SETS.get(keywords);
  if (!words) {
    words = new Set(keywords);
    KEYWORD_SETS.set(keywords, words);
  }
  return words;
}

/** Parse `text` and index every name it mentions. */
export function analyze(
  text: string,
  file: string | undefined,
  resolve?: (path: string) => string | undefined,
  shared: Pick<ParseOptions, 'kit' | 'settings' | 'vars' | 'classes' | 'themes'> = {},
): Analysis {
  const diagram = parse(text, { ...shared, file, resolve });
  const lines = text.split(/\r?\n/);
  const opaque = lines.map(() => false);
  const body = (lineRange?: [number, number]) => {
    if (lineRange) {
      for (let i = lineRange[0] + 1; i < lineRange[1]; i++) {
        opaque[i] = true;
      }
    }
  };
  const panelProps = new Map<number, string>();
  const bodyKeywords = new Map<number, ReadonlySet<string>>();
  for (const panel of diagram.panels) {
    if (!panel.lines) {
      continue;
    }
    const keywords = PANELS.get(panel.kind)?.keywords;
    if (keywords) {
      const words = keywordSet(keywords);
      for (let i = panel.lines[0] + 1; i < panel.lines[1]; i++) {
        bodyKeywords.set(i, words);
      }
    }
    // the body is free text only after its prop lines
    const bodyAt = panel.bodyAt ?? panel.lines[0] + 1;
    for (let i = panel.lines[0] + 1; i < bodyAt; i++) {
      panelProps.set(i, panel.kind);
    }
    body([bodyAt - 1, panel.lines[1]]);
  }
  for (const node of diagram.nodes.values()) {
    body(node.bodyLines);
  }
  const toks = lines.map((line, i) => (opaque[i] ? [] : lex(line).tokens));

  const depth: number[] = [];
  const open: number[] = [];
  const blocks: [number, number][] = [];
  const stack: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    depth.push(stack.length);
    open.push(stack.at(-1) ?? -1);
    for (const brace of blockBraces(toks[i])) {
      if (brace === '{') {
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
  for (const panel of diagram.panels) {
    kinds.set(panel.id, 'panel');
  }
  for (const cls of Object.keys(diagram.classes)) {
    kinds.set('.' + cls, 'class');
  }

  const occ: Occ[] = [];
  const add = (line: number, tok: Tok) => occ.push({ key: keyOf(tok), line, start: tok.start, end: tok.end });
  const [layoutStart, layoutEnd] = diagram.layoutBlock ?? [-1, -1];
  for (let li = 0; li < lines.length; li++) {
    const lineToks = toks[li];
    if (!lineToks.length) {
      continue;
    }
    const known = (tok: Tok | undefined): tok is Tok => !!tok && tok.kind === 'ident' && kinds.has(tok.value);
    if (li > layoutStart && li < layoutEnd) {
      // layout lines: `id at x y`, `a->b via …`, `rank a b`, `align left a b`, `panel:part dx`
      if (LIST_LINE.test(lines[li])) {
        for (const tok of lineToks.slice(1)) {
          if (known(tok)) {
            add(li, tok);
          }
        }
      } else {
        if (known(lineToks[0])) {
          add(li, lineToks[0]);
        }
        if (lineToks[1]?.kind === 'arrow' && known(lineToks[2])) {
          add(li, lineToks[2]);
        }
      }
      continue;
    }
    const head = lineToks[0].value;
    // settings, indented props, variables and `def` headers name no nodes
    let ids =
      head !== 'def' &&
      !(head === 'export' && lineToks[1]?.value === 'def') &&
      lineToks[1]?.value !== ':' &&
      !(head === 'export' && lineToks[2]?.value === ':');
    let arrow = false;
    const skipHead = isKeywordHead(lineToks);
    for (const [index, tok] of lineToks.entries()) {
      if (tok.kind === 'arrow') {
        arrow = true;
      }
      // after the colon of an edge comes its label
      else if (tok.kind === 'punct' && tok.value === ':' && arrow) {
        ids = false;
      }
      if (tok.kind === 'class') {
        add(li, tok);
      } else if (ids && known(tok) && !(index === 0 && skipHead)) {
        add(li, tok);
      } else if (tok.kind === 'props') {
        // `[below: a]` names the node it is placed against
        // blank out quoted values first, so `sub: "x, below: a"` names nothing
        const bare = lines[li]
          .slice(tok.start, tok.end)
          .replace(/(["'])(?:\\.|(?!\1).)*\1?/g, (quoted) => ' '.repeat(quoted.length));
        for (const match of bare.matchAll(PLACED)) {
          const start = tok.start + match.index + match[0].length - match[2].length;
          if (kinds.get(match[2]) === 'node') {
            occ.push({ key: match[2], line: li, start, end: start + match[2].length });
          }
        }
      }
    }
    // the indented line form: `  below: a`
    if (PLACEMENT.has(head) && lineToks[1]?.value === ':' && known(lineToks[2]) && lineToks.length === 3) {
      add(li, lineToks[2]);
    }
  }

  const decl = new Map<string, Occ>();
  // first occurrence of each key on each line, so declaring stays linear
  const first = new Map<string, Occ>();
  for (const mention of occ) {
    if (!first.has(`${mention.line}\0${mention.key}`)) {
      first.set(`${mention.line}\0${mention.key}`, mention);
    }
  }
  const declare = (key: string, line: number | undefined) => {
    const mention = line === undefined ? undefined : first.get(`${line}\0${key}`);
    if (mention) {
      decl.set(key, mention);
    }
  };
  for (const node of diagram.nodes.values()) {
    declare(node.id, declLine(node));
  }
  for (const group of diagram.groups.values()) {
    if (!group.ref?.generated && !group.labelRef?.id) {
      declare(group.id, group.ref?.line);
    }
  }
  for (const panel of diagram.panels) {
    declare(panel.id, panel.lines?.[0]);
  }
  for (const [cls, line] of Object.entries(diagram.classLines ?? {})) {
    declare('.' + cls, line);
  }

  return { diagram, file, lines, toks, opaque, bodyKeywords, panelProps, depth, open, blocks, kinds, occ, decl };
}

export function occAt(analysis: Analysis, position: Position): Occ | undefined {
  return analysis.occ.find(
    (mention) =>
      mention.line === position.line && mention.start <= position.character && position.character <= mention.end,
  );
}

export function tokAt(analysis: Analysis, position: Position): Tok | undefined {
  return analysis.toks[position.line]?.find((tok) => tok.start <= position.character && position.character <= tok.end);
}

/**
 * true when `line` holds a key of a theme definition: indented under
 * `theme name extends paper`
 */
export function inThemeBlock(analysis: Analysis, line: number): boolean {
  const decl = analysis.depth[line] === 0 ? declAbove(analysis, line) : -1;
  if (decl < 0) {
    return false;
  }
  const head = unexported(analysis.toks[decl]);
  return head[0]?.value === 'theme' && head[1]?.value !== ':';
}

/**
 * The declaration that `line` is indented under, whose props its `key: value`
 * lines set (as `parse` does), or -1.
 */
export function declAbove(analysis: Analysis, line: number): number {
  const indent = (at: number) => analysis.lines[at].match(/^\s*/)![0].length;
  for (let above = line - 1; above >= 0; above--) {
    const toks = analysis.toks[above];
    // `key: value` lines, and a theme's `color NAME: VALUE`, belong to the declaration above
    const keyLine = toks[0]?.kind === 'ident' && toks[1]?.value === ':';
    if (!toks.length || keyLine || isThemeColorLine(toks)) {
      continue;
    }
    // `}` closes a block and forgets the declaration
    return toks[0].value !== '}' && indent(above) < indent(line) ? above : -1;
  }
  return -1;
}

/** Props an indented line under the declaration on `line` can set. */
export function declProps(analysis: Analysis, line: number): string[] {
  const toks = unexported(analysis.toks[line]);
  if (toks[0].kind === 'class') {
    return ALL_PROPS;
  }
  if (toks[0].value === 'group') {
    return GROUP_PROPS;
  }
  return toks.some((tok) => tok.kind === 'arrow') ? EDGE_PROPS : NODE_PROPS;
}

/**
 * Where a name quoted in a diagnostic sits on its line: a whole word, so `shap`
 * is not found inside `shape`, and with `props` the one inside `[...]`, so the
 * value in `red [shape: red]` wins over the node id.
 */
export function findQuoted(code: string, quoted: string, props: boolean): number {
  const pattern = new RegExp(`(?<![\\w-])${quoted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'g');
  let first = -1;
  for (const match of code.matchAll(pattern)) {
    const depth = code
      .slice(0, match.index)
      .split('')
      .reduce((count, char) => count + (char === '[' ? 1 : char === ']' ? -1 : 0), 0);
    if (props && depth > 0) {
      return match.index;
    }
    if (first < 0) {
      first = match.index;
    }
  }
  return first >= 0 ? first : code.indexOf(quoted);
}
