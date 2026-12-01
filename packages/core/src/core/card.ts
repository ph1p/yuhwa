/**
 * Cards: nodes with a header row (icon, label, right-aligned `meta`) and an
 * optional body of rich text lines written between `{` and `}`.
 *
 * The core body rows, one line per row:
 *
 *   left text || right-aligned text
 *   ---                       a divider
 *   (empty line)              a small gap
 *
 * Plugins add more row kinds (bars, spark, progress, stat, tables; see
 * `src/plugins`). Inline markup is described in `inline.ts`.
 */
import type { Measure } from './measure.ts';
import { MONO, type Theme } from './theme.ts';
import {
  esc,
  f,
  type InkColors,
  parseInline,
  renderSegs,
  richText,
  richW,
  type Seg,
  segsW,
  subInk,
  sumW,
  textEl,
} from './inline.ts';
import { registry, type RowCtx, type RowPaint } from './plugin.ts';

export { parseInline, dedent } from './inline.ts';
export type { Seg, SegKind } from './inline.ts';

/** a parsed body row; plugin rows carry their own fields */
export type Row =
  | { kind: 'text'; left: Seg[]; right: Seg[] | null }
  | { kind: 'rule' }
  | { kind: 'gap' }
  | { kind: string; [k: string]: any };

/** Turn body lines into rows. */
export function parseBody(lines: string[]): Row[] {
  const rows: Row[] = [];
  const claimed = new Map<Row, (typeof registry.rows)[number]>();
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    const t = line.trim();
    if (!t) {
      rows.push({ kind: 'gap' });
      continue;
    }
    if (/^-{3,}$/.test(t)) {
      rows.push({ kind: 'rule' });
      continue;
    }
    const prev = rows[rows.length - 1];
    let done = false;
    for (const rk of registry.rows) {
      const r = rk.parse(t, prev);
      if (r === null || r === undefined) {
        continue;
      }
      if (r !== true) {
        rows.push(r);
        claimed.set(r, rk);
      }
      done = true;
      break;
    }
    if (done) {
      continue;
    }
    const split = line.indexOf(' || ');
    if (split >= 0) {
      rows.push({
        kind: 'text',
        left: parseInline(line.slice(0, split)),
        right: parseInline(line.slice(split + 4).trim()),
      });
    } else {
      rows.push({ kind: 'text', left: parseInline(line), right: null });
    }
  }
  for (const [r, rk] of claimed) {
    rk.finish?.(r);
  }
  return rows;
}

const rowKind = (r: Row) => registry.rows.find((k) => k.kind === r.kind);

// ---- measuring --------------------------------------------------------------

export interface BodyMetrics {
  rows: Row[];
  fs: number;
  lh: number;
  mono: boolean;
  /** base font weight of text rows */
  weight?: number;
  /** y offset and height per row */
  ys: number[];
  hs: number[];
  w: number;
  h: number;
}

export function measureBody(
  rows: Row[],
  fs: number,
  mono: boolean,
  m: Measure,
  theme: Theme,
  opts: { weight?: number; lineHeight?: number } = {},
): BodyMetrics {
  const { weight } = opts;
  const lh = fs * (opts.lineHeight ?? 1.75);
  const ctx: RowCtx = { fs, lh, mono, measure: m, theme };
  const ys: number[] = [];
  const hs: number[] = [];
  let w = 0;
  let y = 0;
  for (const r of rows) {
    let h = lh;
    if (r.kind === 'text') {
      const t = r as Extract<Row, { kind: 'text'; left: Seg[] }>;
      w = Math.max(
        w,
        segsW(t.left, fs, mono, m, weight) + (t.right ? fs * 2 + segsW(t.right, fs, mono, m, weight) : 0),
      );
    } else if (r.kind === 'rule') {
      h = fs * 1.1;
    } else if (r.kind === 'gap') {
      h = fs * 0.6;
    } else {
      const size = rowKind(r)?.measure(r, ctx) ?? { w: 0, h: 0 };
      w = Math.max(w, size.w);
      h = size.h;
    }
    ys.push(y);
    hs.push(h);
    y += h;
  }
  return { rows, fs, lh, mono, weight, ys, hs, w, h: y };
}

export interface CardBlock {
  pad: number;
  frameless: boolean;
  labelWeight: number;
  /** measured width of `meta` */
  metaW: number;
  label: string[];
  sub: string[];
  icon?: string;
  meta?: string;
  caps: boolean;
  italic: boolean;
  labelSize: number;
  labelLh: number;
  subSize: number;
  subLh: number;
  iconSize: number;
  letterSpacing: number;
  headH: number;
  /** space between header and body; a divider sits in its middle when `divider` */
  sep: number;
  divider: boolean;
  body?: BodyMetrics;
  /** chrome from a frame plugin, drawn by the node renderer */
  frame?: { name: string; arg: string };
  /** space the frame takes above / below the content */
  frameTop: number;
  frameBottom: number;
  w: number;
  h: number;
}

export interface CardInput {
  label: string;
  sub?: string;
  icon?: string;
  meta?: string;
  caps: boolean;
  italic?: boolean;
  body?: string[];
  mono: boolean;
  frameless: boolean;
  fontSize: number;
  weight: number;
  /** `frame` prop value: a registered frame name plus free text */
  frame?: string;
  /** body font size, px */
  bodySize: number;
  bodyWeight: number;
  /** body row height as a multiple of `bodySize` */
  lineHeight: number;
}

export function cardBlock(c: CardInput, theme: Theme, m: Measure): CardBlock {
  const labelSize = c.caps ? Math.round(c.fontSize * 0.8 * 10) / 10 : c.fontSize;
  const letterSpacing = c.caps ? labelSize * 0.12 : 0;
  // lines keep their markup and case; renderCard applies both
  const label = c.label ? c.label.split('\n') : [];
  const sub = c.sub ? c.sub.split('\n') : [];
  const subSize = Math.round(c.fontSize * 0.82 * 10) / 10;
  const labelLh = labelSize * 1.35;
  const subLh = subSize * 1.4;
  const iconSize = Math.round(labelSize * 1.15);
  const weight = c.caps ? 650 : c.weight;
  const spaced = (t: string, fs: number, wt: number) => richW(t, fs, wt, theme.mono, m, c.caps, letterSpacing);

  let headW = 0;
  label.forEach((l, i) => {
    headW = Math.max(headW, spaced(l, labelSize, weight) + (i === 0 && c.icon ? iconSize + 8 : 0));
  });
  const subW = (t: string) => richW(t, subSize, 400, theme.mono, m);
  for (const l of sub) {
    headW = Math.max(headW, subW(l));
  }
  if (c.meta) {
    headW += subSize * 2.4 + subW(c.meta);
  }
  if (!label.length && c.meta) {
    headW = subW(c.meta);
  }
  const headH =
    label.length || c.meta
      ? Math.max(label.length * labelLh, c.meta ? subLh : 0) + (sub.length ? sub.length * subLh + 2 : 0)
      : 0;

  const body = c.body?.length
    ? measureBody(parseBody(c.body), c.bodySize, c.mono, m, theme, { weight: c.bodyWeight, lineHeight: c.lineHeight })
    : undefined;
  const divider = !c.frameless && !!body && headH > 0;
  const sep = body && headH > 0 ? (divider ? 21 : 8) : 0;
  const pad = c.frameless ? 4 : 14;
  const fw = c.frame?.trim().match(/^(\S+)\s*(.*)$/);
  const fk = fw ? registry.frames.get(fw[1].toLowerCase()) : undefined;
  const inset = fk?.inset(c.fontSize) ?? { top: 0 };
  const frameTop = inset.top;
  const frameBottom = inset.bottom ?? 0;
  const minW = fk ? Math.max(200, m(fw![2], subSize, 400, theme.mono) + 110) : 120;
  const w = Math.max(headW, body?.w ?? 0) + pad * 2;
  const h = headH + sep + (body?.h ?? 0) + (c.frameless ? pad * 2 : pad * 1.7) + frameTop + frameBottom;
  return {
    pad,
    frameless: c.frameless,
    labelWeight: weight,
    metaW: c.meta ? subW(c.meta) : 0,
    label,
    sub,
    icon: c.icon,
    meta: c.meta,
    caps: c.caps,
    italic: !!c.italic,
    labelSize,
    labelLh,
    subSize,
    subLh,
    iconSize,
    letterSpacing,
    headH,
    sep,
    divider,
    body,
    frame: fk ? { name: fk.name, arg: fw![2] } : undefined,
    frameTop,
    frameBottom,
    w: c.frameless ? w : Math.max(w, minW),
    h,
  };
}

// ---- rendering --------------------------------------------------------------

/** `body` is the text colour of the body rows */
export type CardColors = InkColors & { body: string };

/** SVG for the inside of a card whose outer box is (x, y, w, h). */
export function renderCard(
  cb: CardBlock,
  x: number,
  y: number,
  w: number,
  h: number,
  col: CardColors,
  theme: Theme,
): string {
  const out: string[] = [];
  const left = x + cb.pad;
  const right = x + w - cb.pad;
  // the content block is centred when the box was made taller than needed
  const top = y + cb.frameTop + (h - cb.h) / 2 + (cb.frameless ? cb.pad : cb.pad * 0.85);

  if (cb.headH > 0) {
    const first = top + (cb.label.length ? cb.labelLh : cb.subLh) / 2;
    let lx = left;
    if (cb.icon) {
      out.push(textEl(left + cb.iconSize / 2, first, cb.iconSize, col.text, esc(cb.icon), ' text-anchor="middle"'));
      lx += cb.iconSize + 8;
    }
    const ls = cb.letterSpacing ? ` letter-spacing="${f(cb.letterSpacing)}"` : '';
    cb.label.forEach((l, i) =>
      out.push(
        textEl(
          i ? left : lx,
          first + i * cb.labelLh,
          cb.labelSize,
          cb.caps ? col.sub : col.text,
          richText(l, cb.caps ? subInk(col) : col, theme, cb.caps),
          ` font-weight="${cb.labelWeight}"${ls}${cb.italic ? ' font-style="italic"' : ''} xml:space="preserve"`,
        ),
      ),
    );
    let sy = top + cb.label.length * cb.labelLh + 2;
    for (const l of cb.sub) {
      out.push(
        textEl(left, sy + cb.subLh / 2, cb.subSize, col.sub, richText(l, subInk(col), theme), ' xml:space="preserve"'),
      );
      sy += cb.subLh;
    }
    if (cb.meta) {
      out.push(
        textEl(
          right,
          first,
          cb.subSize,
          col.sub,
          richText(cb.meta, subInk(col), theme),
          ' text-anchor="end" xml:space="preserve"',
        ),
      );
    }
  }
  if (cb.divider) {
    const dy = top + cb.headH + cb.sep / 2;
    out.push(`<path d="M${f(x)},${f(dy)}H${f(x + w)}" stroke="${col.stroke}" stroke-width="1"/>`);
  }
  if (cb.body) {
    out.push(renderBody(cb.body, left, right, top + cb.headH + cb.sep, { ...col, text: col.body }, theme));
  }
  return out.join('');
}

function renderBody(b: BodyMetrics, left: number, right: number, top: number, col: CardColors, theme: Theme): string {
  const out: string[] = [];
  const fs = b.fs;
  const ctx: RowPaint = { fs, lh: b.lh, mono: b.mono, measure: () => 0, theme, col };
  b.rows.forEach((r, i) => {
    const ry = top + b.ys[i];
    const rh = b.hs[i];
    if (r.kind === 'text') {
      const t = r as Extract<Row, { kind: 'text'; left: Seg[] }>;
      const cy = ry + rh / 2;
      out.push(renderSegs(t.left, left, cy, fs, col, theme, false, b.weight));
      if (t.right) {
        out.push(renderSegs(t.right, right - sumW(t.right), cy, fs, col, theme, false, b.weight));
      }
    } else if (r.kind === 'rule') {
      out.push(`<path d="M${f(left)},${f(ry + rh / 2)}H${f(right)}" stroke="${col.stroke}" stroke-width="1"/>`);
    } else if (r.kind !== 'gap') {
      out.push(rowKind(r)?.render(r, { x: left, y: ry, w: right - left, h: rh }, ctx) ?? '');
    }
  });
  const family = b.mono && !theme.mono ? ` font-family="${esc(MONO)}"` : '';
  return `<g class="body"${family}>${out.join('')}</g>`;
}
