/** Helpers every chart type shares: labels, colors, scales and the series legend. */
import type { Box, PanelCtx, Point, Theme } from '../../plugin.ts';
import { f, inkColor, num, ramp } from '../../plugin.ts';
import { extent, formatNumber, type Label, maxOf } from '../shared.ts';
export { labeler, type Label } from '../shared.ts';

/** axis tick labels' size, a share of the chart's font size */
export const TICK = 0.85;

/** the smallest round number (1, 2, 2.5 or 5 times a power of ten) at or above `value` */
export function niceCeil(value: number): number {
  if (!(value > 0)) {
    return 1;
  }
  const power = 10 ** Math.floor(Math.log10(value));
  return ([1, 2, 2.5, 5, 10].find((factor) => factor * power >= value - 1e-9) ?? 10) * power;
}

/**
 * the scale's ends: `min` and `max` when given, else the data's; `zero` keeps
 * zero inside the range and `nice` rounds the data's top up to a round number,
 * or with `'span'` the distance from the low end to the top, so a scale that
 * starts above zero still spans a round amount
 */
export function valueRange(
  values: number[],
  props: Record<string, string | undefined>,
  { zero = false, nice = false }: { zero?: boolean; nice?: boolean | 'span' } = {},
): [number, number] {
  const [dataLo, dataHi] = extent(values);
  const lo = num(props.min) ?? (zero ? Math.min(0, dataLo) : dataLo);
  const hi =
    num(props.max) ??
    (nice === 'span' ? lo + niceCeil(maxOf(values, lo) - lo) : !nice ? dataHi : dataHi > 0 ? niceCeil(dataHi) : lo + 1);
  return [lo, hi > lo ? hi : lo + 1];
}

/** the width of the widest of `texts` at font size `fs`, in the theme's font */
export function widest(ctx: PanelCtx, texts: string[], fs: number, weight = 400): number {
  return maxOf(
    texts.map((text) => ctx.measure(text, fs, weight, ctx.theme.mono)),
    0,
  );
}

/** the widths of the widest item label and the widest value as a label prints it */
export function itemWidths(
  ctx: PanelCtx,
  items: { label: string; value: number }[],
  fs: number,
  unit: string,
): { lw: number; vw: number } {
  return {
    lw: widest(
      ctx,
      items.map((item) => item.label),
      fs,
    ),
    vw: widest(
      ctx,
      items.map((item) => formatNumber(item.value, { unit })),
      fs,
      600,
    ),
  };
}

/** a plot of `count` columns: each column's width and the plot's height, grown by the dragged `size` */
export function columnFrame(
  ctx: PanelCtx,
  fs: number,
  size: Point,
  count: number,
  lw: number,
  vw: number,
): { colW: number; plotH: number } {
  return {
    colW: Math.max(fs * 2.5, Math.max(fs * 3, lw + 12, vw + 12) + size.x / Math.max(1, count)),
    plotH: Math.max(ctx.fs * 3, ctx.fs * 9 + size.y),
  };
}

/**
 * a chart of rows, each a label, a plot and a value: the plot's width, each
 * row's height (at least `rowH`) and the whole width, grown by the dragged `size`
 */
export function rowFrame(
  ctx: PanelCtx,
  fs: number,
  size: Point,
  count: number,
  lw: number,
  vw: number,
  rowH: number,
): { pw: number; pitch: number; w: number } {
  const pw = Math.max(ctx.fs * 3, ctx.fs * 16 + size.x);
  return { pw, pitch: Math.max(fs * 1.8, rowH + size.y / Math.max(1, count)), w: lw + ROW_GAP + pw + ROW_GAP + vw };
}

/** the gap either side of a row chart's plot */
export const ROW_GAP = 12;

/**
 * A handle on chart data: where it sits from the chart's top left corner,
 * and how the item's values follow it. Each move changes value `j` (a plain
 * item's value: 0) by `ax` per pixel right and `ay` per pixel down, and keeps
 * it at `min` or above.
 */
export interface Grip {
  /** `i<k>` for a whole item, `i<k>v<j>` for one value of a series */
  part: string;
  /** the item's index */
  k: number;
  x: number;
  y: number;
  axis: 'x' | 'y' | 'xy';
  moves: { j: number; ax: number; ay: number; min?: number }[];
  /**
   * every value moves by the same rounded step and keeps its own precision,
   * rather than each being rounded to the step's size: a box plot's samples
   */
  shift?: boolean;
}

/** the part id of item `itemIndex`, or of its value `valueIndex` */
export const gripId = (itemIndex: number, valueIndex?: number): string =>
  `i${itemIndex + 1}${valueIndex === undefined ? '' : `v${valueIndex + 1}`}`;

/** the item's color: its own tone, the accent, or the series colors in turn when `multi` */
export function colorOf(item: { tone?: string }, index: number, ctx: PanelCtx, multi: boolean): string {
  if (item.tone) {
    return inkColor(item.tone, ctx.theme, ctx.theme.accent);
  }
  if (!multi) {
    return ctx.theme.accent;
  }
  return ramp(ctx.series(index), ctx.theme.dark ? 400 : 500)!;
}

export interface Scale {
  lo: number;
  hi: number;
  /** the tick values, lo to hi */
  ticks: number[];
}

/**
 * an axis over `lo..hi` cut into about `count` round steps; `min` and `max`
 * pin an end, and then the steps split the pinned span evenly
 */
export function niceScale(lo: number, hi: number, count: number, min?: number, max?: number): Scale {
  const steps = Math.min(20, Math.max(1, Math.round(count)));
  if (min !== undefined) {
    lo = min;
  }
  if (max !== undefined) {
    hi = max;
  }
  if (!(hi > lo)) {
    hi = lo + 1;
  }
  let start = lo;
  let end = hi;
  let step = (end - start) / steps;
  if (min === undefined || max === undefined) {
    step = niceCeil((hi - lo) / steps);
    start = min ?? Math.floor(lo / step + 1e-9) * step;
    end = max ?? Math.ceil(hi / step - 1e-9) * step;
    if (!(end > start)) {
      end = start + step;
    }
  }
  const stepCount = Math.max(1, Math.round((end - start) / step));
  const ticks = Array.from({ length: stepCount + 1 }, (_, tick) => (tick === stepCount ? end : start + tick * step));
  return { lo: start, hi: end, ticks };
}

export const LEGENDS = ['right', 'bottom', 'none'] as const;
export type LegendPlace = (typeof LEGENDS)[number];

export interface Legend {
  legend: LegendPlace;
  fs: number;
  plotW: number;
  plotH: number;
  itemW: number;
  perRow: number;
  legendH: number;
  /** the whole chart with the legend beside or below the plot */
  w: number;
  h: number;
}

/** where a series legend goes next to a plot of `plotW` by `plotH` */
export function legendLayout(
  labels: string[],
  ctx: PanelCtx,
  fs: number,
  plotW: number,
  plotH: number,
  place: LegendPlace,
): Legend {
  const show = place !== 'none' && labels.length > 0;
  const nameW = show ? widest(ctx, labels, fs) : 0;
  // one row per series on the right, or rows that wrap below
  const itemW = fs * 1.6 + nameW + fs * 1.4;
  const right = show && place === 'right';
  const perRow = right ? 1 : Math.max(1, Math.floor(plotW / itemW));
  const rows = show ? (right ? labels.length : Math.ceil(labels.length / perRow)) : 0;
  const legendH = rows * fs * 1.75;
  return {
    legend: show ? place : 'none',
    fs,
    plotW,
    plotH,
    itemW,
    perRow,
    legendH,
    w: right ? plotW + fs * 1.2 + fs * 1.6 + nameW : plotW,
    h: right ? Math.max(plotH, legendH) : plotH + (rows ? fs * 0.6 + legendH : 0),
  };
}

/** the legend's swatches and labels, right of the plot or below it */
export function drawLegend(
  items: { label: string; tone?: string }[],
  box: Box,
  ctx: PanelCtx,
  layout: Legend,
  label: Label,
): string {
  if (layout.legend === 'none') {
    return '';
  }
  const { fs, plotW, plotH } = layout;
  const out: string[] = [];
  const right = layout.legend === 'right';
  const rowH = fs * 1.75;
  const top = right ? box.y + (layout.h - items.length * rowH) / 2 : box.y + plotH + fs * 0.6;
  const rowW = Math.min(items.length, layout.perRow) * layout.itemW;
  items.forEach((item, index) => {
    const col = right ? 0 : index % layout.perRow;
    const row = right ? index : Math.floor(index / layout.perRow);
    const x = right ? box.x + plotW + fs * 1.2 : box.x + (box.w - rowW) / 2 + col * layout.itemW;
    const y = top + row * rowH + rowH / 2;
    out.push(
      `<rect x="${f(x)}" y="${f(y - fs * 0.45)}" width="${f(fs * 0.9)}" height="${f(fs * 0.9)}" rx="2.5" fill="${colorOf(item, index, ctx, true)}"/>`,
    );
    out.push(label(x + fs * 1.6, y, item.label));
  });
  return out.join('');
}

/** a dashed grid line from (x1, y1) to (x2, y2) */
export const gridLine = (theme: Theme, x1: number, y1: number, x2: number, y2: number): string =>
  `<path d="M${f(x1)},${f(y1)}L${f(x2)},${f(y2)}" stroke="${theme.group.stroke}" stroke-width="1" stroke-dasharray="2 4" opacity="0.8"/>`;
