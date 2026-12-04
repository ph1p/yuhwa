/**
 * Histograms and box plots: each line is a list of samples, `label: 12, 15, 9`.
 * An optional `axes:` line titles the value axis.
 *
 * A histogram counts every line's samples into round bins and overlays the
 * lines. A box plot draws a row per line: the box spans the quartiles, the
 * whiskers reach the furthest samples within 1.5 box lengths, and samples
 * past them are dots.
 */
import type { Box, PanelCtx, Point } from '../../plugin.ts';
import { f, num } from '../../plugin.ts';
import { formatNumber, maxOf, pick } from '../shared.ts';
import type { Drawer, SeriesChart } from '../chart.ts';
import {
  colorOf,
  drawLegend,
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
const range = (c: SeriesChart, ctx: PanelCtx) =>
  valueRange(
    c.items.flatMap((it) => it.values),
    ctx.props,
  );

/** the x axis' title, below its tick labels */
function drawTitle(title: string, x: number, y: number, label: Label, ctx: PanelCtx): string {
  return title ? label(x, y, title, 'middle', ctx.theme.node.text, 600) : '';
}

export interface HistogramGeometry {
  fs: number;
  unit: string;
  /** the first bin's low edge and every bin's width */
  start: number;
  bin: number;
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

function histogramGeometry(c: SeriesChart, ctx: PanelCtx, fs: number, size: Point): HistogramGeometry {
  const { props } = ctx;
  const unit = props.unit ?? '';
  const [lo, hi] = range(c, ctx);
  const most = maxOf(
    c.items.map((it) => it.values.length),
    1,
  );
  // about √n bins unless `bins` says otherwise, each a round width
  const want = Math.min(50, Math.max(1, Math.round(num(props.bins) ?? Math.ceil(Math.sqrt(most)))));
  const bin = niceCeil((hi - lo) / want);
  const start = Math.floor(lo / bin + 1e-9) * bin;
  const n = Math.max(1, Math.ceil((hi - start) / bin - 1e-9));
  const counts = c.items.map((it) => {
    const row = Array.from({ length: n }, () => 0);
    for (const v of it.values) {
      const i = Math.floor((v - start) / bin + 1e-9);
      // the top edge belongs to the last bin; samples outside `min`..`max` are left out
      if (i >= 0 && i <= n && v <= start + n * bin + 1e-9) {
        row[Math.min(i, n - 1)]++;
      }
    }
    return row;
  });
  const y = niceScale(0, maxOf(counts.flat(), 1), num(props.ticks) ?? 5);
  const yw = widest(
    ctx,
    y.ticks.map((t) => formatNumber(t)),
    fs * TICK,
  );
  const pw = Math.max(ctx.fs * 3, ctx.fs * 16 + size.x);
  const ph = Math.max(ctx.fs * 3, ctx.fs * 10 + size.y);
  const left = yw + 10;
  const top = fs * 0.8;
  const plotW = left + pw + fs * 0.8;
  const plotH = top + ph + fs * 1.8 + (c.axes[0] ? fs * 1.5 : 0);
  const place = pick(props.legend, LEGENDS, c.items.length > 1 ? 'bottom' : 'none');
  const lg = legendLayout(
    c.items.map((it) => it.label),
    ctx,
    fs,
    plotW,
    plotH,
    place,
  );
  return { fs, unit, start, bin, counts, y, left, top, pw, ph, lg, w: lg.w, h: lg.h };
}

function renderHistogram(c: SeriesChart, box: Box, ctx: PanelCtx, g: HistogramGeometry, label: Label): string {
  const T = ctx.theme;
  const { fs } = g;
  const tickFs = fs * TICK;
  const out: string[] = [];
  const x0 = box.x + g.left;
  const y0 = box.y + g.top;
  const n = g.counts[0]?.length ?? 1;
  const bw = g.pw / n;
  const yAt = (v: number) => y0 + (1 - (v - g.y.lo) / (g.y.hi - g.y.lo)) * g.ph;
  // the y ticks count samples, so they print without the unit
  for (const v of g.y.ticks) {
    out.push(gridLine(T, x0, yAt(v), x0 + g.pw, yAt(v)));
    out.push(label(x0 - 10, yAt(v), formatNumber(v), 'end', T.node.sub, 400, tickFs));
  }
  // overlaid lines see through each other
  const opacity = c.items.length > 1 ? 0.5 : 0.85;
  g.counts.forEach((row, k) => {
    const color = colorOf(c.items[k], k, ctx, c.items.length > 1);
    row.forEach((v, i) => {
      if (v > 0) {
        out.push(
          `<rect x="${f(x0 + i * bw + 0.5)}" y="${f(yAt(v))}" width="${f(Math.max(1, bw - 1))}" height="${f(y0 + g.ph - yAt(v))}" fill="${color}" fill-opacity="${opacity}"/>`,
        );
      }
    });
  });
  // a label on every edge, or every second or fifth one when they crowd
  const ew = widest(ctx, [formatNumber(g.start + n * g.bin, { unit: g.unit })], tickFs) + fs;
  const every = [1, 2, 5, 10, 20, 50].find((s) => s * bw >= ew) ?? n;
  for (let i = 0; i <= n; i += every) {
    out.push(
      label(
        x0 + i * bw,
        y0 + g.ph + fs * 0.9,
        formatNumber(g.start + i * g.bin, { unit: g.unit }),
        'middle',
        T.node.sub,
        400,
        tickFs,
      ),
    );
  }
  out.push(
    `<path d="M${f(x0)},${f(y0)}V${f(y0 + g.ph)}H${f(x0 + g.pw)}" fill="none" stroke="${T.node.stroke}" stroke-width="1"/>`,
  );
  out.push(drawTitle(c.axes[0] ?? '', x0 + g.pw / 2, y0 + g.ph + fs * 2.4, label, ctx));
  out.push(drawLegend(c.items, box, ctx, g.lg, label));
  return out.join('');
}

/** the `p` quantile of sorted `vs`, between the samples either side */
function quantile(vs: number[], p: number): number {
  const at = (vs.length - 1) * p;
  const i = Math.floor(at);
  return vs[i] + (vs[Math.min(i + 1, vs.length - 1)] - vs[i]) * (at - i);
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
  const vs = [...values].sort((a, b) => a - b);
  const q1 = quantile(vs, 0.25);
  const q3 = quantile(vs, 0.75);
  const reach = (q3 - q1) * 1.5;
  const inside = vs.filter((v) => v >= q1 - reach && v <= q3 + reach);
  return {
    q1,
    median: quantile(vs, 0.5),
    q3,
    lo: inside[0] ?? q1,
    hi: inside.at(-1) ?? q3,
    outliers: vs.filter((v) => v < q1 - reach || v > q3 + reach),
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

function boxplotGeometry(c: SeriesChart, ctx: PanelCtx, fs: number, size: Point): BoxplotGeometry {
  const { props } = ctx;
  const unit = props.unit ?? '';
  const [lo, hi] = range(c, ctx);
  const scale = niceScale(lo, hi, num(props.ticks) ?? 5, num(props.min), num(props.max));
  const stats = c.items.map((it) => boxStats(it.values));
  const lw = widest(
    ctx,
    c.items.map((it) => it.label),
    fs,
  );
  const vw = widest(
    ctx,
    stats.map((s) => (s ? formatNumber(s.median, { unit }) : '')),
    fs,
    600,
  );
  const { pw, pitch, w } = rowFrame(ctx, fs, size, c.items.length, lw, vw, fs * 2.6);
  const title = c.axes[0] ? fs * 1.5 : 0;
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
    h: c.items.length * pitch + fs * 1.8 + title,
  };
}

function renderBoxplot(c: SeriesChart, box: Box, ctx: PanelCtx, g: BoxplotGeometry, label: Label): string {
  const T = ctx.theme;
  const { fs, scale } = g;
  const out: string[] = [];
  const x0 = box.x + g.lw + ROW_GAP;
  const xAt = (v: number) => x0 + ((v - scale.lo) / (scale.hi - scale.lo)) * g.pw;
  const bottom = box.y + c.items.length * g.pitch;
  for (const v of scale.ticks) {
    out.push(gridLine(T, xAt(v), box.y, xAt(v), bottom));
    out.push(label(xAt(v), bottom + fs * 0.9, formatNumber(v, { unit: g.unit }), 'middle', T.node.sub, 400, fs * TICK));
  }
  const bh = Math.min(g.pitch * 0.62, fs * 1.6);
  c.items.forEach((it, k) => {
    const cy = box.y + k * g.pitch + g.pitch / 2;
    out.push(label(x0 - ROW_GAP, cy, it.label, 'end', T.node.sub));
    const s = g.stats[k];
    if (!s) {
      return;
    }
    const color = colorOf(it, k, ctx, false);
    const stroke = `stroke="${color}" stroke-width="1.5"`;
    // whiskers with caps, the box over them, the median across it
    out.push(
      `<path d="M${f(xAt(s.lo))},${f(cy)}H${f(xAt(s.q1))}M${f(xAt(s.q3))},${f(cy)}H${f(xAt(s.hi))}M${f(xAt(s.lo))},${f(cy - bh / 4)}V${f(cy + bh / 4)}M${f(xAt(s.hi))},${f(cy - bh / 4)}V${f(cy + bh / 4)}" fill="none" ${stroke}/>`,
    );
    out.push(
      `<rect x="${f(xAt(s.q1))}" y="${f(cy - bh / 2)}" width="${f(Math.max(1, xAt(s.q3) - xAt(s.q1)))}" height="${f(bh)}" rx="2" fill="${color}" fill-opacity="0.25" ${stroke}/>`,
    );
    out.push(
      `<path d="M${f(xAt(s.median))},${f(cy - bh / 2)}V${f(cy + bh / 2)}" stroke="${color}" stroke-width="2.5"/>`,
    );
    for (const v of s.outliers) {
      out.push(`<circle cx="${f(xAt(v))}" cy="${f(cy)}" r="${f(fs * 0.22)}" fill="none" ${stroke}/>`);
    }
    out.push(label(x0 + g.pw + ROW_GAP, cy, formatNumber(s.median, { unit: g.unit }), 'start', T.node.text, 600));
  });
  out.push(drawTitle(c.axes[0] ?? '', x0 + g.pw / 2, bottom + fs * 2.4, label, ctx));
  return out.join('');
}

export const HISTOGRAM: Drawer<SeriesChart, HistogramGeometry> = {
  geometry: histogramGeometry,
  render: renderHistogram,
};

export const BOXPLOT: Drawer<SeriesChart, BoxplotGeometry> = {
  geometry: boxplotGeometry,
  render: renderBoxplot,
};
