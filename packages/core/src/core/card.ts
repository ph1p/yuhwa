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
    const trimmed = line.trim();
    if (!trimmed) {
      rows.push({ kind: 'gap' });
      continue;
    }
    if (/^-{3,}$/.test(trimmed)) {
      rows.push({ kind: 'rule' });
      continue;
    }
    const prev = rows[rows.length - 1];
    let done = false;
    for (const plugin of registry.rows) {
      const row = plugin.parse(trimmed, prev);
      if (row === null || row === undefined) {
        continue;
      }
      if (row !== true) {
        rows.push(row);
        claimed.set(row, plugin);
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
  for (const [row, plugin] of claimed) {
    plugin.finish?.(row);
  }
  return rows;
}

const rowKind = (row: Row) => registry.rows.find((kind) => kind.kind === row.kind);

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
  fontSize: number,
  mono: boolean,
  measure: Measure,
  theme: Theme,
  opts: { weight?: number; lineHeight?: number } = {},
): BodyMetrics {
  const { weight } = opts;
  const lineHeight = fontSize * (opts.lineHeight ?? 1.75);
  const ctx: RowCtx = { fs: fontSize, lh: lineHeight, mono, measure, theme };
  const ys: number[] = [];
  const hs: number[] = [];
  let width = 0;
  let y = 0;
  for (const row of rows) {
    let height = lineHeight;
    if (row.kind === 'text') {
      const textRow = row as Extract<Row, { kind: 'text'; left: Seg[] }>;
      width = Math.max(
        width,
        segsW(textRow.left, fontSize, mono, measure, weight) +
          (textRow.right ? fontSize * 2 + segsW(textRow.right, fontSize, mono, measure, weight) : 0),
      );
    } else if (row.kind === 'rule') {
      height = fontSize * 1.1;
    } else if (row.kind === 'gap') {
      height = fontSize * 0.6;
    } else {
      const size = rowKind(row)?.measure(row, ctx) ?? { w: 0, h: 0 };
      width = Math.max(width, size.w);
      height = size.h;
    }
    ys.push(y);
    hs.push(height);
    y += height;
  }
  return { rows, fs: fontSize, lh: lineHeight, mono, weight, ys, hs, w: width, h: y };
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

export function cardBlock(card: CardInput, theme: Theme, measure: Measure): CardBlock {
  const labelSize = card.caps ? Math.round(card.fontSize * 0.8 * 10) / 10 : card.fontSize;
  const letterSpacing = card.caps ? labelSize * 0.12 : 0;
  // lines keep their markup and case; renderCard applies both
  const label = card.label ? card.label.split('\n') : [];
  const sub = card.sub ? card.sub.split('\n') : [];
  const subSize = Math.round(card.fontSize * 0.82 * 10) / 10;
  const labelLh = labelSize * 1.35;
  const subLh = subSize * 1.4;
  const iconSize = Math.round(labelSize * 1.15);
  const weight = card.caps ? 650 : card.weight;
  const spaced = (text: string, fontSize: number, fontWeight: number) =>
    richW(text, fontSize, fontWeight, theme.mono, measure, card.caps, letterSpacing);

  const subW = (text: string) => richW(text, subSize, 400, theme.mono, measure);
  const metaW = card.meta ? subW(card.meta) : 0;
  const rowWs = [
    ...label.map(
      (line, lineIndex) => spaced(line, labelSize, weight) + (lineIndex === 0 && card.icon ? iconSize + 8 : 0),
    ),
    ...sub.map(subW),
  ];
  // the meta text sits at the right end of the first row only
  if (card.meta) {
    rowWs[0] = rowWs.length ? rowWs[0] + subSize * 2.4 + metaW : metaW;
  }
  const headW = Math.max(0, ...rowWs);
  const headH =
    label.length || card.meta
      ? Math.max(label.length * labelLh, card.meta ? subLh : 0) + (sub.length ? sub.length * subLh + 2 : 0)
      : 0;

  const body = card.body?.length
    ? measureBody(parseBody(card.body), card.bodySize, card.mono, measure, theme, {
        weight: card.bodyWeight,
        lineHeight: card.lineHeight,
      })
    : undefined;
  const divider = !card.frameless && !!body && headH > 0;
  const sep = body && headH > 0 ? (divider ? 21 : 8) : 0;
  const pad = card.frameless ? 4 : 14;
  const frameMatch = card.frame?.trim().match(/^(\S+)\s*(.*)$/);
  const frame = frameMatch ? registry.frames.get(frameMatch[1].toLowerCase()) : undefined;
  const inset = frame?.inset(card.fontSize) ?? { top: 0 };
  const frameTop = inset.top;
  const frameBottom = inset.bottom ?? 0;
  const minW = frame ? Math.max(200, measure(frameMatch![2], subSize, 400, theme.mono) + 110) : 120;
  const width = Math.max(headW, body?.w ?? 0) + pad * 2;
  const height = headH + sep + (body?.h ?? 0) + (card.frameless ? pad * 2 : pad * 1.7) + frameTop + frameBottom;
  return {
    pad,
    frameless: card.frameless,
    labelWeight: weight,
    metaW,
    label,
    sub,
    icon: card.icon,
    meta: card.meta,
    caps: card.caps,
    italic: !!card.italic,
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
    frame: frame ? { name: frame.name, arg: frameMatch![2] } : undefined,
    frameTop,
    frameBottom,
    w: card.frameless ? width : Math.max(width, minW),
    h: height,
  };
}

// ---- rendering --------------------------------------------------------------

/** `body` is the text color of the body rows */
export type CardColors = InkColors & { body: string };

/** SVG for the inside of a card whose outer box is (x, y, width, height). */
export function renderCard(
  card: CardBlock,
  x: number,
  y: number,
  width: number,
  height: number,
  col: CardColors,
  theme: Theme,
): string {
  const out: string[] = [];
  const left = x + card.pad;
  const right = x + width - card.pad;
  // the content block is centred when the box was made taller than needed
  const top = y + card.frameTop + (height - card.h) / 2 + (card.frameless ? card.pad : card.pad * 0.85);

  if (card.headH > 0) {
    const first = top + (card.label.length ? card.labelLh : card.subLh) / 2;
    let labelX = left;
    if (card.icon) {
      out.push(
        textEl(left + card.iconSize / 2, first, card.iconSize, col.text, esc(card.icon), ' text-anchor="middle"'),
      );
      labelX += card.iconSize + 8;
    }
    const spacing = card.letterSpacing ? ` letter-spacing="${f(card.letterSpacing)}"` : '';
    card.label.forEach((line, lineIndex) =>
      out.push(
        textEl(
          lineIndex ? left : labelX,
          first + lineIndex * card.labelLh,
          card.labelSize,
          card.caps ? col.sub : col.text,
          richText(line, card.caps ? subInk(col) : col, theme, card.caps),
          ` font-weight="${card.labelWeight}"${spacing}${card.italic ? ' font-style="italic"' : ''} xml:space="preserve"`,
        ),
      ),
    );
    let subY = top + card.label.length * card.labelLh + 2;
    for (const line of card.sub) {
      out.push(
        textEl(
          left,
          subY + card.subLh / 2,
          card.subSize,
          col.sub,
          richText(line, subInk(col), theme),
          ' xml:space="preserve"',
        ),
      );
      subY += card.subLh;
    }
    if (card.meta) {
      out.push(
        textEl(
          right,
          first,
          card.subSize,
          col.sub,
          richText(card.meta, subInk(col), theme),
          ' text-anchor="end" xml:space="preserve"',
        ),
      );
    }
  }
  if (card.divider) {
    const dividerY = top + card.headH + card.sep / 2;
    out.push(`<path d="M${f(x)},${f(dividerY)}H${f(x + width)}" stroke="${col.stroke}" stroke-width="1"/>`);
  }
  if (card.body) {
    out.push(renderBody(card.body, left, right, top + card.headH + card.sep, { ...col, text: col.body }, theme));
  }
  return out.join('');
}

function renderBody(
  body: BodyMetrics,
  left: number,
  right: number,
  top: number,
  col: CardColors,
  theme: Theme,
): string {
  const out: string[] = [];
  const fontSize = body.fs;
  const ctx: RowPaint = { fs: fontSize, lh: body.lh, mono: body.mono, measure: () => 0, theme, col };
  body.rows.forEach((row, rowIndex) => {
    const rowY = top + body.ys[rowIndex];
    const rowHeight = body.hs[rowIndex];
    if (row.kind === 'text') {
      const textRow = row as Extract<Row, { kind: 'text'; left: Seg[] }>;
      const cy = rowY + rowHeight / 2;
      out.push(renderSegs(textRow.left, left, cy, fontSize, col, theme, false, body.weight));
      if (textRow.right) {
        out.push(renderSegs(textRow.right, right - sumW(textRow.right), cy, fontSize, col, theme, false, body.weight));
      }
    } else if (row.kind === 'rule') {
      out.push(
        `<path d="M${f(left)},${f(rowY + rowHeight / 2)}H${f(right)}" stroke="${col.stroke}" stroke-width="1"/>`,
      );
    } else if (row.kind !== 'gap') {
      out.push(rowKind(row)?.render(row, { x: left, y: rowY, w: right - left, h: rowHeight }, ctx) ?? '');
    }
  });
  const family = body.mono && !theme.mono ? ` font-family="${esc(MONO)}"` : '';
  return `<g class="body"${family}>${out.join('')}</g>`;
}
