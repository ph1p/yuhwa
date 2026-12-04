/**
 * Charts as a panel:
 *
 *   chart traffic "Traffic by region" [type: donut, unit: %] {
 *     EU: 46
 *     US [green]: 31
 *     APAC: 23
 *   }
 *
 * Types: bar (default, horizontal), column, line, area, pie, donut, funnel,
 * waterfall, pyramid, radar, heatmap, scatter, gauge, bullet, histogram,
 * boxplot. `label [color]: value` per line. Pie, donut, funnel and pyramid
 * slices cycle through tones unless given one. A waterfall adds each value to
 * a running total, and `label: =` draws that total. Gauges and bullets take
 * `label: value` or `label: value, target`; histograms and box plots take a
 * list of samples per line, `label: 12, 15, 9, 31`.
 *
 * Bar, column, line and area charts take several series the way a radar
 * does (below): an `axes:` line names the categories. `stack` piles the
 * series of a bar, column or area chart on top of each other. A heatmap
 * reads the same lines as rows of cells, and a scatter chart takes `label:
 * x, y` or `label: x, y, size` per point, with `axes: X, Y` naming its axes.
 *
 * A radar chart compares several series over several axes:
 *
 *   chart skills "Skills" [type: radar, max: 5] {
 *     axes: Speed, Power, Range, Control
 *     Alice [blue]: 4, 3, 5, 2
 *     Bob: 2, 5, 3, 4
 *   }
 *
 * `axes:` names the spokes clockwise from the top, and each series line gives
 * one value per axis. Header props `min`, `max` (default: the data rounded
 * up), `ticks` (rings, default 5), `grid: circle | polygon` and `legend:
 * right | bottom | none`.
 *
 * Draggable parts: the bottom right corner (`layout { traffic:size 80 40 }`)
 * makes the plot wider and taller. Every value but a pie's, a donut's, a
 * heatmap's or a waterfall total's has a handle too: `i2` for the second item
 * or point, `i2v3` for the third value of the second series. Dropped, it
 * writes the new value into the item's line.
 */
import type { YuhwaPlugin, PanelCtx, PanelHandle, PanelKind, Box, Point } from '../plugin.ts';
import { perPass, f, num, onlyColor, parseProps, splitTrailingProps, unquote } from '../plugin.ts';
import { chartParts, editChart, setValues } from './chart-edit.ts';
import { formatNumber, isComment, maxOf, minOf, paper, pick } from './shared.ts';
import {
  colorOf,
  columnFrame,
  drawLegend,
  gridLine,
  type Grip,
  gripId,
  itemWidths,
  type Label,
  labeler,
  LEGENDS,
  legendLayout,
  niceCeil,
  widest,
} from './chart/common.ts';
import { renderXy, xyGeometry, xyGrips } from './chart/xy.ts';
import {
  funnelGeometry,
  funnelGrips,
  pyramidGeometry,
  pyramidGrips,
  renderFunnel,
  renderPyramid,
  renderWaterfall,
  waterfallGeometry,
  waterfallGrips,
} from './chart/steps.ts';
import { heatmapGeometry, renderHeatmap } from './chart/heatmap.ts';
import { renderScatter, scatterGeometry, scatterGrips } from './chart/scatter.ts';
import { bulletGeometry, bulletGrips, gaugeGeometry, gaugeGrips, renderBullet, renderGauge } from './chart/gauge.ts';
import { boxplotGeometry, histogramGeometry, renderBoxplot, renderHistogram } from './chart/spread.ts';

export interface Item {
  label: string;
  value: number;
  tone?: string;
  /** the body line it was read from */
  line: number;
  /** a waterfall `label: =` line: the running total so far */
  total?: boolean;
}

/** a radar series: one value per axis */
export interface Series {
  label: string;
  tone?: string;
  values: number[];
  /** the body line it was read from */
  line: number;
}

/** the chart types that read one `label: number` line per item, unless given several series */
type PlainType = 'bar' | 'column' | 'line' | 'area' | 'pie' | 'donut' | 'funnel' | 'waterfall' | 'pyramid';
/** the chart types that read an `axes:` line and series lines */
type SeriesType =
  | 'radar'
  | 'heatmap'
  | 'scatter'
  | 'gauge'
  | 'bullet'
  | 'histogram'
  | 'boxplot'
  | 'bar'
  | 'column'
  | 'line'
  | 'area';

export interface PlainChart {
  type: PlainType;
  items: Item[];
}

/** a chart of series: a radar, a heatmap, a scatter chart, or bars, columns, lines or areas over categories */
export interface SeriesChart {
  type: SeriesType;
  items: Series[];
  /**
   * radar: axis labels, clockwise from the top; heatmap: the columns; scatter:
   * the x and y axis titles (or none); histogram and box plot: the value
   * axis' title (or none); gauge and bullet: none; otherwise the categories
   */
  axes: string[];
}

export type ChartData = PlainChart | SeriesChart;

type Warn = (i: number, msg: string) => void;

/** What one chart type does once parsed: sizes and draws itself. */
interface Drawer<C extends ChartData, G> {
  /** default: no items */
  isEmpty?(c: C): boolean;
  geometry(c: C, ctx: PanelCtx, fs: number, size: Point): G;
  render(c: C, box: Box, ctx: PanelCtx, g: G, label: Label): string;
  /** the handles that drag its values, from the chart's top left corner */
  grips?(c: C, g: G): Grip[];
}

/** what every chart type's geometry carries */
interface Geometry {
  fs: number;
  w: number;
  h: number;
}

/** what one chart type reads, and what its lines are called */
export interface ChartType {
  /**
   * plain: `label: number` lines; series: an `axes:` line and series lines;
   * xy: series when the body holds an `axes:` line or comma lists, else plain
   */
  reads: 'plain' | 'series' | 'xy';
  /** what the `axes:` line names, for messages */
  axes?: string;
  /** the fewest axes a chart of series needs */
  minAxes?: number;
  /**
   * when a series line's values are not one per axis: their field keys, how
   * many it needs, and whether an `axes:` line titles them
   */
  values?: { keys: string[]; min: number; titled?: boolean };
  /** a series line is a list of samples, any length; an `axes:` line titles their axis */
  samples?: boolean;
  /** what one series line is to the editor */
  part?: string;
  /** the header props it reads once it holds series (see PROP_WHERE) */
  props?: string[];
  /** whether `label: =` draws the running total */
  totals?: boolean;
  /** its drawer, whatever the body holds */
  draw?: Drawer<any, Geometry>;
  /** an xy type's drawer for one value per item; with series it draws as XY */
  plain?: Drawer<any, Geometry>;
}

const NUM = String.raw`-?\d+(?:\.\d+)?`;
/** a whole value as the item and series lines read it */
export const NUM_RE: RegExp = new RegExp(`^${NUM}$`);
export const SERIES_RE: RegExp = new RegExp(
  String.raw`^(.+?)(?:\s*\[([^\]]+)\])?\s*:\s*(${NUM}(?:\s*,\s*${NUM})*)\s*$`,
);
export const AXES_RE: RegExp = /^axes\s*:\s*(.*)$/i;
const GRIDS = ['circle', 'polygon'] as const;
export const ITEM_RE: RegExp = new RegExp(String.raw`^(.+?)(?:\s*\[([^\]]+)\])?\s*:\s*(=|${NUM})\s*%?$`);
export const HEAD_RE: RegExp = /^(\s*.+?)(?:\s*\[([^\]]*)\])?(\s*:.*)$/;
/** larger values would overflow sums and scaling to Infinity */
export const MAX_VALUE = 1e300;

/** whether a chart reads series lines over an `axes:` line */
export const isSeries = (c: ChartData): c is SeriesChart => 'axes' in c;

/** where each header prop that only some types read applies, for messages */
const PROP_WHERE: Record<string, string> = {
  min: 'radar, heatmap, gauge, bullet, histogram, box plot and multi-series charts',
  max: 'radar, heatmap, gauge, bullet, histogram, box plot and multi-series charts',
  ticks: 'radar, scatter, bullet, histogram, box plot and multi-series charts',
  grid: 'type: radar',
  legend: 'radar, histogram and multi-series charts',
  stack: 'multi-series bar, column and area charts',
  bins: 'type: histogram',
};

/** whether chart `c` reads header prop `key` (one of PROP_WHERE's) */
export function readsProp(c: ChartData, key: string): boolean {
  return isSeries(c) && !!CHART_TYPES[c.type].props?.includes(key);
}

export function parseChart(body: string[], props: Record<string, string>, warn: Warn): ChartData {
  const t = (props.type ?? 'bar') as ChartData['type'];
  if (!TYPES.includes(t)) {
    warn(-1, `chart: unknown type "${props.type}" (use ${TYPES.join(', ')})`);
  }
  const type = TYPES.includes(t) ? t : 'bar';
  const { reads } = CHART_TYPES[type];
  return reads === 'series' || (reads === 'xy' && hasSeries(body))
    ? parseSeries(body, type as SeriesType, warn)
    : parsePlain(body, type as PlainType, warn);
}

/** where header prop `key` applies, when it does nothing on chart `c` */
function applies(c: ChartData, key: string): string | undefined {
  return Object.hasOwn(PROP_WHERE, key) && !readsProp(c, key) ? PROP_WHERE[key] : undefined;
}

/** whether a bar, column, line or area body holds series: an `axes:` line or a comma list of values */
function hasSeries(body: string[]): boolean {
  return body.some((raw) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return false;
    }
    if (AXES_RE.test(line)) {
      return true;
    }
    const m = splitTrailingProps(line, onlyColor)[0].match(SERIES_RE);
    return !!m && m[3].includes(',');
  });
}

function parsePlain(body: string[], type: PlainType, warn: Warn): PlainChart {
  const items: Item[] = [];
  let run = 0;
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return;
    }
    const [core, tail] = splitTrailingProps(line, onlyColor);
    const m = core.match(ITEM_RE);
    const total = m?.[3] === '=';
    const value = total ? run : m ? Number(m[3]) : NaN;
    if (total && !CHART_TYPES[type].totals) {
      warn(i, `chart: "${line}" — "=" (the running total) only works in a waterfall chart`);
    } else if (m && !(Math.abs(value) <= MAX_VALUE)) {
      warn(i, `chart: "${m[3].slice(0, 24)}…" is too large a number`);
    } else if (m) {
      if (!total) {
        run += value;
      }
      items.push({
        label: unquote(m[1]),
        tone: tail.color ?? parseProps(m[2]).color,
        value,
        line: i,
        ...(total ? { total } : {}),
      });
    } else {
      warn(i, `chart: cannot read "${line}" (expected "label: number")`);
    }
  });
  return { type, items };
}

/** splits `a, "b, c", d` on commas outside quotes */
export function splitLabels(s: string): string[] {
  return [...s.matchAll(/\s*("(?:[^"\\]|\\.)*"|[^,]+)\s*(?:,|$)/g)].map((m) => unquote(m[1]));
}

function parseSeries(body: string[], type: SeriesType, warn: Warn): SeriesChart {
  const items: Series[] = [];
  let axes: string[] | undefined;
  const info = CHART_TYPES[type];
  const vals = info.values;
  const example = vals ? `${info.part}: ${[3, 4].slice(0, vals.min).join(', ')}` : 'series: 1, 2, 3';
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return;
    }
    const ax = line.match(AXES_RE);
    if (ax) {
      axes = splitLabels(ax[1]).filter(Boolean);
      return;
    }
    const [core, tail] = splitTrailingProps(line, onlyColor);
    const m = core.match(SERIES_RE);
    const values = m ? m[3].split(',').map(Number) : [];
    if (!m) {
      warn(i, `chart: cannot read "${line}" (expected "axes: a, b, c" or "${example}")`);
    } else if (values.some((v) => !(Math.abs(v) <= MAX_VALUE))) {
      warn(i, `chart: "${line.slice(0, 24)}…" has too large a number`);
    } else if (vals && values.length < vals.min) {
      warn(i, `chart: "${line}" needs ${vals.keys.slice(0, vals.min).join(' and ')} ("${example}")`);
    } else {
      if (vals && values.length > vals.keys.length) {
        warn(i, `chart: "${line}" has ${values.length} values; a ${info.part} takes ${vals.keys.join(', ')}`);
        values.length = vals.keys.length;
      }
      items.push({
        label: unquote(m[1]),
        tone: tail.color ?? parseProps(m[2]).color,
        values,
        line: i,
      });
    }
  });
  if (info.samples) {
    if (axes && axes.length > 1) {
      warn(-1, `chart: a ${type} chart's axes line titles its value axis, got ${axes.length} titles`);
    }
    return { type, items, axes: axes?.slice(0, 1) ?? [] };
  }
  if (vals && !vals.titled) {
    if (axes) {
      warn(-1, `chart: a ${type} chart takes no axes line`);
    }
    return { type, items, axes: [] };
  }
  if (vals) {
    // the axes only title the values it needs: all of them, or none
    if (axes && axes.length !== vals.min) {
      warn(
        -1,
        `chart: a ${type} chart's axes line titles ${vals.keys.slice(0, vals.min).join(' and ')}, got ${axes.length}`,
      );
    }
    return { type, items, axes: axes?.slice(0, vals.min) ?? [] };
  }
  const n =
    axes?.length ??
    maxOf(
      items.map((it) => it.values.length),
      0,
    );
  const what = info.axes;
  const least = info.minAxes ?? 1;
  if (!axes && items.length) {
    warn(-1, `chart: a ${type} chart needs an "axes: a, b, c" line naming its ${what}`);
  } else if (axes && axes.length < least) {
    warn(-1, `chart: a ${type} chart needs at least ${least} ${what}, got ${axes.length}`);
  }
  for (const it of items) {
    if (axes && it.values.length !== n) {
      warn(it.line, `chart: "${it.label}" has ${it.values.length} values for ${n} ${what}`);
    }
    it.values = Array.from({ length: n }, (_, j) => it.values[j] ?? 0);
  }
  return { type, items, axes: axes ?? Array.from({ length: n }, (_, j) => String(j + 1)) };
}

/** radar layout: centre, radius, scale and the legend's place */
function radarGeometry(c: SeriesChart, ctx: PanelCtx, fs: number, size: Point) {
  const { props } = ctx;
  const axes = c.axes;
  const r = Math.max(ctx.fs * 3, ctx.fs * 8 + Math.min(size.x, size.y) / 2);
  const aw = widest(ctx, axes, fs, 600);
  const padX = aw + fs * 0.9;
  const padY = fs * 1.7;
  const plotW = (r + padX) * 2;
  const plotH = (r + padY) * 2;
  const all = c.items.flatMap((it) => it.values);
  const lo = num(props.min) ?? minOf(all, 0);
  const dataMax = maxOf(all, lo);
  const hi0 = num(props.max) ?? lo + niceCeil(dataMax - lo);
  const hi = hi0 > lo ? hi0 : lo + 1;
  const ticks = Math.min(20, Math.max(1, Math.round(num(props.ticks) ?? 5) || 5));
  const lg = legendLayout(
    c.items.map((it) => it.label),
    ctx,
    fs,
    plotW,
    plotH,
    pick(props.legend, LEGENDS, 'right'),
  );
  const right = lg.legend === 'right';
  return {
    ...lg,
    unit: props.unit ?? '',
    r,
    cx: padX + r,
    cy: padY + r + (right ? Math.max(0, (lg.legendH - plotH) / 2) : 0),
    lo,
    hi,
    ticks,
    plotW,
    grid: pick(props.grid, GRIDS),
  };
}

interface PieGeometry extends Geometry {
  unit: string;
  lw: number;
  vw: number;
  total: number;
  r: number;
}

function pieGeometry(c: PlainChart, ctx: PanelCtx, fs: number, size: Point): PieGeometry {
  const { theme, measure, props } = ctx;
  const unit = props.unit ?? '';
  const { lw, vw } = itemWidths(ctx, c.items, fs, unit);
  const total = c.items.reduce((a, it) => a + Math.max(0, it.value), 0);
  const r = Math.max(ctx.fs * 2, ctx.fs * 5.2 + (size.x + size.y) / 4);
  // a % unit already is the share, so skip the extra percent column
  const pctW = unit === '%' ? -10 : measure('100%', fs, 400, theme.mono);
  return {
    fs,
    unit,
    lw,
    vw,
    total,
    r,
    w: r * 2 + 28 + fs * 1.6 + lw + 14 + vw + 10 + pctW,
    h: Math.max(r * 2, c.items.length * fs * 1.75),
  };
}

function arc(cx: number, cy: number, r: number, a0: number, a1: number, ir: number): string {
  const p = (r: number, a: number) => `${f(cx + r * Math.sin(a))},${f(cy - r * Math.cos(a))}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  if (a1 - a0 >= Math.PI * 2 - 1e-6) {
    // full circle: two halves
    const mid = a0 + Math.PI;
    return arc(cx, cy, r, a0, mid, ir) + arc(cx, cy, r, mid, a1, ir);
  }
  return ir
    ? `M${p(r, a0)}A${f(r)},${f(r)} 0 ${large} 1 ${p(r, a1)}L${p(ir, a1)}A${f(ir)},${f(ir)} 0 ${large} 0 ${p(ir, a0)}Z`
    : `M${f(cx)},${f(cy)}L${p(r, a0)}A${f(r)},${f(r)} 0 ${large} 1 ${p(r, a1)}Z`;
}

function renderPie(c: PlainChart, box: Box, ctx: PanelCtx, g: PieGeometry, label: Label): string {
  const T = ctx.theme;
  const { fs, unit } = g;
  const out: string[] = [];
  const cx = box.x + g.r;
  const cy = box.y + g.h / 2;
  const ir = c.type === 'donut' ? g.r * 0.6 : 0;
  const bg = paper(T);
  let a = 0;
  c.items.forEach((it, i) => {
    const v = Math.max(0, it.value);
    if (!v || !g.total) {
      return;
    }
    const a1 = a + (v / g.total) * Math.PI * 2;
    out.push(
      `<path d="${arc(cx, cy, g.r, a, a1, ir)}" fill="${colorOf(it, i, ctx, true)}" stroke="${bg}" stroke-width="2" stroke-linejoin="round"/>`,
    );
    a = a1;
  });
  if (ir) {
    out.push(label(cx, cy - fs * 0.45, formatNumber(g.total, { unit }), 'middle', T.node.text, 700, fs * 1.35));
    out.push(label(cx, cy + fs * 0.85, 'total', 'middle', T.node.sub, 400, fs * 0.85));
  }
  const lx = box.x + g.r * 2 + 28;
  const rows = c.items.length * fs * 1.75;
  let y = box.y + (g.h - rows) / 2 + fs * 0.875;
  c.items.forEach((it, i) => {
    out.push(
      `<rect x="${f(lx)}" y="${f(y - fs * 0.45)}" width="${f(fs * 0.9)}" height="${f(fs * 0.9)}" rx="2.5" fill="${colorOf(it, i, ctx, true)}"/>`,
    );
    out.push(label(lx + fs * 1.6, y, it.label));
    out.push(label(lx + fs * 1.6 + g.lw + 14 + g.vw, y, formatNumber(it.value, { unit }), 'end', T.node.text, 600));
    if (g.total && unit !== '%') {
      out.push(label(box.x + box.w, y, `${Math.round((Math.max(0, it.value) / g.total) * 100)}%`, 'end', T.node.sub));
    }
    y += fs * 1.75;
  });
  return out.join('');
}

/** the largest value a plain bar or column chart scales to: the data's, at least above zero */
const plainMax = (c: PlainChart) =>
  maxOf(
    c.items.map((it) => it.value),
    0,
  ) || 1;

interface BarGeometry extends Geometry {
  unit: string;
  lw: number;
  max: number;
  barMax: number;
  pitch: number;
}

function barGeometry(c: PlainChart, ctx: PanelCtx, fs: number, size: Point): BarGeometry {
  const unit = ctx.props.unit ?? '';
  const { lw, vw } = itemWidths(ctx, c.items, fs, unit);
  const barMax = Math.max(ctx.fs * 3, ctx.fs * 14 + size.x);
  const pitch = Math.max(fs * 1.4, fs * 2 + size.y / Math.max(1, c.items.length));
  return {
    fs,
    unit,
    lw,
    max: plainMax(c),
    barMax,
    pitch,
    w: lw + 12 + barMax + 10 + vw,
    // the last bar's centre sits at (n-1)*pitch + 0.7fs; keep 0.7fs below it too
    h: (c.items.length - 1) * pitch + fs * 1.4,
  };
}

/** a bar's length: its share of the largest value, never quite nothing */
const barLen = (v: number, g: BarGeometry) => Math.max(2, (Math.max(0, v) / g.max) * g.barMax);

function renderBar(c: PlainChart, box: Box, ctx: PanelCtx, g: BarGeometry, label: Label): string {
  const T = ctx.theme;
  const { fs } = g;
  const out: string[] = [];
  const bx = box.x + g.lw + 12;
  c.items.forEach((it, i) => {
    const cy = box.y + i * g.pitch + fs * 0.7;
    out.push(label(bx - 12, cy, it.label, 'end', T.node.sub));
    out.push(
      `<rect x="${f(bx)}" y="${f(cy - fs * 0.55)}" width="${f(g.barMax)}" height="${f(fs * 1.1)}" rx="3" fill="${T.group.fill}"/>`,
    );
    out.push(
      `<rect x="${f(bx)}" y="${f(cy - fs * 0.55)}" width="${f(barLen(it.value, g))}" height="${f(fs * 1.1)}" rx="3" fill="${colorOf(it, i, ctx, false)}"/>`,
    );
    out.push(label(bx + g.barMax + 10, cy, formatNumber(it.value, { unit: g.unit }), 'start', T.node.text, 600));
  });
  return out.join('');
}

/** each bar's end drags its value along */
const barGrips = (c: PlainChart, g: BarGeometry): Grip[] =>
  c.items.map((it, k) => ({
    part: gripId(k),
    k,
    x: g.lw + 12 + barLen(it.value, g),
    y: k * g.pitch + g.fs * 0.7,
    axis: 'x',
    moves: [{ j: 0, ax: g.max / g.barMax, ay: 0, min: 0 }],
  }));

interface ColumnGeometry extends Geometry {
  unit: string;
  max: number;
  colW: number;
  plotH: number;
}

function columnGeometry(c: PlainChart, ctx: PanelCtx, fs: number, size: Point): ColumnGeometry {
  const unit = ctx.props.unit ?? '';
  const { lw, vw } = itemWidths(ctx, c.items, fs, unit);
  const { colW, plotH } = columnFrame(ctx, fs, size, c.items.length, lw, vw);
  return { fs, unit, max: plainMax(c), colW, plotH, w: colW * c.items.length, h: plotH + fs * 3.2 };
}

/** where a column chart puts item `i` with value `v`, from the chart's top left corner */
const columnAt = (g: ColumnGeometry, i: number, v: number): Point => ({
  x: g.colW * (i + 0.5),
  y: g.fs * 1.6 + g.plotH * (1 - Math.max(0, v) / g.max),
});

/** column, line and area charts of one value per item, over a shared x axis */
function renderColumns(c: PlainChart, box: Box, ctx: PanelCtx, g: ColumnGeometry, label: Label): string {
  const T = ctx.theme;
  const { fs, unit } = g;
  const out: string[] = [];
  const base = box.y + fs * 1.6 + g.plotH;
  const at = (i: number, v: number) => {
    const p = columnAt(g, i, v);
    return { x: box.x + p.x, y: box.y + p.y };
  };
  for (let k = 1; k <= 3; k++) {
    const y = base - (g.plotH * k) / 4;
    out.push(gridLine(T, box.x, y, box.x + box.w, y));
  }
  if (c.type === 'column') {
    const bw = Math.min(g.colW * 0.62, fs * 3.2);
    c.items.forEach((it, i) => {
      const { x, y } = at(i, it.value);
      out.push(
        `<rect x="${f(x - bw / 2)}" y="${f(y)}" width="${f(bw)}" height="${f(Math.max(2, base - y))}" rx="3" fill="${colorOf(it, i, ctx, false)}"/>`,
      );
      out.push(label(x, y - fs * 0.8, formatNumber(it.value, { unit }), 'middle', T.node.text, 600));
    });
  } else {
    const pts = c.items.map((it, i) => at(i, it.value));
    const path = pts.map((p) => `${f(p.x)},${f(p.y)}`).join('L');
    out.push(
      `<path d="M${f(pts[0].x)},${f(base)}L${path}L${f(pts.at(-1)!.x)},${f(base)}Z" fill="${T.accent}" opacity="${c.type === 'area' ? 0.3 : 0.12}"/>`,
    );
    out.push(
      `<path d="M${path}" fill="none" stroke="${T.accent}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`,
    );
    const bg = paper(T);
    c.items.forEach((it, i) => {
      const { x, y } = pts[i];
      out.push(
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(fs * 0.32)}" fill="${bg}" stroke="${colorOf(it, i, ctx, false)}" stroke-width="2"/>`,
      );
      out.push(label(x, y - fs * 0.95, formatNumber(it.value, { unit }), 'middle', T.node.text, 600));
    });
  }
  out.push(`<path d="M${f(box.x)},${f(base)}H${f(box.x + box.w)}" stroke="${T.node.stroke}" stroke-width="1"/>`);
  c.items.forEach((it, i) => out.push(label(at(i, 0).x, base + fs * 1.1, it.label, 'middle', T.node.sub)));
  return out.join('');
}

/** each column's top, or each point of a line or area, drags its value up and down */
const columnGrips = (c: PlainChart, g: ColumnGeometry): Grip[] =>
  c.items.map((it, k) => ({
    part: gripId(k),
    k,
    ...columnAt(g, k, it.value),
    axis: 'y',
    moves: [{ j: 0, ax: 0, ay: -g.max / g.plotH, min: 0 }],
  }));

/** the angle of radar spoke `j` of `n`, clockwise from the top */
const spoke = (n: number, j: number) => -Math.PI / 2 + (Math.PI * 2 * j) / Math.max(1, n);

type RadarGeometry = ReturnType<typeof radarGeometry>;

/** how far from the centre value `v` sits, held inside the web */
const reach = (g: RadarGeometry, v: number) => Math.min(1, Math.max(0, (v - g.lo) / (g.hi - g.lo))) * g.r;

/** each series' dot on each spoke drags its value in and out along the spoke */
function radarGrips(c: SeriesChart, g: RadarGeometry): Grip[] {
  const n = c.axes.length;
  const per = (g.hi - g.lo) / g.r;
  return c.items.flatMap((it, k) =>
    it.values.map((v, j): Grip => {
      const cos = Math.cos(spoke(n, j));
      const sin = Math.sin(spoke(n, j));
      return {
        part: gripId(k, j),
        k,
        x: g.cx + reach(g, v) * cos,
        y: g.cy + reach(g, v) * sin,
        axis: 'xy',
        moves: [{ j, ax: cos * per, ay: sin * per, min: g.lo }],
      };
    }),
  );
}

function renderRadar(
  c: SeriesChart,
  box: Box,
  ctx: PanelCtx,
  g: ReturnType<typeof radarGeometry>,
  label: Label,
): string {
  const T = ctx.theme;
  const { fs, r } = g;
  const axes = c.axes;
  const n = axes.length;
  const cx = box.x + g.cx;
  const cy = box.y + g.cy;
  const out: string[] = [];
  const angle = (j: number) => spoke(n, j);
  const at = (j: number, d: number): [number, number] => [cx + d * Math.cos(angle(j)), cy + d * Math.sin(angle(j))];
  const scale = (v: number) => reach(g, v);
  const ring = (d: number) =>
    g.grid === 'polygon' && n >= 3
      ? `<path d="M${axes.map((_, j) => at(j, d).map(f).join(',')).join('L')}Z"`
      : `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(d)}"`;
  const bg = paper(T);
  // grid lines in the muted text colour, faint, so they show on light and dark themes alike
  const grid = T.node.sub;
  out.push(`${ring(r)} fill="${T.group.fill}" stroke="${grid}" stroke-width="1.2" stroke-opacity="0.45"/>`);
  for (let k = 1; k < g.ticks; k++) {
    out.push(`${ring((r * k) / g.ticks)} fill="none" stroke="${grid}" stroke-width="1" stroke-opacity="0.25"/>`);
  }
  out.push(
    `<path d="${axes.map((_, j) => `M${f(cx)},${f(cy)}L${at(j, r).map(f).join(',')}`).join('')}" stroke="${grid}" stroke-width="1" stroke-opacity="0.3"/>`,
  );
  axes.forEach((a, j) => {
    const [x, y] = at(j, r + fs * 0.7);
    const cos = Math.cos(angle(j));
    const sin = Math.sin(angle(j));
    const anchor = Math.abs(cos) < 0.2 ? 'middle' : cos > 0 ? 'start' : 'end';
    out.push(label(x, y + sin * fs * 0.35, a, anchor, T.node.text, 600));
  });
  c.items.forEach((it, i) => {
    const color = colorOf(it, i, ctx, true);
    const pts = it.values.map((v, j) => at(j, scale(v)));
    if (!pts.length) {
      return;
    }
    out.push(
      `<path d="M${pts.map((p) => p.map(f).join(',')).join('L')}Z" fill="${color}" fill-opacity="0.16" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`,
    );
    for (const [x, y] of pts) {
      out.push(
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(fs * 0.24)}" fill="${color}" stroke="${bg}" stroke-width="1"/>`,
      );
    }
  });
  // tick values along the first spoke, over the series with a halo so dots do not hide them
  for (let k = 1; k <= g.ticks; k++) {
    const v = g.lo + ((g.hi - g.lo) * k) / g.ticks;
    out.push(
      label(
        cx + fs * 0.3,
        cy - (r * k) / g.ticks,
        formatNumber(v, { unit: g.unit }),
        'start',
        T.node.sub,
        400,
        fs * 0.75,
        `paint-order="stroke" stroke="${T.group.fill}" stroke-width="3" stroke-linejoin="round"`,
      ),
    );
  }
  out.push(drawLegend(c.items, box, ctx, g, label));
  return out.join('');
}

const PIE: Drawer<PlainChart, PieGeometry> = { geometry: pieGeometry, render: renderPie };

const BAR: Drawer<PlainChart, BarGeometry> = { geometry: barGeometry, render: renderBar, grips: barGrips };

const COLUMN: Drawer<PlainChart, ColumnGeometry> = {
  geometry: columnGeometry,
  render: renderColumns,
  grips: columnGrips,
};

const FUNNEL: Drawer<PlainChart, ReturnType<typeof funnelGeometry>> = {
  geometry: funnelGeometry,
  render: renderFunnel,
  grips: funnelGrips,
};

const WATERFALL: Drawer<PlainChart, ReturnType<typeof waterfallGeometry>> = {
  geometry: waterfallGeometry,
  render: renderWaterfall,
  grips: waterfallGrips,
};

const RADAR: Drawer<SeriesChart, ReturnType<typeof radarGeometry>> = {
  // axes alone still draw the empty web
  isEmpty: (c) => !c.items.length && !c.axes.length,
  geometry: radarGeometry,
  render: renderRadar,
  grips: radarGrips,
};

const XY: Drawer<SeriesChart, ReturnType<typeof xyGeometry>> = {
  isEmpty: (c) => !c.items.length || !c.axes.length,
  geometry: xyGeometry,
  render: renderXy,
  grips: xyGrips,
};

const HEATMAP: Drawer<SeriesChart, ReturnType<typeof heatmapGeometry>> = {
  isEmpty: (c) => !c.items.length || !c.axes.length,
  geometry: heatmapGeometry,
  render: renderHeatmap,
};

const SCATTER: Drawer<SeriesChart, ReturnType<typeof scatterGeometry>> = {
  geometry: scatterGeometry,
  render: renderScatter,
  grips: scatterGrips,
};

const PYRAMID: Drawer<PlainChart, ReturnType<typeof pyramidGeometry>> = {
  geometry: pyramidGeometry,
  render: renderPyramid,
  grips: pyramidGrips,
};

const GAUGE: Drawer<SeriesChart, ReturnType<typeof gaugeGeometry>> = {
  geometry: gaugeGeometry,
  render: renderGauge,
  grips: gaugeGrips,
};

const BULLET: Drawer<SeriesChart, ReturnType<typeof bulletGeometry>> = {
  geometry: bulletGeometry,
  render: renderBullet,
  grips: bulletGrips,
};

const HISTOGRAM: Drawer<SeriesChart, ReturnType<typeof histogramGeometry>> = {
  geometry: histogramGeometry,
  render: renderHistogram,
};

const BOXPLOT: Drawer<SeriesChart, ReturnType<typeof boxplotGeometry>> = {
  geometry: boxplotGeometry,
  render: renderBoxplot,
};

const PIE_TYPE: ChartType = { reads: 'plain', draw: PIE };
/** a value with an optional target: gauges and bullets */
const TARGETED = { keys: ['value', 'target'], min: 1 };
const XY_TYPE: ChartType = {
  reads: 'xy',
  axes: 'categories',
  minAxes: 1,
  part: 'series',
  props: ['min', 'max', 'ticks', 'legend', 'stack'],
};

export const CHART_TYPES: Record<PlainType | SeriesType, ChartType> = {
  bar: { ...XY_TYPE, plain: BAR },
  column: { ...XY_TYPE, plain: COLUMN },
  line: { ...XY_TYPE, props: ['min', 'max', 'ticks', 'legend'], plain: COLUMN },
  area: { ...XY_TYPE, plain: COLUMN },
  pie: PIE_TYPE,
  donut: PIE_TYPE,
  funnel: { reads: 'plain', draw: FUNNEL },
  waterfall: { reads: 'plain', totals: true, draw: WATERFALL },
  radar: {
    reads: 'series',
    axes: 'axes',
    minAxes: 3,
    part: 'series',
    props: ['min', 'max', 'ticks', 'grid', 'legend'],
    draw: RADAR,
  },
  heatmap: { reads: 'series', axes: 'columns', minAxes: 1, part: 'row', props: ['min', 'max'], draw: HEATMAP },
  scatter: {
    reads: 'series',
    part: 'point',
    values: { keys: ['x', 'y', 'size'], min: 2, titled: true },
    props: ['ticks'],
    draw: SCATTER,
  },
  gauge: { reads: 'series', part: 'gauge', values: TARGETED, props: ['min', 'max'], draw: GAUGE },
  bullet: { reads: 'series', part: 'measure', values: TARGETED, props: ['min', 'max', 'ticks'], draw: BULLET },
  histogram: {
    reads: 'series',
    part: 'series',
    samples: true,
    props: ['min', 'max', 'ticks', 'legend', 'bins'],
    draw: HISTOGRAM,
  },
  boxplot: { reads: 'series', part: 'series', samples: true, props: ['min', 'max', 'ticks'], draw: BOXPLOT },
  pyramid: { reads: 'plain', draw: PYRAMID },
};
const TYPES = Object.keys(CHART_TYPES) as (PlainType | SeriesType)[];

function kindOf(c: ChartData): Drawer<ChartData, Geometry> {
  const info = CHART_TYPES[c.type];
  return info.draw ?? (isSeries(c) ? XY : info.plain!);
}

/** whether chart `c` has nothing to draw */
const isEmpty = (c: ChartData): boolean => kindOf(c).isEmpty?.(c) ?? !c.items.length;

const sized = (c: ChartData, ctx: PanelCtx): Geometry =>
  kindOf(c).geometry(c, ctx, ctx.fs * 0.88, ctx.offsets.size ?? { x: 0, y: 0 });

/** the chart's geometry with the values as written, which the value handles start from */
const written = perPass(sized);

/** the chart's value handles */
const gripsOf = (c: ChartData, ctx: PanelCtx): Grip[] => kindOf(c).grips?.(c, written(c, ctx)) ?? [];

/** a one-axis handle's offset, a distance along its axis, as a point */
const screen = (axis: Grip['axis'], o: Point): Point =>
  axis === 'xy' ? o : axis === 'x' ? { x: o.x, y: 0 } : { x: 0, y: o.x };

/** `v` rounded to about the size of `per`, the value one pixel is worth */
function snapTo(v: number, per: number): number {
  const d = Math.min(4, Math.max(0, Math.floor(-Math.log10(per || 1))));
  return Number(v.toFixed(d));
}

/** an item's values after its handle `grip` moved by `o`; only the values the move changes differ */
function dragValues(values: number[], grip: Grip, o: Point): number[] {
  const p = screen(grip.axis, o);
  const out = [...values];
  for (const m of grip.moves) {
    const d = p.x * m.ax + p.y * m.ay;
    if (d && out[m.j] !== undefined) {
      out[m.j] = snapTo(Math.max(m.min ?? -Infinity, out[m.j] + d), Math.hypot(m.ax, m.ay));
    }
  }
  return out;
}

/** an item's values: a series' list, or a plain item's one */
const valuesOf = (it: ChartData['items'][number]): number[] => ('values' in it ? it.values : [it.value]);

/** the chart as the editor previews it: each dragged handle's values moved */
const shown = perPass((c: ChartData, ctx: PanelCtx): ChartData => {
  const moved = gripsOf(c, ctx).filter((g) => ctx.offsets[g.part]);
  if (!moved.length) {
    return c;
  }
  const items: ChartData['items'][number][] = c.items.map((it) => ({ ...it }));
  for (const g of moved) {
    const it = items[g.k];
    const vals = dragValues(valuesOf(it), g, ctx.offsets[g.part]);
    Object.assign(it, 'values' in it ? { values: vals } : { value: vals[0] });
  }
  return { ...c, items } as ChartData;
});

/** the geometry of the chart as shown */
const drawn = perPass(sized);
const geometry = (c: ChartData, ctx: PanelCtx): Geometry => {
  const s = shown(c, ctx);
  return s === c ? written(c, ctx) : drawn(s, ctx);
};

function renderChart(c: ChartData, box: Box, ctx: PanelCtx): string {
  if (isEmpty(c)) {
    return '';
  }
  const g = geometry(c, ctx);
  return kindOf(c).render(shown(c, ctx), box, ctx, g, labeler(ctx.theme, g.fs));
}

/** the handle of one value grip: where its value is now, and the line it writes when dropped */
function gripHandle(c: ChartData, box: Box, ctx: PanelCtx, g: Grip): PanelHandle {
  const it = c.items[g.k];
  const at = screen(g.axis, ctx.offsets[g.part] ?? { x: 0, y: 0 });
  const j = g.moves.length === 1 ? g.moves[0].j : -1;
  const name = isSeries(c) && j >= 0 ? c.axes[j] || (j > 0 && CHART_TYPES[c.type].values?.keys[j]) : '';
  const what = name ? `${it.label}, ${name}` : it.label;
  return {
    part: g.part,
    x: box.x + g.x + at.x,
    y: box.y + g.y + at.y,
    ...(g.axis === 'xy' ? {} : { axis: g.axis }),
    title: `${g.axis === 'xy' ? 'move' : 'set'} ${what}`,
    editPosition: (body, o) => setValues(body, c, g.k, dragValues(valuesOf(it), g, o)),
  };
}

export const chartKind: PanelKind<ChartData> = {
  name: 'chart',
  aliases: { pie: '[type: pie]', donut: '[type: donut]', bar: '', line: '[type: line]', xychart: '' },
  guide:
    "`label [color]: number` per line; `unit` is appended to values. `type: radar` takes `axes: a, b, c` and one `series [color]: 1, 2, 3` line per series, a value per axis; `min`, `max`, `ticks`, `grid` and `legend` shape it. Bar, column, line and area charts read series the same way, side by side or piled up with `stack`. `type: heatmap` reads rows of cells under `axes:` columns; `type: scatter` takes `point: x, y` or `point: x, y, size` and an optional `axes: X, Y`. `type: funnel` narrows stage by stage; `type: pyramid` stacks levels from the top, each as tall as its share; `type: waterfall` adds each value to a running total, and `label: =` draws the total so far. `type: gauge` (a dial each) and `type: bullet` (a bar on bands each) take `label: value` or `label: value, target` on a `min`..`max` scale. `type: histogram` counts each line's samples, `label: 12, 15, 9, 31`, into `bins`; `type: boxplot` draws each line's samples as a box (quartiles), whiskers and outliers.",
  layoutParts:
    '`size DX DY` grows the plot; `i2 D` (one axis) or `i2 DX DY` (a scatter point) and `i2v3 D` (a series value) drag a value, written into its line when dropped',
  syntax: `chart id "Title" [type: ${TYPES.join('|')}, unit: %] { label: 42 }`,
  parse: parseChart,
  measure(c, ctx) {
    if (isEmpty(c)) {
      return { w: 0, h: 0 };
    }
    const g = geometry(c, ctx);
    return { w: g.w, h: g.h };
  },
  render: renderChart,
  applies,
  options: {
    type: [...TYPES],
    unit: 'text',
    min: 'number',
    max: 'number',
    ticks: 'number',
    grid: [...GRIDS],
    legend: [...LEGENDS],
    stack: 'flag',
    bins: 'number',
  },
  help: {
    type: 'the kind of chart',
    unit: 'appended to every value; a currency sign ($, €, £) goes in front',
    min: 'radar, heatmap, gauge, bullet, histogram, box plot and series charts: the low end of the scale (radar: the value at the centre)',
    max: 'radar, heatmap, gauge, bullet, histogram, box plot and series charts: the high end of the scale (default: the data, rounded up)',
    ticks:
      'radar: how many grid rings (default 5); scatter, bullet, histogram, box plot and series charts: about how many axis steps (default 5)',
    grid: 'radar: circle or polygon rings',
    legend: 'radar, histogram and series charts: where the series legend goes',
    bins: 'histogram: about how many bars the samples are counted into (default: from the sample count)',
    stack: 'series bar, column and area charts: pile the series on top of each other',
  },
  parts: chartParts,
  editPart: editChart,
  adds: 'item',
  handles(c, box, ctx) {
    if (isEmpty(c)) {
      return [];
    }
    const g = geometry(c, ctx);
    return [
      ...gripsOf(c, ctx).map((grip) => gripHandle(c, box, ctx, grip)),
      { part: 'size', x: box.x + g.w, y: box.y + g.h, title: 'resize chart' },
    ];
  },
};

export const chart: YuhwaPlugin = {
  name: 'chart',
  panels: [chartKind],
};
