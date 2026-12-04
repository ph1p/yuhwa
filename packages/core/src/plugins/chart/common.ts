/** Helpers every chart type shares: labels, colours, scales and the series legend. */
import type { Box, PanelCtx, Theme } from '../../plugin.ts';
import { esc, f, inkColor, ramp } from '../../plugin.ts';
import { maxOf, seriesTone } from '../shared.ts';

export type Label = (
  x: number,
  y: number,
  s: string,
  anchor?: string,
  fill?: string,
  weight?: number,
  size?: number,
) => string;

/** a text label drawer in the theme's ink at font size `fs` */
export const labeler =
  (T: Theme, fs: number): Label =>
  (x, y, s, anchor = 'start', fill = T.node.text, weight = 400, size = fs) =>
    `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" text-anchor="${anchor}" font-size="${f(size)}"${weight !== 400 ? ` font-weight="${weight}"` : ''} fill="${fill}">${esc(s)}</text>`;

/** the smallest round number (1, 2, 2.5 or 5 times a power of ten) at or above `v` */
export function niceCeil(v: number): number {
  if (!(v > 0)) {
    return 1;
  }
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 2.5, 5, 10].find((k) => k * p >= v - 1e-9) ?? 10) * p;
}

/** the width of the widest of `texts` at font size `fs`, in the theme's font */
export function widest(ctx: PanelCtx, texts: string[], fs: number, weight = 400): number {
  return maxOf(
    texts.map((s) => ctx.measure(s, fs, weight, ctx.theme.mono)),
    0,
  );
}

/** a header prop as a number, or undefined when it is not one */
export function numProp(v: string | undefined): number | undefined {
  const n = v === undefined ? NaN : parseFloat(v);
  return Number.isFinite(n) ? n : undefined;
}

/** the item's colour: its own tone, the accent, or the palette in turn when `multi` */
export function colorOf(it: { tone?: string }, i: number, ctx: PanelCtx, multi: boolean): string {
  if (it.tone) {
    return inkColor(it.tone, ctx.theme, ctx.theme.accent);
  }
  if (!multi) {
    return ctx.theme.accent;
  }
  return ramp(seriesTone(undefined, i), ctx.theme.dark ? 400 : 500)!;
}

/** the paper colour behind the chart, for strokes that separate marks */
export const paper = (T: Theme): string => (T.background === 'none' ? T.node.fill : T.background);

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
  const n = Math.min(20, Math.max(1, Math.round(count)));
  if (min !== undefined) {
    lo = min;
  }
  if (max !== undefined) {
    hi = max;
  }
  if (!(hi > lo)) {
    hi = lo + 1;
  }
  let a = lo;
  let b = hi;
  let step = (b - a) / n;
  if (min === undefined || max === undefined) {
    step = niceCeil((hi - lo) / n);
    a = min ?? Math.floor(lo / step + 1e-9) * step;
    b = max ?? Math.ceil(hi / step - 1e-9) * step;
    if (!(b > a)) {
      b = a + step;
    }
  }
  const k = Math.max(1, Math.round((b - a) / step));
  const ticks = Array.from({ length: k + 1 }, (_, j) => (j === k ? b : a + j * step));
  return { lo: a, hi: b, ticks };
}

export const LEGENDS = ['right', 'bottom', 'none'] as const;
export type LegendPlace = (typeof LEGENDS)[number];

export interface Legend {
  legend: LegendPlace;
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
  const nw = widest(ctx, labels, fs);
  // one row per series on the right, or rows that wrap below
  const itemW = fs * 1.6 + nw + fs * 1.4;
  const right = show && place === 'right';
  const perRow = right ? 1 : Math.max(1, Math.floor(plotW / itemW));
  const rows = show ? (right ? labels.length : Math.ceil(labels.length / perRow)) : 0;
  const legendH = rows * fs * 1.75;
  return {
    legend: show ? place : 'none',
    itemW,
    perRow,
    legendH,
    w: right ? plotW + fs * 1.2 + fs * 1.6 + nw : plotW,
    h: right ? Math.max(plotH, legendH) : plotH + (rows ? fs * 0.6 + legendH : 0),
  };
}

/** the legend's swatches and labels, right of a `plotW` wide plot or below a `plotH` tall one */
export function drawLegend(
  items: { label: string; tone?: string }[],
  box: Box,
  ctx: PanelCtx,
  lg: Legend,
  plotW: number,
  plotH: number,
  fs: number,
  label: Label,
): string {
  if (lg.legend === 'none') {
    return '';
  }
  const out: string[] = [];
  const right = lg.legend === 'right';
  const rowH = fs * 1.75;
  const top = right ? box.y + (lg.h - items.length * rowH) / 2 : box.y + plotH + fs * 0.6;
  const rowW = Math.min(items.length, lg.perRow) * lg.itemW;
  items.forEach((it, i) => {
    const col = right ? 0 : i % lg.perRow;
    const row = right ? i : Math.floor(i / lg.perRow);
    const x = right ? box.x + plotW + fs * 1.2 : box.x + (box.w - rowW) / 2 + col * lg.itemW;
    const y = top + row * rowH + rowH / 2;
    out.push(
      `<rect x="${f(x)}" y="${f(y - fs * 0.45)}" width="${f(fs * 0.9)}" height="${f(fs * 0.9)}" rx="2.5" fill="${colorOf(it, i, ctx, true)}"/>`,
    );
    out.push(label(x + fs * 1.6, y, it.label));
  });
  return out.join('');
}

/** a dashed grid line from (x1, y1) to (x2, y2) */
export const gridLine = (T: Theme, x1: number, y1: number, x2: number, y2: number): string =>
  `<path d="M${f(x1)},${f(y1)}L${f(x2)},${f(y2)}" stroke="${T.group.stroke}" stroke-width="1" stroke-dasharray="2 4" opacity="0.8"/>`;
