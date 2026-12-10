/** Helpers shared by the Mermaid converters. */
import { table } from '../../core/guard.ts';
import { quote } from '../../core/lex.ts';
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
export const q = (s: string): string => JSON.stringify(s);

/**
 * `s` bare, or in double quotes when `special` matches it. `"` and `\` inside
 * the quotes are escaped; the lexer's and the panels' unquote undo that.
 */
export const quoteIf = (s: string, special: RegExp): string => (special.test(s) ? quote(s) : s);

/** a prop value, quoted unless it is one plain word */
export const pv = (s: string): string => (/^[\p{L}\p{N}_.#/-]+$/u.test(s) ? s : q(s));

/** Mermaid label text: quotes, `<br>`, entities and inline HTML removed */
export function cleanLabel(s: string, keepMarkdown = false): string {
  let t = s.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    t = t.slice(1, -1);
  }
  t = t
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(b|i|em|strong|span|code)[^>]*>/gi, '')
    .replace(/&quot;|#quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/#59;/g, ';')
    .replace(/\bfa[bsr]?:fa-[\w-]+\s*/g, '')
    .replace(/^`(.*)`$/s, '$1');
  if (!keepMarkdown) {
    t = t.replace(/\*\*(.+?)\*\*/g, '$1');
  }
  return t.trim();
}

/** label text on one line, for panel bodies */
export const oneLine = (s: string, keepMarkdown = false): string =>
  cleanLabel(s, keepMarkdown).replace(/\s*\n\s*/g, ' ');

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
    head.push(q(title));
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
  const m = text.match(ignoreCase ? TITLE_I : TITLE);
  return m ? cleanLabel(m[1]) : undefined;
}

/** statements every diagram type shares; true when handled */
/** `accTitle` and `accDescr` lines, which yuhwa skips */
export const ACC_RE: RegExp = /^(accTitle|accDescr)\b/;

export function common(l: Line, ctx: Ctx): boolean {
  if (ACC_RE.test(l.text)) {
    ctx.warnOnce('acc', l.line, 'accessibility titles (accTitle, accDescr) are skipped');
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
export function readLines(cursor: Cursor, ctx: Ctx, read: (l: Line) => boolean): void {
  for (; cursor.index < cursor.lines.length; cursor.index++) {
    const l = cursor.lines[cursor.index];
    if (!common(l, ctx) && !read(l)) {
      ctx.warn(l.line, `could not read "${l.text}"`);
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
export function splitList(s: string): string[] {
  const inner = s.trim().replace(/^\[|\]$/g, '');
  const out: string[] = [];
  let cur = '';
  let quote = false;
  for (const c of inner) {
    if (c === '"') {
      quote = !quote;
    } else if (c === ',' && !quote) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += c;
    }
  }
  if (cur.trim()) {
    out.push(cur.trim());
  }
  return out;
}

/** an edge label: bare when it is plain words, else quoted */
export const edgeLabel = (s: string): string => (/^[\p{L}\p{N}][\p{L}\p{N} ,!?'()+-]*$/u.test(s) ? s : q(s));

const CSS_MAP: Record<string, string> = table({
  fill: 'fill',
  stroke: 'stroke',
  // yuhwa's `color` is the palette colour; Mermaid's `color` is the text
  color: 'text-color',
  'stroke-width': 'stroke-width',
  'stroke-dasharray': 'style',
  'font-weight': 'font-weight',
  'font-size': 'font-size',
  rx: 'radius',
  opacity: 'opacity',
});

/** Mermaid `fill:#f96,stroke:#333` → yuhwa props */
export function cssProps(css: string, warn: (m: string) => void): string {
  const parts: string[] = [];
  for (const decl of css.replace(/;$/, '').split(',')) {
    const [k0, ...rest] = decl.split(':');
    const k = k0?.trim();
    let v = rest.join(':').trim();
    if (!k) {
      continue;
    }
    const prop = CSS_MAP[k];
    if (!prop) {
      warn(`style "${k}" is not supported and was skipped`);
      continue;
    }
    if (prop === 'style') {
      v = 'dashed';
    } else {
      v = v.replace(/px$/, '');
    }
    if (prop === 'font-weight' && v === 'bold') {
      parts.push('bold');
      continue;
    }
    parts.push(`${prop}: ${v}`);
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
