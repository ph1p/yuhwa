/** The lexer and the prop-list reader and writer shared by the parser and source edits. */
import { TONES, isColor } from './theme.ts';
import { SHAPE_ALIASES } from './shapes.ts';
import { SHAPE_KINDS } from './extend.ts';
import type { LineStyle, NodeDecl, Props } from './types.ts';
import { CURVES } from './settings.ts';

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
const TONE_SET = new Set([...TONES, 'violet']);
const isShape = (k: string) => SHAPE_KINDS.has(k) || k in SHAPE_ALIASES;

const IDENT_RE = /^[\p{L}_][\p{L}\p{N}_]*(?:-[\p{L}\p{N}_]+)*/u;
const ARROW_RE = /^(<)?(--|-|\.\.|==|=)(>)?/;
const CLASS_RE = /^\.[\p{L}_][\p{L}\p{N}_-]*/u;
/** `Label text .cls .cls [props]` after `id:` → label, classes, props */
export const KEYED_TAIL_RE: RegExp = /^(.*?)((?:\s+\.[\p{L}_][\p{L}\p{N}_-]*)*)\s*(\[[^\]]*\])?$/su;
const NUMBER_RE = /^-?\d+(?:\.\d+)?/;

export function unescape(s: string): string {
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
export function addNodeProps(n: NodeDecl, props: Props, li: number): void {
  Object.assign(n.props, props);
  for (const k in props) {
    (n.propAt ??= {})[k] = li;
  }
}

/** `[...]` after a node id. `A[Web Server]` is Mermaid for a label, not a prop list. */
export function nodeProps(tok: Tok, id: string, li: number, warn: (line: number, msg: string) => void): Props {
  const v = tok.value.trim();
  if (/\s/.test(v) && !/[:,;]/.test(v)) {
    warn(li, `[${v}] looks like a Mermaid label. Write: ${id} "${v}" (props are separated by commas)`);
    return {};
  }
  return parseProps(tok.value);
}

/**
 * a prop name as written → its canonical key: on a node or edge `tone` is the
 * old name of `color`; a theme has keys of its own, so it reads them with `alias` off
 */
export const propKey = (k: string, alias = true): string => {
  const key = k.trim().toLowerCase();
  return alias && key === 'tone' ? 'color' : key;
};

/** Parse the inside of a `[...]` block: `key: value, key: value, flag` */
export function parseProps(raw = '', alias = true): Props {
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
    const key = propKey(p.slice(0, colon), alias);
    let value = p.slice(colon + 1).trim();
    if (/^(["']).*\1$/s.test(value)) {
      value = unescape(value.slice(1, -1));
    }
    out[key] = value;
  }
  return out;
}

/** `text // comment` → `text`; a search for one fixed-width mark, so a long whitespace run stays linear */
export const stripComment = (s: string): string => {
  const i = s.search(/\s\/\//);
  return i < 0 ? s : s.slice(0, i).trimEnd();
};

/** a `[props]` group ending a line; `[[x]]` (an inline chip) is not one */
const TRAILING_PROPS = /(?<!\[)\[([^[\]]*)\]\s*$/;

/**
 * `text [props]` → the text before the bracket and its props. `accept` may
 * refuse a bracket (it then stays part of the text), e.g. one whose keys
 * the statement does not know. `alias` is passed on to `parseProps`.
 */
export function splitTrailingProps(text: string, accept?: (p: Props) => boolean, alias = true): [string, Props] {
  // the blank run before the bracket is trimmed here: a leading `\s*` in the
  // regex retries from every blank of a long run, which is quadratic
  const m = text.match(TRAILING_PROPS);
  const p = m ? parseProps(m[1], alias) : undefined;
  return p && (!accept || accept(p)) ? [text.slice(0, m!.index).trimEnd(), p] : [text, {}];
}

/**
 * Set or remove one prop in the `[...]` at the end of a line, adding or
 * dropping the brackets as needed: `commit "x" [tag: v1]` → `commit "x" [tag: v1, red]`.
 */
export function setTrailingProp(
  line: string,
  name: string,
  value: string | null,
  accept?: (p: Props) => boolean,
): string {
  const key = propKey(name);
  const [rest, props] = splitTrailingProps(line, accept);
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

export function arrowInfo(a: string): { start: boolean; end: boolean; line: LineStyle } {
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
/** `s` as a double-quoted string the lexer reads back unchanged (the inverse of `unescape`) */
export const quote = (s: string): string =>
  `"${s
    .replace(/[\\"]/g, '\\$&')
    .replace(/\r\n?|\n/g, '\\n')
    .replace(/\t/g, '\\t')}"`;

/** `"a \"b\""` or `'a'` → `a "b"` / `a`, escapes undone; an unquoted value is only trimmed */
export const unquote = (s: string): string =>
  /^(["']).*\1$/s.test(s.trim()) ? unescape(s.trim().slice(1, -1)) : s.trim();
