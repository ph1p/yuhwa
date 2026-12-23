/** The lexer and the prop-list reader and writer shared by the parser and source edits. */
import { TONES, isColor } from './theme.ts';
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
const isShape = (kind: string) => SHAPE_KINDS.has(kind);

/**
 * Pattern source for free text up to whatever follows it: words of `char` with
 * blanks between, shortest first, never starting or ending in a blank. Use it
 * instead of `.+?` next to `\s*`: there both match blanks, and a line that does
 * not match is retried for every split of a long run of them. `first` narrows
 * the first character.
 */
export const words = (char: string = String.raw`\S`, first: string = char): string =>
  String.raw`${first}${char}*?(?:\s+${char}+?)*?`;
/** `words` of anything but blanks and the `excluded` characters, written as inside `[^ ]` */
export const wordsWithout = (excluded: string): string => words(String.raw`[^\s${excluded}]`);

const IDENT_RE = /^[\p{L}_][\p{L}\p{N}_]*(?:-[\p{L}\p{N}_]+)*/u;
/**
 * The arrows, longest first. Heads: `<` at the start, `>` at the end. Without
 * heads only `--` (solid) and `==` (thick) are lines: `..` is a range and
 * `---` a divider.
 */
const ARROW_RE = /^(?:<-->|<\.\.>|<->|<=>|<--|<\.\.|<-|<=|-->|\.\.>|->|=>|--|==)/;
const CLASS_RE = /^\.[\p{L}_][\p{L}\p{N}_-]*/u;
/** `Label text .cls .cls [props]` after `id:` → label, classes, props */
export const KEYED_TAIL_RE: RegExp = new RegExp(
  String.raw`^(|${words()})((?:\s+\.[\p{L}_][\p{L}\p{N}_-]*)*)\s*(\[[^\]]*\])?$`,
  'su',
);
const NUMBER_RE = /^-?\d+(?:\.\d+)?/;

export function unescape(text: string): string {
  return text.replace(/\\(n|t|"|'|\\)/g, (_, escaped: string) =>
    escaped === 'n' ? '\n' : escaped === 't' ? '\t' : escaped,
  );
}

/** Split one source line into tokens (strings, `[...]` props, ids, classes, arrows, …). */
export function lex(line: string): LexedLine {
  const tokens: Tok[] = [];
  let i = 0;
  const length = line.length;
  while (i < length) {
    const char = line[i];
    // any whitespace: NBSP and em spaces come with text pasted from web pages
    if (/\s/.test(char)) {
      i++;
      continue;
    }
    // `//` starts a comment only at a word boundary: `link: https://x` and `a//b` stay text
    if (char === '/' && line[i + 1] === '/' && (i === 0 || /\s/.test(line[i - 1]))) {
      return { tokens, codeEnd: i };
    }
    const rest = line.slice(i);
    if (char === '"' || char === "'") {
      let j = i + 1;
      while (j < length && line[j] !== char) {
        j += line[j] === '\\' ? 2 : 1;
      }
      tokens.push({ kind: 'string', value: unescape(line.slice(i + 1, j)), start: i, end: Math.min(j + 1, length) });
      i = j + 1;
      continue;
    }
    if (char === '[') {
      let j = i + 1;
      let quoteChar: string | null = null;
      while (j < length) {
        const bracketChar = line[j];
        if (quoteChar) {
          if (bracketChar === '\\') {
            j++;
          } else if (bracketChar === quoteChar) {
            quoteChar = null;
          }
        } else if (bracketChar === '"' || bracketChar === "'") {
          quoteChar = bracketChar;
        } else if (bracketChar === ']') {
          break;
        }
        j++;
      }
      tokens.push({ kind: 'props', value: line.slice(i + 1, j), start: i, end: Math.min(j + 1, length) });
      i = j + 1;
      continue;
    }
    let match: RegExpMatchArray | null;
    // `$name` only survives into tokens in export/import lists
    if (char === '$' && (match = rest.match(/^\$[A-Za-z_]\w*/))) {
      tokens.push({ kind: 'ident', value: match[0], start: i, end: i + match[0].length });
      i += match[0].length;
      continue;
    }
    if ((match = rest.match(CLASS_RE))) {
      tokens.push({ kind: 'class', value: match[0].slice(1), start: i, end: i + match[0].length });
      i += match[0].length;
      continue;
    }
    if ((match = rest.match(IDENT_RE))) {
      tokens.push({ kind: 'ident', value: match[0], start: i, end: i + match[0].length });
      i += match[0].length;
      continue;
    }
    if ((match = rest.match(NUMBER_RE))) {
      tokens.push({ kind: 'number', value: match[0], start: i, end: i + match[0].length });
      i += match[0].length;
      continue;
    }
    if ((match = rest.match(ARROW_RE))) {
      tokens.push({ kind: 'arrow', value: match[0], start: i, end: i + match[0].length });
      i += match[0].length;
      continue;
    }
    if ('{},:'.includes(char)) {
      tokens.push({ kind: 'punct', value: char, start: i, end: i + 1 });
      i++;
      continue;
    }
    const word = rest.match(/^\S+/)!;
    tokens.push({ kind: 'word', value: word[0], start: i, end: i + word[0].length });
    i += word[0].length;
  }
  return { tokens, codeEnd: length };
}

/**
 * The `{` and `}` of a lexed line that open or close a block. Braces after the
 * first `:` belong to a label or a value (`footer: {teal: v1.0}`), not to the
 * structure.
 */
export function blockBraces(tokens: Tok[]): ('{' | '}')[] {
  const out: ('{' | '}')[] = [];
  for (const token of tokens) {
    if (token.kind !== 'punct') {
      continue;
    }
    if (token.value === ':') {
      break;
    }
    if (token.value === '{' || token.value === '}') {
      out.push(token.value);
    }
  }
  return out;
}

/** Merge `[...]` props into a node, noting the line each one came from. */
export function addNodeProps(node: NodeDecl, props: Props, lineIndex: number): void {
  Object.assign(node.props, props);
  for (const key in props) {
    (node.propAt ??= {})[key] = lineIndex;
  }
}

/** `[...]` after a node id. `A[Web Server]` is Mermaid for a label, not a prop list. */
export function nodeProps(token: Tok, id: string, lineIndex: number, warn: (line: number, msg: string) => void): Props {
  const inside = token.value.trim();
  if (/\s/.test(inside) && !/[:,;]/.test(inside)) {
    warn(lineIndex, `[${inside}] looks like a Mermaid label. Write: ${id} "${inside}" (props are separated by commas)`);
    return {};
  }
  return parseProps(token.value);
}

/** a prop name as written → its key */
export const propKey = (name: string): string => name.trim().toLowerCase();

/** Parse the inside of a `[...]` block: `key: value, key: value, flag` */
export function parseProps(raw = ''): Props {
  const out: Props = {};
  const parts: string[] = [];
  let current = '';
  let quoteChar: string | null = null;
  // commas inside `rgb(…)` / `hsl(…)` do not split
  let depth = 0;
  for (let i = 0; i < raw.length; i++) {
    const char = raw[i];
    if (quoteChar) {
      current += char;
      if (char === '\\') {
        current += raw[++i] ?? '';
      } else if (char === quoteChar) {
        quoteChar = null;
      }
    } else if (char === '"' || char === "'") {
      quoteChar = char;
      current += char;
    } else if (char === '(') {
      depth++;
      current += char;
    } else if (char === ')') {
      depth = Math.max(0, depth - 1);
      current += char;
    } else if ((char === ',' || char === ';') && !depth) {
      parts.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  parts.push(current);
  for (const part of parts) {
    const entry = part.trim();
    if (!entry) {
      continue;
    }
    // `shape=cylinder` (the attribute habit) reads as `shape: cylinder`
    const colonAt = entry.indexOf(':');
    const colon = colonAt >= 0 ? colonAt : /^[\w-]+\s*=/.test(entry) ? entry.indexOf('=') : -1;
    if (colon < 0) {
      const flag = entry.toLowerCase();
      // a bare value names its key: [blue] == [color: blue], [cylinder] == [shape: cylinder]
      if (TONE_SET.has(flag)) {
        out.color = flag;
      } else if (isShape(flag)) {
        out.shape = flag;
      } else if (CURVES.has(flag)) {
        out.curve = flag;
      } else if (isColor(entry)) {
        out.color = entry;
      } else {
        out[flag] = 'true';
      }
      continue;
    }
    const key = propKey(entry.slice(0, colon));
    let value = entry.slice(colon + 1).trim();
    if (/^(["']).*\1$/s.test(value)) {
      value = unescape(value.slice(1, -1));
    }
    out[key] = value;
  }
  return out;
}

/** `text // comment` → `text`; a search for one fixed-width mark, so a long whitespace run stays linear */
export const stripComment = (text: string): string => {
  const i = text.search(/\s\/\//);
  return i < 0 ? text : text.slice(0, i).trimEnd();
};

/** a `[props]` group ending a line */
const TRAILING_PROPS = /(?<!\[)\[([^[\]]*)\]\s*$/;

/**
 * `text [props]` → the text before the bracket and its props. `accept` may
 * refuse a bracket (it then stays part of the text), e.g. one whose keys
 * the statement does not know.
 */
export function splitTrailingProps(text: string, accept?: (props: Props) => boolean): [string, Props] {
  // the blank run before the bracket is trimmed here: a leading `\s*` in the
  // regex retries from every blank of a long run, which is quadratic
  const match = text.match(TRAILING_PROPS);
  const props = match ? parseProps(match[1]) : undefined;
  return props && (!accept || accept(props)) ? [text.slice(0, match!.index).trimEnd(), props] : [text, {}];
}

/**
 * Set or remove one prop in the `[...]` at the end of a line, adding or
 * dropping the brackets as needed: `commit "x" [tag: v1]` → `commit "x" [tag: v1, red]`.
 */
export function setTrailingProp(
  line: string,
  name: string,
  value: string | null,
  accept?: (parsed: Props) => boolean,
): string {
  const key = propKey(name);
  const [rest, props] = splitTrailingProps(line, accept);
  if (value === null) {
    delete props[key];
  } else {
    props[key] = value;
  }
  const head = rest.trimEnd();
  const serialized = serializeProps(props);
  return serialized ? `${head} [${serialized}]` : head;
}

/** accepts a `[props]` group that only sets a color, so `Launch [beta]` stays text */
export const onlyColor = (props: Props): boolean => {
  const keys = Object.keys(props);
  return keys.length === 1 && keys[0] === 'color' && isColor(props.color);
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
  accept?: (props: Props) => boolean,
): string {
  const key = propKey(name);
  const [rest, tail] = splitTrailingProps(line, accept);
  const atEnd = Object.keys(tail).length > 0 && head.test(rest);
  const out = (atEnd ? rest.trimEnd() : line).replace(
    head,
    (_, before: string, propText: string | undefined, after: string) => {
      const { [key]: _old, ...others } = parseProps(propText);
      const serialized = serializeProps(atEnd || value === null ? others : { [key]: value, ...others });
      return `${before}${serialized ? ` [${serialized}]` : ''}${after}`;
    },
  );
  if (!atEnd) {
    return out;
  }
  if (value === null) {
    delete tail[key];
  } else {
    tail[key] = value;
  }
  const serialized = serializeProps(tail);
  return serialized ? `${out} [${serialized}]` : out;
}

export function serializeProps(props: Props): string {
  return Object.entries(props)
    .map(([key, value]) => {
      if (value === 'true' && !TONE_SET.has(key) && !isShape(key) && !CURVES.has(key) && !isColor(key)) {
        return key;
      }
      // a color goes bare: [red], [#f80], [rgb(1, 2, 3)]
      if (
        key === 'color' &&
        isColor(value) &&
        !isShape(value) &&
        !CURVES.has(value.toLowerCase()) &&
        !/[;[\]]/.test(value)
      ) {
        return value;
      }
      return `${key}: ${serializeValue(value)}`;
    })
    .join(', ');
}

/** a prop value as written after `key: `, quoted when it holds what parseProps splits on */
export function serializeValue(value: string): string {
  // quotes and parens would change how parseProps splits what follows
  return /[,;[\]"'()\n\r]|^\s|\s$|^$/.test(value) ? quote(value) : value;
}

export function arrowInfo(arrow: string): { start: boolean; end: boolean; line: LineStyle } {
  const start = arrow.startsWith('<');
  const end = arrow.endsWith('>');
  const body = arrow.replace(/[<>]/g, '');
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
/** `text` as a double-quoted string the lexer reads back unchanged (the inverse of `unescape`) */
export const quote = (text: string): string =>
  `"${text
    .replace(/[\\"]/g, '\\$&')
    .replace(/\r\n?|\n/g, '\\n')
    .replace(/\t/g, '\\t')}"`;

/** `"a \"b\""` or `'a'` → `a "b"` / `a`, escapes undone; an unquoted value is only trimmed */
export const unquote = (text: string): string =>
  /^(["']).*\1$/s.test(text.trim()) ? unescape(text.trim().slice(1, -1)) : text.trim();
