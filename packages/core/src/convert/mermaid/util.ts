/** Helpers shared by the Mermaid converters. */
import { table } from '../../core/guard.ts';
import { quote as lexQuote, words, wordsWithout } from '../../core/lex.ts';
import { STATEMENT_KEYWORDS } from '../../core/settings.ts';

/** one source line after the header, with its 1-based line number */
export interface Line {
  text: string;
  line: number;
  /** leading whitespace width, for indent-based types (mindmap, kanban) */
  indent: number;
}

export interface Ctx {
  /** what follows the diagram keyword on the header line */
  header: string;
  /** the diagram keyword, e.g. `railroad-abnf-beta` */
  type?: string;
  /** title from front matter, if any */
  title?: string;
  warn(line: number, message: string): void;
  /** warn once per key: repeated unsupported statements give one message */
  warnOnce(key: string, line: number, message: string): void;
}

export type Converter = (lines: Line[], ctx: Ctx) => string[];

/** a quoted yuhwa string */
export const quote = (text: string): string => JSON.stringify(text);

/**
 * `text` bare, or in double quotes when `special` matches it. `"` and `\` inside
 * the quotes are escaped; the lexer's and the panels' unquote undo that.
 */
export const quoteIf = (text: string, special: RegExp): string => (special.test(text) ? lexQuote(text) : text);

/**
 * A setting value (`key: value`), quoted only when it would not read back bare:
 * quotes, braces, line breaks, edge spaces or ` //`, which starts a comment.
 */
export const settingValue = (value: string): string => quoteIf(value, /[\n\r"'{}]|\s\/\/|^\s|\s$/);

/** a prop value, quoted unless it is one plain word */
export const pv = (value: string): string => (/^[\p{L}\p{N}_.#/-]+$/u.test(value) ? value : quote(value));

/** Mermaid label text: quotes, `<br>`, entities and inline HTML removed */
export function cleanLabel(label: string, keepMarkdown = false): string {
  let text = label.trim();
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    text = text.slice(1, -1);
  }
  text = text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(b|i|em|strong|span|code)[^>]*>/gi, '')
    .replace(/&quot;|#quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/#59;/g, ';')
    .replace(/\bfa[bsr]?:fa-[\w-]+\s*/g, '')
    .replace(/^`(.*)`$/s, '$1');
  if (!keepMarkdown) {
    text = text.replace(/\*\*(.+?)\*\*/g, '$1');
  }
  return text.trim();
}

/** line breaks, with the blanks around them, as one blank */
export const joinLines = (text: string): string => text.replace(/\s+/g, (run) => (run.includes('\n') ? ' ' : run));

/** label text on one line, for panel bodies */
export const oneLine = (label: string, keepMarkdown = false): string => joinLines(cleanLabel(label, keepMarkdown));

/** a yuhwa id from any Mermaid name */
export function toId(raw: string, reserved: Set<string> = RESERVED): string {
  let id = raw
    .trim()
    .replace(/^"(.*)"$/, '$1')
    .replace(/[^\p{L}\p{N}_-]+/gu, '_')
    .replace(/^[-_]+(?=.)|-+$/g, '');
  if (!/^[\p{L}_]/u.test(id)) {
    id = 'n' + id;
  }
  if (reserved.has(id)) {
    id += '_';
  }
  return id;
}

/**
 * The yuhwa id for a Mermaid name, remembered in `ids`. Names that sanitize to
 * the same id (`a.b`, `a_b`) get `_2`, `_3`, ... so they stay separate nodes.
 */
export function uniqueId(raw: string, ids: Map<string, string>): string {
  let id = ids.get(raw);
  if (id === undefined) {
    const base = toId(raw);
    const taken = new Set(ids.values());
    id = base;
    for (let suffix = 2; taken.has(id); suffix++) {
      id = `${base}_${suffix}`;
    }
    ids.set(raw, id);
  }
  return id;
}

export const RESERVED: Set<string> = new Set(STATEMENT_KEYWORDS);

/** a panel id from its title, else the fallback */
export function panelId(title: string | undefined, fallback: string): string {
  const words = (title ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3);
  const id = words.join('-');
  return /^[\p{L}_]/u.test(id) ? id : fallback;
}

/**
 * Props as the lines at the top of a panel body: `key: value` stays, a bare
 * flag becomes `flag: true`. A blank line follows when the body goes on.
 */
export function propLines(props: string[], bodyFollows = true): string[] {
  if (!props.length) {
    return [];
  }
  const lines = props.map((prop) => (prop.includes(':') ? prop : `${prop}: true`));
  return bodyFollows ? [...lines, ''] : lines;
}

/** `kind id "Title" {`, its props as the first body lines, the body indented, `}` */
export function panel(kind: string, id: string, title: string | undefined, props: string[], body: string[]): string[] {
  const head = [kind, id];
  if (title) {
    head.push(quote(title));
  }
  head.push('{');
  const lines = [
    ...propLines(
      props,
      body.some((line) => line.trim()),
    ),
    ...body,
  ];
  return [head.join(' '), ...lines.map((line) => (line ? '  ' + line : line)), '}'];
}

const TITLE = /^title\b(?!\s*(?:[-=.~<>&|[({]|:::))\s*:?\s*(.*)$/;
const TITLE_I = new RegExp(TITLE.source, 'i');

/**
 * `title x`, `title: x` or `title "x"`. Class and state diagrams match only a
 * lowercase `title`, so a `Title : x` member or description stays one.
 */
export function titleOf(text: string, ignoreCase = true): string | undefined {
  // a node called `title` is no title: `title --> b`, `title[Box]`, `title:::cls`, `title & b`
  const match = text.match(ignoreCase ? TITLE_I : TITLE);
  return match ? cleanLabel(match[1]) : undefined;
}

/** `accTitle` and `accDescr` lines, which yuhwa skips */
export const ACC_RE: RegExp = /^(accTitle|accDescr)\b/;

/** statements every diagram type shares; true when handled */
export function common(line: Line, ctx: Ctx): boolean {
  if (ACC_RE.test(line.text)) {
    ctx.warnOnce('acc', line.line, 'accessibility titles (accTitle, accDescr) are skipped');
    return true;
  }
  return false;
}

/** a position in the body lines; a reader that takes a whole block moves `index` past it */
export interface Cursor {
  lines: Line[];
  index: number;
}

/** Runs `read` on every line `common` does not handle, and warns about each line it does not read. */
export function readLines(cursor: Cursor, ctx: Ctx, read: (line: Line) => boolean): void {
  for (; cursor.index < cursor.lines.length; cursor.index++) {
    const line = cursor.lines[cursor.index];
    if (!common(line, ctx) && !read(line)) {
      ctx.warn(line.line, `could not read "${line.text}"`);
    }
  }
}

/** Mermaid direction → yuhwa direction */
export const DIRECTIONS: Record<string, string> = { TD: 'down', TB: 'down', BT: 'up', LR: 'right', RL: 'left' };

/** a `direction LR` statement */
export const DIRECTION_RE: RegExp = /^direction\s+(TD|TB|BT|LR|RL)$/i;

const STYLE_RE = /^style\s+(\S+)\s+(.*)$/;

/** `style id fill:#f00` → its target and yuhwa props; undefined when not a style */
export function styleOf(text: string, warn: (message: string) => void): { target: string; props: string } | undefined {
  const match = text.match(STYLE_RE);
  return match ? { target: match[1], props: cssProps(match[2], warn) } : undefined;
}

export const CLASS_DEF_RE: RegExp = /^classDef\s+([\w,-]+)\s+(.*)$/;
/** `class a, b name`: the ids, then the class */
export const CLASS_ASSIGN_RE: RegExp = new RegExp(String.raw`^class\s+(${words(String.raw`[\w,-]`)})\s+([\w-]+)$`);

/** what a label's brackets hold, quoted, free or empty: one group; `close` is the escaped closing bracket */
export const labelInside = (close: string): string => String.raw`\s*("[^"]*"|${wordsWithout(close)}|)\s*`;

/** `classDef a,b fill:#f00` → one yuhwa class line per name; undefined when not a classDef */
export function classDefLines(text: string, warn: (message: string) => void): string[] | undefined {
  const match = text.match(CLASS_DEF_RE);
  if (!match) {
    return undefined;
  }
  const props = cssProps(match[2], warn);
  return match[1].split(',').map((name) => `.${name.trim()} [${props}]`);
}

/** `[a, "b c", 3]` → ['a', 'b c', '3'] */
export function splitList(list: string): string[] {
  const inner = list.trim().replace(/^\[|\]$/g, '');
  const out: string[] = [];
  let current = '';
  let quote = false;
  for (const char of inner) {
    if (char === '"') {
      quote = !quote;
    } else if (char === ',' && !quote) {
      out.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  if (current.trim()) {
    out.push(current.trim());
  }
  return out;
}

/** an edge label: bare when it is plain words, else quoted */
export const edgeLabel = (label: string): string =>
  /^[\p{L}\p{N}][\p{L}\p{N} ,!?'()+-]*$/u.test(label) ? label : quote(label);

const CSS_MAP: Record<string, string> = table({
  fill: 'fill',
  stroke: 'stroke',
  // yuhwa's `color` is the palette color; Mermaid's `color` is the text
  color: 'text-color',
  'stroke-width': 'stroke-width',
  'stroke-dasharray': 'style',
  'font-weight': 'font-weight',
  'font-size': 'font-size',
  rx: 'radius',
  opacity: 'opacity',
});

/** Mermaid `fill:#f96,stroke:#333` → yuhwa props */
export function cssProps(css: string, warn: (message: string) => void): string {
  const parts: string[] = [];
  for (const decl of css.replace(/;$/, '').split(',')) {
    const [rawKey, ...rest] = decl.split(':');
    const key = rawKey?.trim();
    let value = rest.join(':').trim();
    if (!key) {
      continue;
    }
    const prop = CSS_MAP[key];
    if (!prop) {
      warn(`style "${key}" is not supported and was skipped`);
      continue;
    }
    if (prop === 'style') {
      value = 'dashed';
    } else {
      value = value.replace(/px$/, '');
    }
    if (prop === 'font-weight' && value === 'bold') {
      parts.push('bold');
      continue;
    }
    parts.push(`${prop}: ${value}`);
  }
  return parts.join(', ');
}

/** tones that cycle through sections and series */
export const PALETTE: string[] = [
  'blue',
  'purple',
  'teal',
  'amber',
  'pink',
  'lime',
  'orange',
  'cyan',
  'indigo',
  'red',
  'green',
];
