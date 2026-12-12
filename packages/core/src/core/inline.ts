/**
 * Inline markup shared by card bodies, titles, footers and plugins.
 *
 *   **bold**  *italic*  ~~struck~~  `accent`  {chip | x}  {chip, green | x}  {muted | x}
 *   {text-color: red, font-size: 18, font-weight: 700, italic | styled}   {red, bold | short form}
 */
import type { Measure } from './measure.ts';
import { isColor, isNamedColor, isTone, resolveColor, textFamily, TONES, type Theme } from './theme.ts';
import { table } from './guard.ts';

export type SegKind = 'text' | 'bold' | 'muted' | 'strike' | 'accent' | 'chip' | 'color';
export interface Seg {
  kind: SegKind;
  text: string;
  color?: string;
  /** set by a `{font-size: 18, font-weight: 700, font: serif, italic | …}` span */
  size?: number;
  weight?: number;
  italic?: boolean;
  /** the span's font stack, and whether it is monospace */
  font?: string;
  mono?: boolean;
  /** measured width, set by segsW */
  w?: number;
}

/** text, muted text and the line color of the element the markup sits in */
export interface InkColors {
  text: string;
  sub: string;
  stroke: string;
}

/** the theme's node ink, with an optional text and line color */
export const nodeInk = (
  theme: Theme,
  text: string = theme.node.text,
  stroke: string = theme.node.stroke,
): InkColors => ({
  text,
  sub: theme.node.sub,
  stroke,
});

/** the same ink drawn in its muted color: subtitles, meta and caps lines */
export const subInk = (col: InkColors): InkColors => ({ ...col, text: col.sub });

// the theme's own colors while a diagram is laid out or drawn: `{brand | x}`
let spanColors: ReadonlySet<string> = new Set();

/** runs `fn` with `colors` known to spans; layout and render wrap a diagram in it */
export function withSpanColors<T>(colors: ReadonlySet<string>, fn: () => T): T {
  const outer = spanColors;
  spanColors = colors;
  try {
    return fn();
  } finally {
    spanColors = outer;
  }
}

const COLOR_RE = /^(#[0-9a-fA-F]{3,8}|[a-z]+(?:-\d{2,3})?)$/;
// spans are at most 1000 characters: an unclosed `{x|` then scans
// that far, not to the end of the text, so a long label stays linear
const INLINE_RE =
  /\*\*(.{1,1000}?)\*\*|~~(.{1,1000}?)~~|`([^`]+)`|\{([^{}|\n]{1,1000}?)[ ]?\|[ ]?(.{1,1000}?)\}|\*(.{1,1000}?)\*/g;

/** a key of a `{key: value | text}` span; a flag needs no value */
export interface SpanKey {
  aliases: string[];
  info: string;
  values: string[];
  flag?: boolean;
}

/** the span keys, the same names as the props: `parseSpanStyle` and the LSP completion and hover read this */
export const SPAN_KEYS: Record<string, SpanKey> = table({
  'text-color': { aliases: ['color'], info: 'text color: a color name or any CSS color', values: TONES },
  'font-size': { aliases: [], info: 'font size, px', values: [] },
  'font-weight': {
    aliases: [],
    info: 'font weight: 400, 600, 700 ...',
    values: ['300', '400', '500', '600', '700', '800', '900'],
  },
  font: { aliases: [], info: 'font: sans, serif, mono or a font name', values: ['sans', 'serif', 'mono'] },
  bold: { aliases: [], info: 'bold text, weight 700', values: ['true', 'false'], flag: true },
  italic: { aliases: [], info: 'italic text', values: ['true', 'false'], flag: true },
  muted: { aliases: [], info: 'the muted text color', values: ['true', 'false'], flag: true },
  chip: { aliases: [], info: 'a small outlined chip; a color tints it', values: ['true', 'false'], flag: true },
});

/** the span key a name or alias stands for */
export const spanKey = (name: string): string | undefined =>
  name in SPAN_KEYS ? name : Object.keys(SPAN_KEYS).find((key) => SPAN_KEYS[key].aliases.includes(name));

type SpanStyle = Pick<Seg, 'color' | 'size' | 'weight' | 'italic' | 'font' | 'mono'> & {
  muted?: boolean;
  chip?: boolean;
};

/**
 * `text-color: red, font-size: 18, font-weight: 700, italic` → a style; a bare color sets the
 * color and a bare flag (`bold`, `italic`) means `true`. Undefined when any key is unknown,
 * so `{nope | x}` stays text. A color is a built-in one or one of `own`, the theme's own colors.
 */
export function parseSpanStyle(spec: string, own: ReadonlySet<string> = spanColors): SpanStyle | undefined {
  const style: SpanStyle = {};
  for (const part of spec.split(',')) {
    const [rawKey, ...rest] = part.split(':');
    const name = rawKey.trim();
    if (!rest.length && (isColorName(name) || isNamedColor(name, own))) {
      style.color = name;
      continue;
    }
    const key = spanKey(name);
    if (!key) {
      return;
    }
    const flag = SPAN_KEYS[key].flag;
    const value = rest.length ? rest.join(':').trim() : flag ? 'true' : '';
    if (flag) {
      if (value !== 'true' && value !== 'false') {
        return;
      }
      if (value === 'true') {
        if (key === 'bold') {
          style.weight = 700;
        } else {
          style[key as 'italic' | 'muted' | 'chip'] = true;
        }
      }
    } else if (key === 'text-color') {
      if (!isColor(value) && !isNamedColor(value, own)) {
        return;
      }
      style.color = value;
    } else if (key === 'font') {
      const family = textFamily(value);
      if (!family) {
        return;
      }
      style.font = family.font;
      style.mono = family.mono;
    } else {
      // parseFloat like the props: `18px` reads as 18. Capped: `Infinity` or
      // 1e300 would put Infinity and NaN into the SVG coordinates
      const amount = parseFloat(value);
      if (!(amount > 0 && amount <= 1000)) {
        return;
      }
      if (key === 'font-size') {
        style.size = amount;
      } else {
        style.weight = amount;
      }
    }
  }
  return style;
}

/** true for `#hex` or a tone name (`green`, `green-600`) */
export const isColorName = (color: string): boolean =>
  COLOR_RE.test(color) && (color.startsWith('#') || isTone(color.replace(/-\d+$/, '')));

/** Split one line of text into styled segments. */
export function parseInline(text: string): Seg[] {
  const out: Seg[] = [];
  let last = 0;
  const push = (seg: Seg) => {
    const prev = out[out.length - 1];
    if (seg.kind === 'text' && prev?.kind === 'text') {
      prev.text += seg.text;
    } else if (seg.text) {
      out.push(seg);
    }
  };
  for (const match of text.matchAll(INLINE_RE)) {
    push({ kind: 'text', text: text.slice(last, match.index) });
    last = match.index! + match[0].length;
    if (match[1] !== undefined) {
      push({ kind: 'bold', text: match[1] });
    } else if (match[2] !== undefined) {
      push({ kind: 'strike', text: match[2] });
    } else if (match[3] !== undefined) {
      push({ kind: 'accent', text: match[3] });
    } else if (match[4] !== undefined) {
      const spanStyle = parseSpanStyle(match[4]);
      if (spanStyle) {
        const { chip, muted, ...style } = spanStyle;
        push({ kind: chip ? 'chip' : muted ? 'muted' : 'color', text: match[5], ...style });
      } else {
        push({ kind: 'text', text: match[0] });
      }
    } else {
      push({ kind: 'color', text: match[6], italic: true });
    }
  }
  push({ kind: 'text', text: text.slice(last) });
  return out;
}

/**
 * Split `text` at each character `isSeparator` accepts, but only outside
 * `{…}` spans and `code`, at most `limit` times. The pieces are not trimmed.
 */
function splitOutsideSpans(text: string, isSeparator: (char: string) => boolean, limit = Infinity): string[] {
  const pieces: string[] = [];
  let depth = 0;
  let inCode = false;
  let start = 0;
  for (let index = 0; index < text.length && pieces.length < limit; index++) {
    const char = text[index];
    if (char === '`') {
      inCode = !inCode;
    } else if (inCode) {
      continue;
    } else if (char === '{') {
      depth++;
    } else if (char === '}') {
      depth = Math.max(0, depth - 1);
    } else if (!depth && isSeparator(char)) {
      pieces.push(text.slice(start, index));
      start = index + 1;
    }
  }
  pieces.push(text.slice(start));
  return pieces;
}

/**
 * Split `a | b | c` into its trimmed items, keeping each span whole:
 * the bar of `{#10b981 | 2 min ago}` or of `` `a|b` `` splits nothing.
 */
export function splitBars(text: string): string[] {
  return splitOutsideSpans(text, (char) => char === '|').map((item) => item.trim());
}

/**
 * Split off the first word, keeping a span whole: `{green | 99.9 %} uptime`
 * gives `{green | 99.9 %}` and `uptime`.
 */
export function splitHead(text: string): [head: string, rest: string] {
  const [head, rest = ''] = splitOutsideSpans(text.trim(), (char) => /\s/.test(char), 1);
  return [head, rest.trim()];
}

/**
 * Split a paragraph at spaces for wrapping, keeping each markup span whole so a
 * `{red | two words}` never breaks across lines.
 */
export function splitWords(para: string): string[] {
  const keep: [number, number][] = [];
  for (const match of para.matchAll(INLINE_RE)) {
    keep.push([match.index!, match.index! + match[0].length]);
  }
  const words: string[] = [];
  let word = '';
  let spanIndex = 0;
  for (let index = 0; index < para.length; index++) {
    while (spanIndex < keep.length && keep[spanIndex][1] <= index) {
      spanIndex++;
    }
    const inside = spanIndex < keep.length && keep[spanIndex][0] <= index;
    if (para[index] === ' ' && !inside) {
      if (word) {
        words.push(word);
      }
      word = '';
    } else {
      word += para[index];
    }
  }
  if (word) {
    words.push(word);
  }
  return words;
}

/** a line with no markup characters needs no parsing (the common plain label) */
const MARKUP_RE = /[*~`{]/;

/** segments of a label line; `caps` upper-cases the text, not the markup */
function richSegs(line: string, caps = false): Seg[] {
  const segs: Seg[] = MARKUP_RE.test(line) ? parseInline(line) : line ? [{ kind: 'text', text: line }] : [];
  if (caps) {
    for (const seg of segs) {
      seg.text = seg.text.toUpperCase();
    }
  }
  return segs;
}

/** width of one label line with markup, plus `spacing` per character */
export function richW(
  line: string,
  fontSize: number,
  weight: number,
  mono: boolean,
  measure: Measure,
  caps = false,
  spacing = 0,
): number {
  const segs = richSegs(line, caps);
  return segsW(segs, fontSize, mono, measure, weight) + (spacing ? spacing * [...plain(segs)].length : 0);
}

/** largest font size over label lines: a `{size: …}` span can make a line taller */
export const linesSize = (lines: string[], fontSize: number): number =>
  lines.reduce(
    (size, line) =>
      MARKUP_RE.test(line)
        ? parseInline(line).reduce((lineSize, seg) => Math.max(lineSize, seg.size ?? 0), size)
        : size,
    fontSize,
  );

/** a line's height factor over its font size */
export const LINE_HEIGHT = 1.3;

/** the line height of a block of label lines: its largest font size times `factor` */
export const lineHeight = (lines: string[], fontSize: number, factor: number = LINE_HEIGHT): number =>
  linesSize(lines, fontSize) * factor;

/** one `<tspan>` per line at `x`, line `index` at `y(index)` */
export const textLines = (
  lines: string[],
  x: number,
  y: (index: number) => number,
  body: (line: string) => string,
): string => lines.map((line, index) => `<tspan x="${f(x)}" y="${f(y(index))}">${body(line)}</tspan>`).join('');

/**
 * How far below a line's middle its alphabetic baseline sits, per em. Close to
 * where `dominant-baseline="central"` puts it (Inter's is 0.363em).
 */
export const CENTRAL_SHIFT = 0.35;

const TEXT_EL = /<text\b([^>]*)>([\s\S]*?)<\/text>/g;
const Y_ATTR = /(\s)y="(-?[\d.]+)"/;

/**
 * Renderers write `<text>` centred on its `y` with `dominant-baseline="central"`.
 * Figma, Inkscape and Safari's tspans ignore that and draw on the alphabetic
 * baseline, a third of a line too high. This bakes the shift into the `y` of
 * the text and its line tspans so every viewer places it the same.
 */
export function bakeBaselines(svg: string): string {
  return svg.replace(TEXT_EL, (whole, attrs: string, body: string) => {
    if (!attrs.includes('dominant-baseline="central"')) {
      return whole;
    }
    const fontSize = Number(/\sfont-size="([\d.]+)"/.exec(attrs)?.[1]);
    if (!fontSize) {
      return whole;
    }
    const shift = (tag: string) =>
      tag.replace(Y_ATTR, (_, space: string, y: string) => `${space}y="${f(Number(y) + fontSize * CENTRAL_SHIFT)}"`);
    const shiftedAttrs = shift(attrs.replace(' dominant-baseline="central"', ''));
    const shiftedBody = body.replace(/<tspan\b[^>]*>/g, shift);
    return `<text${shiftedAttrs}>${shiftedBody}</text>`;
  });
}

/**
 * The inside of a `<text>`/`<tspan>` for a label line: escaped text when it
 * has no markup (so plain labels render as before), styled tspans otherwise.
 */
export function richText(line: string, col: InkColors, theme: Theme, caps = false): string {
  const segs = richSegs(line, caps);
  if (segs.every((seg) => seg.kind === 'text')) {
    return esc(plain(segs));
  }
  return tspans(segs, col, theme);
}

/** the text without markup */
export const plain = (segs: Seg[]): string => segs.map((seg) => seg.text).join('');

/** Remove the common leading whitespace of the non-empty lines. */
export function dedent(lines: string[]): string[] {
  // a loop, not Math.min(...): a spread of 100k+ lines overflows the stack
  let indent = Infinity;
  for (const line of lines) {
    if (line.trim()) {
      indent = Math.min(indent, line.match(/^[ \t]*/)![0].length);
    }
  }
  const cut = Number.isFinite(indent) ? indent : 0;
  while (lines.length && !lines[0].trim()) {
    lines.shift();
  }
  while (lines.length && !lines[lines.length - 1].trim()) {
    lines.pop();
  }
  return lines.map((line) => line.slice(cut).replace(/\t/g, '  '));
}

// ---- svg helpers -------------------------------------------------------------

const NEEDS_ESCAPE = /[&<>"]/;
const ESCAPE_RE = /[&<>"]/g;
const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

/** text as an XML attribute or text value; one pass, and untouched when nothing needs escaping */
export const esc = (text: string): string =>
  NEEDS_ESCAPE.test(text) ? text.replace(ESCAPE_RE, (char) => ESCAPES[char]) : text;

/** the reverse of `esc`, plus numeric entities */
export const unesc = (text: string): string =>
  !text.includes('&')
    ? text
    : text
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
        .replace(/&#x([\da-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
        .replace(/&amp;/g, '&');
/** ` font-style` and ` font-family` for a text's own italic and `font`; nothing when it follows the theme */
export const fontAttrs = (italic: boolean | undefined, family: string | undefined): string =>
  (italic ? ' font-style="italic"' : '') + (family ? ` font-family="${esc(family)}"` : '');
export const f = (value: number): string => (Math.round(value * 100) / 100).toString();

/** a single-line `<text>` centred vertically on `y` */
export const textEl = (x: number, y: number, fontSize: number, fill: string, body: string, extra = ''): string =>
  `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" font-size="${f(fontSize)}" fill="${fill}"${extra}>${body}</text>`;

/** resolve a tone or CSS color for marks drawn on top of an element */
export const inkColor = (color: string | undefined, theme: Theme, fallback: string): string =>
  (color && resolveColor(color, theme, theme.dark ? 400 : 600)) || fallback;

// ---- measuring & drawing -------------------------------------------------------

export const CHIP_PAD = 0.55; // × font size, each side

const segWeight = (seg: Seg, base: number) => seg.weight ?? (seg.kind === 'bold' ? 700 : base);

/** Measure segments (stores each width on the segment) and return the total. */
export function segsW(segs: Seg[], fontSize: number, mono: boolean, measure: Measure, weight = 400): number {
  let total = 0;
  for (const seg of segs) {
    const size = seg.size ?? fontSize;
    const width = measure(seg.text, size, segWeight(seg, weight), seg.mono ?? mono);
    seg.w = seg.kind === 'chip' ? width + size * CHIP_PAD * 2 : width;
    total += seg.w;
  }
  return total;
}

/** total of the widths stored by segsW */
export const sumW = (segs: Seg[]): number => segs.reduce((sum, seg) => sum + (seg.w ?? 0), 0);

function segColor(seg: Seg, col: InkColors, theme: Theme, muted: boolean): string {
  if (seg.color) {
    return inkColor(seg.color, theme, col.text);
  }
  switch (seg.kind) {
    case 'muted':
    case 'strike':
      return col.sub;
    case 'accent':
      return theme.accent;
    default:
      return muted ? col.sub : col.text;
  }
}

/** Draw measured segments left to right from x, centred on cy. */
export function renderSegs(
  segs: Seg[],
  x: number,
  cy: number,
  fontSize: number,
  col: InkColors,
  theme: Theme,
  muted = false,
  weight = 400,
): string {
  const out: string[] = [];
  for (const seg of segs) {
    const width = seg.w ?? 0;
    const color = segColor(seg, col, theme, muted);
    if (seg.kind === 'chip') {
      const chipHeight = fontSize * 1.6;
      const fill = seg.color && color.startsWith('#') && color.length === 7 ? `${color}1f` : 'none';
      out.push(
        `<rect x="${f(x)}" y="${f(cy - chipHeight / 2)}" width="${f(width)}" height="${f(chipHeight)}" rx="4" fill="${fill}" stroke="${seg.color ? color : col.stroke}" stroke-width="1"/>`,
      );
      out.push(
        textEl(
          x + fontSize * CHIP_PAD,
          cy,
          fontSize,
          seg.color ? color : col.text,
          esc(seg.text),
          ' xml:space="preserve"',
        ),
      );
    } else {
      const segmentWeight = segWeight(seg, weight);
      const fontAttributes = fontAttrs(seg.italic, seg.font);
      out.push(
        textEl(
          x,
          cy,
          seg.size ?? fontSize,
          color,
          esc(seg.text),
          ` xml:space="preserve"${segmentWeight !== 400 ? ` font-weight="${segmentWeight}"` : ''}${fontAttributes}`,
        ),
      );
      if (seg.kind === 'strike') {
        const lead = seg.text.length - seg.text.trimStart().length;
        const strikeX = x + (width * lead) / Math.max(1, seg.text.length);
        out.push(`<path d="M${f(strikeX)},${f(cy)}H${f(x + width)}" stroke="${col.sub}" stroke-width="1"/>`);
      }
    }
    x += width;
  }
  return out.join('');
}

/**
 * Segments as `<tspan>`s inside one `<text>`, so the browser flows them and no
 * measuring is needed. Chips become colored text here.
 */
export function tspans(segs: Seg[], col: InkColors, theme: Theme, muted = false): string {
  return segs
    .map((seg) => {
      const color = segColor(seg, col, theme, muted);
      const attrs = [`fill="${color}"`];
      if (seg.size) {
        attrs.push(`font-size="${f(seg.size)}"`);
      }
      if (seg.weight) {
        attrs.push(`font-weight="${seg.weight}"`);
      } else if (seg.kind === 'bold') {
        attrs.push('font-weight="750"');
      }
      if (seg.italic) {
        attrs.push('font-style="italic"');
      }
      if (seg.font) {
        attrs.push(`font-family="${esc(seg.font)}"`);
      }
      if (seg.kind === 'strike') {
        attrs.push('text-decoration="line-through"');
      }
      // a chip's own weight (`{chip, bold | x}`) is set above: a second font-weight breaks the SVG
      if (seg.kind === 'chip' && !seg.weight) {
        attrs.push('font-weight="600"');
      }
      return `<tspan ${attrs.join(' ')}>${esc(seg.text)}</tspan>`;
    })
    .join('');
}
