/**
 * Histograms and box plots: each line is a list of samples, `label: 12, 15, 9`.
 * An optional `axes:` line titles the value axis.
 *
 * A histogram counts every line's samples into round bins and overlays the
 * lines. A box plot draws a row per line: the box spans the quartiles, the
 * whiskers reach the furthest samples within 1.5 box lengths, and samples
 * past them are dots.
 *
 * In the editor a histogram's first bin edge drags along the x axis: wider
 * bins, fewer bars. A box plot's median drags along its row and moves every
 * sample of the line by the same amount, so the whole box moves.
 */
import type { Box, PanelCtx, PanelHandle, Point } from '../../plugin.ts';
import { f, num } from '../../plugin.ts';
import { formatNumber, maxOf, pick } from '../shared.ts';
import type { Drawer, SeriesChart } from '../chart.ts';
import {
  colorOf,
  drawLegend,
  type Grip,
  gripId,
  gridLine,
  type Label,
  type Legend,
  LEGENDS,
  legendLayout,
  niceCeil,
  niceScale,
  ROW_GAP,
  rowFrame,
  type Scale,
  TICK,
  valueRange,
  widest,
} from './common.ts';

/** the samples' range: `min` and `max`, else the data */
const range = (chart: SeriesChart, ctx: PanelCtx) =>
  valueRange(
    chart.items.flatMap((item) => item.values),
    ctx.props,
  );

/** the x axis' title, below its tick labels */
function drawTitle(title: string, x: number, y: number, label: Label, ctx: PanelCtx) {
  return title ? label(x, y, title, 'middle', ctx.theme.node.text, 600) : '';
}

export interface HistogramGeometry {
  fs: number;
  unit: string;
  /** the first bin's low edge and every bin's width */
  start: number;
  bin: number;
  /** the bins handle's x: the first bin's top edge as `bins` draws it, moved by its drag */
  edge: number;
  /** about how many bins a drag of the edge by `dx` asks for */
  binsFor(dx: number): number;
  /** each line's count per bin */
  counts: number[][];
  y: Scale;
  left: number;
  top: number;
  pw: number;
  ph: number;
  lg: Legend;
  w: number;
  h: number;
}

function histogramGeometry(chart: SeriesChart, ctx: PanelCtx, fs: number, size: Point): HistogramGeometry {
  const { props } = ctx;
  const unit = props.unit ?? '';
  const [lo, hi] = range(chart, ctx);
  const most = maxOf(
    chart.items.map((item) => item.values.length),
    1,
  );
  const pw = Math.max(ctx.fs * 3, ctx.fs * 16 + size.x);
  // about √n bins unless `bins` says otherwise, each a round width
  const first = binning(lo, hi, num(props.bins) ?? Math.ceil(Math.sqrt(most)));
  // the bins handle: its edge dragged right widens the first bin, and the bins
  // follow at that width, as many as it leaves room for
  const binWidth = pw / first.count;
  /** how many bins the edge dragged by `dx` asks for */
  const binsFor = (dx: number) => (hi - lo) / ((first.bin * Math.max(1, binWidth + dx)) / binWidth);
  const drag = ctx.offsets.bins?.x ?? 0;
  const { bin, start, count: binCount } = drag ? binning(lo, hi, binsFor(drag)) : first;
  const counts = chart.items.map((item) => {
    const row = Array.from({ length: binCount }, () => 0);
    for (const value of item.values) {
      const slot = Math.floor((value - start) / bin + 1e-9);
      // the top edge belongs to the last bin; samples outside `min`..`max` are left out
      if (slot >= 0 && slot <= binCount && value <= start + binCount * bin + 1e-9) {
        row[Math.min(slot, binCount - 1)]++;
      }
    }
    return row;
  });
  const y = niceScale(0, maxOf(counts.flat(), 1), num(props.ticks) ?? 5);
  const yw = widest(
    ctx,
    y.ticks.map((tick) => formatNumber(tick)),
    fs * TICK,
  );
  const ph = Math.max(ctx.fs * 3, ctx.fs * 10 + size.y);
  const left = yw + 10;
  const top = fs * 0.8;
  const plotW = left + pw + fs * 0.8;
  const plotH = top + ph + fs * 1.8 + (chart.axes[0] ? fs * 1.5 : 0);
  const place = pick(props.legend, LEGENDS, chart.items.length > 1 ? 'bottom' : 'none');
  const legend = legendLayout(
    chart.items.map((item) => item.label),
    ctx,
    fs,
    plotW,
    plotH,
    place,
  );
  return {
    fs,
    unit,
    start,
    bin,
    edge: left + binWidth + drag,
    binsFor,
    counts,
    y,
    left,
    top,
    pw,
    ph,
    lg: legend,
    w: legend.w,
    h: legend.h,
  };
}

/** the most bins `bins` asks for */
const MAX_BINS = 50;

/** about `want` round-width bins (1 to MAX_BINS) over `lo`..`hi`: the width, the first low edge and the count */
function binning(lo: number, hi: number, want: number) {
  const bin = niceCeil((hi - lo) / Math.min(MAX_BINS, Math.max(1, Math.round(want) || 1)));
  const start = Math.floor(lo / bin + 1e-9) * bin;
  return { bin, start, count: Math.max(1, Math.ceil((hi - start) / bin - 1e-9)) };
}

/** the first bin's top edge drags along the x axis; the drop writes `bins` */
const histogramShapers = (_chart: SeriesChart, geometry: HistogramGeometry): PanelHandle[] => [
  {
    part: 'bins',
    x: geometry.edge,
    y: geometry.top + geometry.ph,
    axis: 'x',
    title: 'bin width',
    editProps: (offset) => ({
      bins: String(Math.min(MAX_BINS, Math.max(1, Math.round(geometry.binsFor(offset.x)) || 1))),
    }),
  },
];

function renderHistogram(chart: SeriesChart, box: Box, ctx: PanelCtx, geometry: HistogramGeometry, label: Label) {
  const theme = ctx.theme;
  const { fs } = geometry;
  const tickFs = fs * TICK;
  const out: string[] = [];
  const x0 = box.x + geometry.left;
  const y0 = box.y + geometry.top;
  const binCount = geometry.counts[0]?.length ?? 1;
  const binWidth = geometry.pw / binCount;
  const yAt = (value: number) => y0 + (1 - (value - geometry.y.lo) / (geometry.y.hi - geometry.y.lo)) * geometry.ph;
  // the y ticks count samples, so they print without the unit
  for (const value of geometry.y.ticks) {
    out.push(gridLine(theme, x0, yAt(value), x0 + geometry.pw, yAt(value)));
    out.push(label(x0 - 10, yAt(value), formatNumber(value), 'end', theme.node.sub, 400, tickFs));
  }
  // overlaid lines see through each other
  const opacity = chart.items.length > 1 ? 0.5 : 0.85;
  geometry.counts.forEach((row, index) => {
    const color = colorOf(chart.items[index], index, ctx, chart.items.length > 1);
    row.forEach((value, slot) => {
      if (value > 0) {
        out.push(
          `<rect x="${f(x0 + slot * binWidth + 0.5)}" y="${f(yAt(value))}" width="${f(Math.max(1, binWidth - 1))}" height="${f(y0 + geometry.ph - yAt(value))}" fill="${color}" fill-opacity="${opacity}"/>`,
        );
      }
    });
  });
  // a label on every edge, or every second or fifth one when they crowd
  const edgeLabelWidth =
    widest(ctx, [formatNumber(geometry.start + binCount * geometry.bin, { unit: geometry.unit })], tickFs) + fs;
  const every = [1, 2, 5, 10, 20, 50].find((step) => step * binWidth >= edgeLabelWidth) ?? binCount;
  for (let edge = 0; edge <= binCount; edge += every) {
    out.push(
      label(
        x0 + edge * binWidth,
        y0 + geometry.ph + fs * 0.9,
        formatNumber(geometry.start + edge * geometry.bin, { unit: geometry.unit }),
        'middle',
        theme.node.sub,
        400,
        tickFs,
      ),
    );
  }
  out.push(
    `<path d="M${f(x0)},${f(y0)}V${f(y0 + geometry.ph)}H${f(x0 + geometry.pw)}" fill="none" stroke="${theme.node.stroke}" stroke-width="1"/>`,
  );
  out.push(drawTitle(chart.axes[0] ?? '', x0 + geometry.pw / 2, y0 + geometry.ph + fs * 2.4, label, ctx));
  out.push(drawLegend(chart.items, box, ctx, geometry.lg, label));
  return out.join('');
}

/** the `fraction` quantile of `sorted`, between the samples either side */
function quantile(sorted: number[], fraction: number) {
  const at = (sorted.length - 1) * fraction;
  const below = Math.floor(at);
  return sorted[below] + (sorted[Math.min(below + 1, sorted.length - 1)] - sorted[below]) * (at - below);
}

export interface BoxStats {
  q1: number;
  median: number;
  q3: number;
  /** the whiskers' ends */
  lo: number;
  hi: number;
  outliers: number[];
}

/** a line's box: quartiles, whiskers within 1.5 box lengths, and the samples past them */
export function boxStats(values: number[]): BoxStats | null {
  if (!values.length) {
    return null;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  const reach = (q3 - q1) * 1.5;
  const inside = sorted.filter((value) => value >= q1 - reach && value <= q3 + reach);
  return {
    q1,
    median: quantile(sorted, 0.5),
    q3,
    lo: inside[0] ?? q1,
    hi: inside.at(-1) ?? q3,
    outliers: sorted.filter((value) => value < q1 - reach || value > q3 + reach),
  };
}

export interface BoxplotGeometry {
  fs: number;
  unit: string;
  stats: (BoxStats | null)[];
  scale: Scale;
  lw: number;
  vw: number;
  pw: number;
  pitch: number;
  w: number;
  h: number;
}

function boxplotGeometry(chart: SeriesChart, ctx: PanelCtx, fs: number, size: Point): BoxplotGeometry {
  const { props } = ctx;
  const unit = props.unit ?? '';
  const [lo, hi] = range(chart, ctx);
  const scale = niceScale(lo, hi, num(props.ticks) ?? 5, num(props.min), num(props.max));
  const stats = chart.items.map((item) => boxStats(item.values));
  const lw = widest(
    ctx,
    chart.items.map((item) => item.label),
    fs,
  );
  const vw = widest(
    ctx,
    stats.map((stat) => (stat ? formatNumber(stat.median, { unit }) : '')),
    fs,
    600,
  );
  const { pw, pitch, w } = rowFrame(ctx, fs, size, chart.items.length, lw, vw, fs * 2.6);
  const title = chart.axes[0] ? fs * 1.5 : 0;
  return {
    fs,
    unit,
    stats,
    scale,
    lw,
    vw,
    pw,
    pitch,
    w,
    h: chart.items.length * pitch + fs * 1.8 + title,
  };
}

function renderBoxplot(chart: SeriesChart, box: Box, ctx: PanelCtx, geometry: BoxplotGeometry, label: Label) {
  const theme = ctx.theme;
  const { fs, scale } = geometry;
  const out: string[] = [];
  const x0 = box.x + geometry.lw + ROW_GAP;
  const xAt = (value: number) => x0 + ((value - scale.lo) / (scale.hi - scale.lo)) * geometry.pw;
  const bottom = box.y + chart.items.length * geometry.pitch;
  for (const value of scale.ticks) {
    out.push(gridLine(theme, xAt(value), box.y, xAt(value), bottom));
    out.push(
      label(
        xAt(value),
        bottom + fs * 0.9,
        formatNumber(value, { unit: geometry.unit }),
        'middle',
        theme.node.sub,
        400,
        fs * TICK,
      ),
    );
  }
  const boxHeight = Math.min(geometry.pitch * 0.62, fs * 1.6);
  chart.items.forEach((item, index) => {
    const cy = box.y + index * geometry.pitch + geometry.pitch / 2;
    out.push(label(x0 - ROW_GAP, cy, item.label, 'end', theme.node.sub));
    const stat = geometry.stats[index];
    if (!stat) {
      return;
    }
    const color = colorOf(item, index, ctx, false);
    const stroke = `stroke="${color}" stroke-width="1.5"`;
    // whiskers with caps, the box over them, the median across it
    out.push(
      `<path d="M${f(xAt(stat.lo))},${f(cy)}H${f(xAt(stat.q1))}M${f(xAt(stat.q3))},${f(cy)}H${f(xAt(stat.hi))}M${f(xAt(stat.lo))},${f(cy - boxHeight / 4)}V${f(cy + boxHeight / 4)}M${f(xAt(stat.hi))},${f(cy - boxHeight / 4)}V${f(cy + boxHeight / 4)}" fill="none" ${stroke}/>`,
    );
    out.push(
      `<rect x="${f(xAt(stat.q1))}" y="${f(cy - boxHeight / 2)}" width="${f(Math.max(1, xAt(stat.q3) - xAt(stat.q1)))}" height="${f(boxHeight)}" rx="2" fill="${color}" fill-opacity="0.25" ${stroke}/>`,
    );
    out.push(
      `<path d="M${f(xAt(stat.median))},${f(cy - boxHeight / 2)}V${f(cy + boxHeight / 2)}" stroke="${color}" stroke-width="2.5"/>`,
    );
    for (const value of stat.outliers) {
      out.push(`<circle cx="${f(xAt(value))}" cy="${f(cy)}" r="${f(fs * 0.22)}" fill="none" ${stroke}/>`);
    }
    out.push(
      label(
        x0 + geometry.pw + ROW_GAP,
        cy,
        formatNumber(stat.median, { unit: geometry.unit }),
        'start',
        theme.node.text,
        600,
      ),
    );
  });
  out.push(drawTitle(chart.axes[0] ?? '', x0 + geometry.pw / 2, bottom + fs * 2.4, label, ctx));
  return out.join('');
}

/** each row's median drags along it, moving every sample of the line by the same amount */
const boxplotGrips = (chart: SeriesChart, geometry: BoxplotGeometry): Grip[] =>
  chart.items.flatMap((item, index): Grip[] => {
    const stat = geometry.stats[index];
    const { lo, hi } = geometry.scale;
    if (!stat) {
      return [];
    }
    return [
      {
        part: gripId(index),
        k: index,
        x: geometry.lw + ROW_GAP + ((stat.median - lo) / (hi - lo)) * geometry.pw,
        y: index * geometry.pitch + geometry.pitch / 2,
        axis: 'x',
        shift: true,
        moves: item.values.map((_, valueIndex) => ({ j: valueIndex, ax: (hi - lo) / geometry.pw, ay: 0 })),
      },
    ];
  });

export const HISTOGRAM: Drawer<SeriesChart, HistogramGeometry> = {
  geometry: histogramGeometry,
  render: renderHistogram,
  shapers: histogramShapers,
};

export const BOXPLOT: Drawer<SeriesChart, BoxplotGeometry> = {
  geometry: boxplotGeometry,
  render: renderBoxplot,
  grips: boxplotGrips,
};
