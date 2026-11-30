/**
 * Inline markup shared by card bodies, titles, footers and plugins.
 *
 *   **bold**  *muted*  ~~struck~~  `accent`  [[chip]]  [[green: chip]]  {green: coloured}
 */
import type { Measure } from './measure.ts';
import { isTone, resolveColor, type Theme } from './theme.ts';

export type SegKind = 'text' | 'bold' | 'muted' | 'strike' | 'accent' | 'chip' | 'color';
export interface Seg {
  kind: SegKind;
  text: string;
  color?: string;
  /** measured width, set by segsW */
  w?: number;
}

/** text, muted text and the line colour of the element the markup sits in */
export interface InkColors {
  text: string;
  sub: string;
  stroke: string;
}

const COLOR_RE = /^(#[0-9a-fA-F]{3,8}|[a-z]+(?:-\d{2,3})?)$/;
const INLINE_RE =
  /\*\*(.+?)\*\*|~~(.+?)~~|`([^`]+)`|\[\[(.+?)\]\]|\{(#[0-9a-fA-F]{3,8}|[a-z]+(?:-\d{2,3})?):[ ]?(.+?)\}|\*(.+?)\*/g;

/** true for `#hex` or a tone name (`green`, `green-600`) */
export const isColorName = (c: string): boolean =>
  COLOR_RE.test(c) && (c.startsWith('#') || isTone(c.replace(/-\d+$/, '')));

/** Split one line of text into styled segments. */
export function parseInline(s: string): Seg[] {
  const out: Seg[] = [];
  let last = 0;
  const push = (seg: Seg) => {
    const prev = out[out.length - 1];
    if (seg.kind === 'text' && prev?.kind === 'text') prev.text += seg.text;
    else if (seg.text) out.push(seg);
  };
  for (const m of s.matchAll(INLINE_RE)) {
    push({ kind: 'text', text: s.slice(last, m.index) });
    last = m.index! + m[0].length;
    if (m[1] !== undefined) push({ kind: 'bold', text: m[1] });
    else if (m[2] !== undefined) push({ kind: 'strike', text: m[2] });
    else if (m[3] !== undefined) push({ kind: 'accent', text: m[3] });
    else if (m[4] !== undefined) {
      const c = m[4].match(/^([#\w-]+):\s*(.+)$/);
      if (c && isColorName(c[1])) push({ kind: 'chip', text: c[2], color: c[1] });
      else push({ kind: 'chip', text: m[4] });
    } else if (m[5] !== undefined) {
      if (isColorName(m[5])) push({ kind: 'color', text: m[6], color: m[5] });
      else push({ kind: 'text', text: m[0] });
    } else push({ kind: 'muted', text: m[7] });
  }
  push({ kind: 'text', text: s.slice(last) });
  return out;
}

/** the text without markup */
export const plain = (segs: Seg[]): string => segs.map((x) => x.text).join('');

/** Remove the common leading whitespace of the non-empty lines. */
export function dedent(lines: string[]): string[] {
  // a loop, not Math.min(...): a spread of 100k+ lines overflows the stack
  let ind = Infinity;
  for (const l of lines) if (l.trim()) ind = Math.min(ind, l.match(/^[ \t]*/)![0].length);
  const cut = Number.isFinite(ind) ? ind : 0;
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return lines.map((l) => l.slice(cut).replace(/\t/g, '  '));
}

// ---- svg helpers -------------------------------------------------------------

export const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const f = (n: number): string => (Math.round(n * 100) / 100).toString();

/** a single-line `<text>` centred vertically on `y` */
export const textEl = (x: number, y: number, fs: number, fill: string, body: string, extra = ''): string =>
  `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" font-size="${f(fs)}" fill="${fill}"${extra}>${body}</text>`;

/** resolve a tone or CSS colour for marks drawn on top of an element */
export const inkColor = (c: string | undefined, theme: Theme, fallback: string): string =>
  (c && resolveColor(c, theme, theme.dark ? 400 : 600)) || fallback;

// ---- measuring & drawing -------------------------------------------------------

export const CHIP_PAD = 0.55; // × font size, each side

const segWeight = (s: Seg, base: number) => (s.kind === 'bold' ? 700 : base);

/** Measure segments (stores each width on the segment) and return the total. */
export function segsW(segs: Seg[], fs: number, mono: boolean, m: Measure, weight = 400): number {
  let total = 0;
  for (const s of segs) {
    const w = m(s.text, fs, segWeight(s, weight), mono);
    s.w = s.kind === 'chip' ? w + fs * CHIP_PAD * 2 : w;
    total += s.w;
  }
  return total;
}

/** total of the widths stored by segsW */
export const sumW = (segs: Seg[]): number => segs.reduce((a, s) => a + (s.w ?? 0), 0);

function segColor(s: Seg, col: InkColors, theme: Theme, muted: boolean): string {
  if (s.color) return inkColor(s.color, theme, col.text);
  switch (s.kind) {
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
  fs: number,
  col: InkColors,
  theme: Theme,
  muted = false,
  weight = 400,
): string {
  const out: string[] = [];
  for (const s of segs) {
    const w = s.w ?? 0;
    const c = segColor(s, col, theme, muted);
    if (s.kind === 'chip') {
      const ch = fs * 1.6;
      const fill = s.color && c.startsWith('#') && c.length === 7 ? `${c}1f` : 'none';
      out.push(
        `<rect x="${f(x)}" y="${f(cy - ch / 2)}" width="${f(w)}" height="${f(ch)}" rx="4" fill="${fill}" stroke="${s.color ? c : col.stroke}" stroke-width="1"/>`,
      );
      out.push(textEl(x + fs * CHIP_PAD, cy, fs, s.color ? c : col.text, esc(s.text), ' xml:space="preserve"'));
    } else {
      const wt = segWeight(s, weight);
      out.push(textEl(x, cy, fs, c, esc(s.text), ` xml:space="preserve"${wt !== 400 ? ` font-weight="${wt}"` : ''}`));
      if (s.kind === 'strike') {
        const lead = s.text.length - s.text.trimStart().length;
        const x0 = x + (w * lead) / Math.max(1, s.text.length);
        out.push(`<path d="M${f(x0)},${f(cy)}H${f(x + w)}" stroke="${col.sub}" stroke-width="1"/>`);
      }
    }
    x += w;
  }
  return out.join('');
}

/**
 * Segments as `<tspan>`s inside one `<text>`, so the browser flows them and no
 * measuring is needed. Chips become coloured text here.
 */
export function tspans(segs: Seg[], col: InkColors, theme: Theme, muted = false): string {
  return segs
    .map((s) => {
      const c = segColor(s, col, theme, muted);
      const a = [`fill="${c}"`];
      if (s.kind === 'bold') a.push('font-weight="750"');
      if (s.kind === 'strike') a.push('text-decoration="line-through"');
      if (s.kind === 'chip') a.push('font-weight="600"');
      return `<tspan ${a.join(' ')}>${esc(s.text)}</tspan>`;
    })
    .join('');
}
