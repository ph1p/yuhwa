/**
 * Charts as a panel:
 *
 *   chart traffic "Traffic by region" {
 *     type: donut
 *     unit: %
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
 *   chart skills "Skills" {
 *     type: radar
 *     max: 5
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
 * Draggable parts: the bottom right corner (`layout { traffic size by 80 40 }`)
 * makes the plot wider and taller. Every value but a pie's, a donut's, a
 * heatmap's or a waterfall total's has a handle too: `i2` for the second item
 * or point, `i2v3` for the third value of the second series. Dropped, it
 * writes the new value into the item's line.
 */
import type { YuhwaPlugin, PanelCtx, PanelHandle, PanelKind, Box, Point } from '../plugin.ts';
import { perPass, f, num, onlyColor, parseProps, splitTrailingProps, unquote } from '../plugin.ts';
import { chartParts, editChart, setValues } from './chart-edit.ts';
import { formatNumber, isComment, maxOf, paper, pick, splitList } from './shared.ts';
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
  valueRange,
  widest,
} from './chart/common.ts';
import { renderXy, xyGeometry, xyGrips } from './chart/xy.ts';
import { FUNNEL, PYRAMID, WATERFALL } from './chart/steps.ts';
import { heatmapGeometry, renderHeatmap } from './chart/heatmap.ts';
import { renderScatter, scatterGeometry, scatterGrips } from './chart/scatter.ts';
import { BULLET, GAUGE } from './chart/gauge.ts';
import { BOXPLOT, HISTOGRAM } from './chart/spread.ts';
import { chartText } from './chart/text.ts';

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

type Warn = (line: number, message: string) => void;

/** What one chart type does once parsed: sizes and draws itself. */
export interface Drawer<C extends ChartData, G> {
  /** default: no items */
  isEmpty?(chart: C): boolean;
  geometry(chart: C, ctx: PanelCtx, fs: number, size: Point): G;
  render(chart: C, box: Box, ctx: PanelCtx, geometry: G, label: Label): string;
  /** the handles that drag its values, from the chart's top left corner */
  grips?(chart: C, geometry: G): Grip[];
  /**
   * handles that change how it draws rather than its values, from the chart's
   * top left corner; their offsets stay in the layout block, like `size`,
   * unless they write header props (`editProps`)
   */
  shapers?(chart: C, geometry: G): PanelHandle[];
}

/** what every chart type's geometry carries */
export interface Geometry {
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
   * what a series chart's `axes:` line means: the categories, one value per
   * axis on every series line (the default); titles for the value axes, one
   * per value `values` needs, or one for a list of samples of any length; or
   * nothing, as the chart takes none
   */
  axesRole?: 'categories' | 'title' | 'none';
  /** when a series line's values are not one per axis: their field keys and how many it needs */
  values?: { keys: string[]; min: number };
  /** a new series line's values (default: a zero per value it needs, or per axis) */
  fresh?: number[];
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
export const isSeries = (chart: ChartData): chart is SeriesChart => 'axes' in chart;

/** whether `chart` reads header prop `key` (one of PROP_WHERE's) */
export function readsProp(chart: ChartData, key: string): boolean {
  return isSeries(chart) && !!CHART_TYPES[chart.type].props?.includes(key);
}

export function parseChart(body: string[], props: Record<string, string>, warn: Warn): ChartData {
  const requested = (props.type ?? 'bar') as ChartData['type'];
  if (!TYPES.includes(requested)) {
    warn(-1, `chart: unknown type "${props.type}" (use ${TYPES.join(', ')})`);
  }
  const type = TYPES.includes(requested) ? requested : 'bar';
  const { reads } = CHART_TYPES[type];
  return reads === 'series' || (reads === 'xy' && hasSeries(body))
    ? parseSeries(body, type as SeriesType, warn)
    : parsePlain(body, type as PlainType, warn);
}

/** where header prop `key` applies, when it does nothing on `chart` */
function applies(chart: ChartData, key: string) {
  return Object.hasOwn(PROP_WHERE, key) && !readsProp(chart, key) ? PROP_WHERE[key] : undefined;
}

/** whether a bar, column, line or area body holds series: an `axes:` line or a comma list of values */
function hasSeries(body: string[]) {
  return body.some((raw) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return false;
    }
    if (AXES_RE.test(line)) {
      return true;
    }
    const match = splitTrailingProps(line, onlyColor)[0].match(SERIES_RE);
    return !!match && match[3].includes(',');
  });
}

function parsePlain(body: string[], type: PlainType, warn: Warn): PlainChart {
  const items: Item[] = [];
  let run = 0;
  body.forEach((raw, lineIndex) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return;
    }
    const [core, tail] = splitTrailingProps(line, onlyColor);
    const match = core.match(ITEM_RE);
    const total = match?.[3] === '=';
    const value = total ? run : match ? Number(match[3]) : NaN;
    if (total && !CHART_TYPES[type].totals) {
      warn(lineIndex, `chart: "${line}" — "=" (the running total) only works in a waterfall chart`);
    } else if (match && !(Math.abs(value) <= MAX_VALUE)) {
      warn(lineIndex, `chart: "${match[3].slice(0, 24)}…" is too large a number`);
    } else if (match) {
      if (!total) {
        run += value;
      }
      items.push({
        label: unquote(match[1]),
        tone: tail.color ?? parseProps(match[2]).color,
        value,
        line: lineIndex,
        ...(total ? { total } : {}),
      });
    } else {
      warn(lineIndex, `chart: cannot read "${line}" (expected "label: number")`);
    }
  });
  return { type, items };
}

function parseSeries(body: string[], type: SeriesType, warn: Warn): SeriesChart {
  const items: Series[] = [];
  let axes: string[] | undefined;
  const info = CHART_TYPES[type];
  const valueSpec = info.values;
  const example = valueSpec ? `${info.part}: ${[3, 4].slice(0, valueSpec.min).join(', ')}` : 'series: 1, 2, 3';
  body.forEach((raw, lineIndex) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return;
    }
    const axesMatch = line.match(AXES_RE);
    if (axesMatch) {
      axes = splitList(axesMatch[1]);
      return;
    }
    const [core, tail] = splitTrailingProps(line, onlyColor);
    const match = core.match(SERIES_RE);
    const values = match ? match[3].split(',').map(Number) : [];
    if (!match) {
      warn(lineIndex, `chart: cannot read "${line}" (expected "axes: a, b, c" or "${example}")`);
    } else if (values.some((value) => !(Math.abs(value) <= MAX_VALUE))) {
      warn(lineIndex, `chart: "${line.slice(0, 24)}…" has too large a number`);
    } else if (valueSpec && values.length < valueSpec.min) {
      warn(lineIndex, `chart: "${line}" needs ${valueSpec.keys.slice(0, valueSpec.min).join(' and ')} ("${example}")`);
    } else {
      if (valueSpec && values.length > valueSpec.keys.length) {
        warn(
          lineIndex,
          `chart: "${line}" has ${values.length} values; a ${info.part} takes ${valueSpec.keys.join(', ')}`,
        );
        values.length = valueSpec.keys.length;
      }
      items.push({
        label: unquote(match[1]),
        tone: tail.color ?? parseProps(match[2]).color,
        values,
        line: lineIndex,
      });
    }
  });
  const role = info.axesRole ?? 'categories';
  if (role === 'none') {
    if (axes) {
      warn(-1, `chart: a ${type} chart takes no axes line`);
    }
    return { type, items, axes: [] };
  }
  if (role === 'title') {
    // the axes title the values a line needs, or a list of samples' one axis: all of them, or none
    const want = valueSpec?.min ?? 1;
    if (axes?.length && axes.length !== want) {
      const what = valueSpec ? valueSpec.keys.slice(0, want).join(' and ') : 'its value axis';
      warn(-1, `chart: a ${type} chart's axes line titles ${what}, got ${axes.length}`);
    }
    return { type, items, axes: axes?.slice(0, want) ?? [] };
  }
  const count =
    axes?.length ??
    maxOf(
      items.map((item) => item.values.length),
      0,
    );
  const what = info.axes;
  const least = info.minAxes ?? 1;
  if (!axes && items.length) {
    warn(-1, `chart: a ${type} chart needs an "axes: a, b, c" line naming its ${what}`);
  } else if (axes && axes.length < least) {
    warn(-1, `chart: a ${type} chart needs at least ${least} ${what}, got ${axes.length}`);
  }
  for (const item of items) {
    if (axes && item.values.length !== count) {
      warn(item.line, `chart: "${item.label}" has ${item.values.length} values for ${count} ${what}`);
    }
    item.values = Array.from({ length: count }, (_, position) => item.values[position] ?? 0);
  }
  return { type, items, axes: axes ?? Array.from({ length: count }, (_, position) => String(position + 1)) };
}

/** radar layout: centre, radius, scale and the legend's place */
function radarGeometry(chart: SeriesChart, ctx: PanelCtx, fs: number, size: Point) {
  const { props } = ctx;
  const axes = chart.axes;
  const radius = Math.max(ctx.fs * 3, ctx.fs * 8 + Math.min(size.x, size.y) / 2);
  const axisWidth = widest(ctx, axes, fs, 600);
  const padX = axisWidth + fs * 0.9;
  const padY = fs * 1.7;
  const plotW = (radius + padX) * 2;
  const plotH = (radius + padY) * 2;
  const [lo, hi] = valueRange(
    chart.items.flatMap((item) => item.values),
    props,
    { zero: true, nice: 'span' },
  );
  const ticks = Math.min(20, Math.max(1, Math.round(num(props.ticks) ?? 5) || 5));
  const legendBox = legendLayout(
    chart.items.map((item) => item.label),
    ctx,
    fs,
    plotW,
    plotH,
    pick(props.legend, LEGENDS, 'right'),
  );
  const right = legendBox.legend === 'right';
  return {
    ...legendBox,
    unit: props.unit ?? '',
    r: radius,
    cx: padX + radius,
    cy: padY + radius + (right ? Math.max(0, (legendBox.legendH - plotH) / 2) : 0),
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

function pieGeometry(chart: PlainChart, ctx: PanelCtx, fs: number, size: Point): PieGeometry {
  const { theme, measure, props } = ctx;
  const unit = props.unit ?? '';
  const { lw, vw } = itemWidths(ctx, chart.items, fs, unit);
  const total = chart.items.reduce((sum, item) => sum + Math.max(0, item.value), 0);
  const radius = Math.max(ctx.fs * 2, ctx.fs * 5.2 + (size.x + size.y) / 4);
  // a % unit already is the share, so skip the extra percent column
  const pctW = unit === '%' ? -10 : measure('100%', fs, 400, theme.mono);
  return {
    fs,
    unit,
    lw,
    vw,
    total,
    r: radius,
    w: radius * 2 + 28 + fs * 1.6 + lw + 14 + vw + 10 + pctW,
    h: Math.max(radius * 2, chart.items.length * fs * 1.75),
  };
}

function arc(cx: number, cy: number, radius: number, start: number, end: number, innerRadius: number): string {
  const at = (distance: number, angle: number) =>
    `${f(cx + distance * Math.sin(angle))},${f(cy - distance * Math.cos(angle))}`;
  const large = end - start > Math.PI ? 1 : 0;
  if (end - start >= Math.PI * 2 - 1e-6) {
    // full circle: two halves
    const mid = start + Math.PI;
    return arc(cx, cy, radius, start, mid, innerRadius) + arc(cx, cy, radius, mid, end, innerRadius);
  }
  return innerRadius
    ? `M${at(radius, start)}A${f(radius)},${f(radius)} 0 ${large} 1 ${at(radius, end)}L${at(innerRadius, end)}A${f(innerRadius)},${f(innerRadius)} 0 ${large} 0 ${at(innerRadius, start)}Z`
    : `M${f(cx)},${f(cy)}L${at(radius, start)}A${f(radius)},${f(radius)} 0 ${large} 1 ${at(radius, end)}Z`;
}

function renderPie(chart: PlainChart, box: Box, ctx: PanelCtx, geometry: PieGeometry, label: Label) {
  const theme = ctx.theme;
  const { fs, unit } = geometry;
  const out: string[] = [];
  const cx = box.x + geometry.r;
  const cy = box.y + geometry.h / 2;
  const innerRadius = chart.type === 'donut' ? geometry.r * 0.6 : 0;
  const background = paper(theme);
  let angle = 0;
  chart.items.forEach((item, index) => {
    const value = Math.max(0, item.value);
    if (!value || !geometry.total) {
      return;
    }
    const next = angle + (value / geometry.total) * Math.PI * 2;
    out.push(
      `<path d="${arc(cx, cy, geometry.r, angle, next, innerRadius)}" fill="${colorOf(item, index, ctx, true)}" stroke="${background}" stroke-width="2" stroke-linejoin="round"/>`,
    );
    angle = next;
  });
  if (innerRadius) {
    out.push(
      label(cx, cy - fs * 0.45, formatNumber(geometry.total, { unit }), 'middle', theme.node.text, 700, fs * 1.35),
    );
    out.push(label(cx, cy + fs * 0.85, 'total', 'middle', theme.node.sub, 400, fs * 0.85));
  }
  const legendX = box.x + geometry.r * 2 + 28;
  const rowsHeight = chart.items.length * fs * 1.75;
  let y = box.y + (geometry.h - rowsHeight) / 2 + fs * 0.875;
  chart.items.forEach((item, index) => {
    out.push(
      `<rect x="${f(legendX)}" y="${f(y - fs * 0.45)}" width="${f(fs * 0.9)}" height="${f(fs * 0.9)}" rx="2.5" fill="${colorOf(item, index, ctx, true)}"/>`,
    );
    out.push(label(legendX + fs * 1.6, y, item.label));
    out.push(
      label(
        legendX + fs * 1.6 + geometry.lw + 14 + geometry.vw,
        y,
        formatNumber(item.value, { unit }),
        'end',
        theme.node.text,
        600,
      ),
    );
    if (geometry.total && unit !== '%') {
      out.push(
        label(
          box.x + box.w,
          y,
          `${Math.round((Math.max(0, item.value) / geometry.total) * 100)}%`,
          'end',
          theme.node.sub,
        ),
      );
    }
    y += fs * 1.75;
  });
  return out.join('');
}

/** the largest value a plain bar or column chart scales to: the data's, at least above zero */
const plainMax = (chart: PlainChart) =>
  maxOf(
    chart.items.map((item) => item.value),
    0,
  ) || 1;

interface BarGeometry extends Geometry {
  unit: string;
  lw: number;
  max: number;
  barMax: number;
  pitch: number;
}

function barGeometry(chart: PlainChart, ctx: PanelCtx, fs: number, size: Point): BarGeometry {
  const unit = ctx.props.unit ?? '';
  const { lw, vw } = itemWidths(ctx, chart.items, fs, unit);
  const barMax = Math.max(ctx.fs * 3, ctx.fs * 14 + size.x);
  const pitch = Math.max(fs * 1.4, fs * 2 + size.y / Math.max(1, chart.items.length));
  return {
    fs,
    unit,
    lw,
    max: plainMax(chart),
    barMax,
    pitch,
    w: lw + 12 + barMax + 10 + vw,
    // the last bar's centre sits at (n-1)*pitch + 0.7fs; keep 0.7fs below it too
    h: (chart.items.length - 1) * pitch + fs * 1.4,
  };
}

/** a bar's length: its share of the largest value, never quite nothing */
const barLen = (value: number, geometry: BarGeometry) =>
  Math.max(2, (Math.max(0, value) / geometry.max) * geometry.barMax);

function renderBar(chart: PlainChart, box: Box, ctx: PanelCtx, geometry: BarGeometry, label: Label) {
  const theme = ctx.theme;
  const { fs } = geometry;
  const out: string[] = [];
  const barX = box.x + geometry.lw + 12;
  chart.items.forEach((item, index) => {
    const cy = box.y + index * geometry.pitch + fs * 0.7;
    out.push(label(barX - 12, cy, item.label, 'end', theme.node.sub));
    out.push(
      `<rect x="${f(barX)}" y="${f(cy - fs * 0.55)}" width="${f(geometry.barMax)}" height="${f(fs * 1.1)}" rx="3" fill="${theme.group.fill}"/>`,
    );
    out.push(
      `<rect x="${f(barX)}" y="${f(cy - fs * 0.55)}" width="${f(barLen(item.value, geometry))}" height="${f(fs * 1.1)}" rx="3" fill="${colorOf(item, index, ctx, false)}"/>`,
    );
    out.push(
      label(
        barX + geometry.barMax + 10,
        cy,
        formatNumber(item.value, { unit: geometry.unit }),
        'start',
        theme.node.text,
        600,
      ),
    );
  });
  return out.join('');
}

/** each bar's end drags its value along */
const barGrips = (chart: PlainChart, geometry: BarGeometry): Grip[] =>
  chart.items.map((item, index) => ({
    part: gripId(index),
    k: index,
    x: geometry.lw + 12 + barLen(item.value, geometry),
    y: index * geometry.pitch + geometry.fs * 0.7,
    axis: 'x',
    moves: [{ j: 0, ax: geometry.max / geometry.barMax, ay: 0, min: 0 }],
  }));

interface ColumnGeometry extends Geometry {
  unit: string;
  max: number;
  colW: number;
  plotH: number;
}

function columnGeometry(chart: PlainChart, ctx: PanelCtx, fs: number, size: Point): ColumnGeometry {
  const unit = ctx.props.unit ?? '';
  const { lw, vw } = itemWidths(ctx, chart.items, fs, unit);
  const { colW, plotH } = columnFrame(ctx, fs, size, chart.items.length, lw, vw);
  return { fs, unit, max: plainMax(chart), colW, plotH, w: colW * chart.items.length, h: plotH + fs * 3.2 };
}

/** where a column chart puts item `index` with value `value`, from the chart's top left corner */
const columnAt = (geometry: ColumnGeometry, index: number, value: number): Point => ({
  x: geometry.colW * (index + 0.5),
  y: geometry.fs * 1.6 + geometry.plotH * (1 - Math.max(0, value) / geometry.max),
});

/** column, line and area charts of one value per item, over a shared x axis */
function renderColumns(chart: PlainChart, box: Box, ctx: PanelCtx, geometry: ColumnGeometry, label: Label) {
  const theme = ctx.theme;
  const { fs, unit } = geometry;
  const out: string[] = [];
  const base = box.y + fs * 1.6 + geometry.plotH;
  const at = (index: number, value: number) => {
    const point = columnAt(geometry, index, value);
    return { x: box.x + point.x, y: box.y + point.y };
  };
  for (let quarter = 1; quarter <= 3; quarter++) {
    const y = base - (geometry.plotH * quarter) / 4;
    out.push(gridLine(theme, box.x, y, box.x + box.w, y));
  }
  if (chart.type === 'column') {
    const barWidth = Math.min(geometry.colW * 0.62, fs * 3.2);
    chart.items.forEach((item, index) => {
      const { x, y } = at(index, item.value);
      out.push(
        `<rect x="${f(x - barWidth / 2)}" y="${f(y)}" width="${f(barWidth)}" height="${f(Math.max(2, base - y))}" rx="3" fill="${colorOf(item, index, ctx, false)}"/>`,
      );
      out.push(label(x, y - fs * 0.8, formatNumber(item.value, { unit }), 'middle', theme.node.text, 600));
    });
  } else {
    const points = chart.items.map((item, index) => at(index, item.value));
    const path = points.map((point) => `${f(point.x)},${f(point.y)}`).join('L');
    out.push(
      `<path d="M${f(points[0].x)},${f(base)}L${path}L${f(points.at(-1)!.x)},${f(base)}Z" fill="${theme.accent}" opacity="${chart.type === 'area' ? 0.3 : 0.12}"/>`,
    );
    out.push(
      `<path d="M${path}" fill="none" stroke="${theme.accent}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`,
    );
    const background = paper(theme);
    chart.items.forEach((item, index) => {
      const { x, y } = points[index];
      out.push(
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(fs * 0.32)}" fill="${background}" stroke="${colorOf(item, index, ctx, false)}" stroke-width="2"/>`,
      );
      out.push(label(x, y - fs * 0.95, formatNumber(item.value, { unit }), 'middle', theme.node.text, 600));
    });
  }
  out.push(`<path d="M${f(box.x)},${f(base)}H${f(box.x + box.w)}" stroke="${theme.node.stroke}" stroke-width="1"/>`);
  chart.items.forEach((item, index) =>
    out.push(label(at(index, 0).x, base + fs * 1.1, item.label, 'middle', theme.node.sub)),
  );
  return out.join('');
}

/** each column's top, or each point of a line or area, drags its value up and down */
const columnGrips = (chart: PlainChart, geometry: ColumnGeometry): Grip[] =>
  chart.items.map((item, index) => ({
    part: gripId(index),
    k: index,
    ...columnAt(geometry, index, item.value),
    axis: 'y',
    moves: [{ j: 0, ax: 0, ay: -geometry.max / geometry.plotH, min: 0 }],
  }));

/** the angle of radar spoke `axisIndex` of `count`, clockwise from the top */
const spoke = (count: number, axisIndex: number) => -Math.PI / 2 + (Math.PI * 2 * axisIndex) / Math.max(1, count);

type RadarGeometry = ReturnType<typeof radarGeometry>;

/** how far from the centre `value` sits, held inside the web */
const reach = (geometry: RadarGeometry, value: number) =>
  Math.min(1, Math.max(0, (value - geometry.lo) / (geometry.hi - geometry.lo))) * geometry.r;

/** each series' dot on each spoke drags its value in and out along the spoke */
function radarGrips(chart: SeriesChart, geometry: RadarGeometry) {
  const count = chart.axes.length;
  const perPixel = (geometry.hi - geometry.lo) / geometry.r;
  return chart.items.flatMap((item, index) =>
    item.values.map((value, axisIndex): Grip => {
      const cos = Math.cos(spoke(count, axisIndex));
      const sin = Math.sin(spoke(count, axisIndex));
      return {
        part: gripId(index, axisIndex),
        k: index,
        x: geometry.cx + reach(geometry, value) * cos,
        y: geometry.cy + reach(geometry, value) * sin,
        axis: 'xy',
        moves: [{ j: axisIndex, ax: cos * perPixel, ay: sin * perPixel, min: geometry.lo }],
      };
    }),
  );
}

function renderRadar(chart: SeriesChart, box: Box, ctx: PanelCtx, geometry: RadarGeometry, label: Label) {
  const theme = ctx.theme;
  const { fs, r: radius } = geometry;
  const axes = chart.axes;
  const count = axes.length;
  const cx = box.x + geometry.cx;
  const cy = box.y + geometry.cy;
  const out: string[] = [];
  const angle = (axisIndex: number) => spoke(count, axisIndex);
  const at = (axisIndex: number, distance: number): [number, number] => [
    cx + distance * Math.cos(angle(axisIndex)),
    cy + distance * Math.sin(angle(axisIndex)),
  ];
  const scale = (value: number) => reach(geometry, value);
  const ring = (distance: number) =>
    geometry.grid === 'polygon' && count >= 3
      ? `<path d="M${axes.map((_, axisIndex) => at(axisIndex, distance).map(f).join(',')).join('L')}Z"`
      : `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(distance)}"`;
  const background = paper(theme);
  // grid lines in the muted text color, faint, so they show on light and dark themes alike
  const grid = theme.node.sub;
  out.push(`${ring(radius)} fill="${theme.group.fill}" stroke="${grid}" stroke-width="1.2" stroke-opacity="0.45"/>`);
  for (let tick = 1; tick < geometry.ticks; tick++) {
    out.push(
      `${ring((radius * tick) / geometry.ticks)} fill="none" stroke="${grid}" stroke-width="1" stroke-opacity="0.25"/>`,
    );
  }
  out.push(
    `<path d="${axes.map((_, axisIndex) => `M${f(cx)},${f(cy)}L${at(axisIndex, radius).map(f).join(',')}`).join('')}" stroke="${grid}" stroke-width="1" stroke-opacity="0.3"/>`,
  );
  axes.forEach((axis, axisIndex) => {
    const [x, y] = at(axisIndex, radius + fs * 0.7);
    const cos = Math.cos(angle(axisIndex));
    const sin = Math.sin(angle(axisIndex));
    const anchor = Math.abs(cos) < 0.2 ? 'middle' : cos > 0 ? 'start' : 'end';
    out.push(label(x, y + sin * fs * 0.35, axis, anchor, theme.node.text, 600));
  });
  chart.items.forEach((item, index) => {
    const color = colorOf(item, index, ctx, true);
    const points = item.values.map((value, axisIndex) => at(axisIndex, scale(value)));
    if (!points.length) {
      return;
    }
    out.push(
      `<path d="M${points.map((point) => point.map(f).join(',')).join('L')}Z" fill="${color}" fill-opacity="0.16" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`,
    );
    for (const [x, y] of points) {
      out.push(
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(fs * 0.24)}" fill="${color}" stroke="${background}" stroke-width="1"/>`,
      );
    }
  });
  // tick values along the first spoke, over the series with a halo so dots do not hide them
  for (let tick = 1; tick <= geometry.ticks; tick++) {
    const value = geometry.lo + ((geometry.hi - geometry.lo) * tick) / geometry.ticks;
    out.push(
      label(
        cx + fs * 0.3,
        cy - (radius * tick) / geometry.ticks,
        formatNumber(value, { unit: geometry.unit }),
        'start',
        theme.node.sub,
        400,
        fs * 0.75,
        `paint-order="stroke" stroke="${theme.group.fill}" stroke-width="3" stroke-linejoin="round"`,
      ),
    );
  }
  out.push(drawLegend(chart.items, box, ctx, geometry, label));
  return out.join('');
}

const PIE: Drawer<PlainChart, PieGeometry> = { geometry: pieGeometry, render: renderPie };

const BAR: Drawer<PlainChart, BarGeometry> = { geometry: barGeometry, render: renderBar, grips: barGrips };

const COLUMN: Drawer<PlainChart, ColumnGeometry> = {
  geometry: columnGeometry,
  render: renderColumns,
  grips: columnGrips,
};

const RADAR: Drawer<SeriesChart, RadarGeometry> = {
  // axes alone still draw the empty web
  isEmpty: (chart) => !chart.items.length && !chart.axes.length,
  geometry: radarGeometry,
  render: renderRadar,
  grips: radarGrips,
};

const XY: Drawer<SeriesChart, ReturnType<typeof xyGeometry>> = {
  isEmpty: (chart) => !chart.items.length || !chart.axes.length,
  geometry: xyGeometry,
  render: renderXy,
  grips: xyGrips,
};

const HEATMAP: Drawer<SeriesChart, ReturnType<typeof heatmapGeometry>> = {
  isEmpty: (chart) => !chart.items.length || !chart.axes.length,
  geometry: heatmapGeometry,
  render: renderHeatmap,
};

const SCATTER: Drawer<SeriesChart, ReturnType<typeof scatterGeometry>> = {
  geometry: scatterGeometry,
  render: renderScatter,
  grips: scatterGrips,
};

const PIE_TYPE: ChartType = { reads: 'plain', draw: PIE };
/** a value with an optional target, and no axes: gauges and bullets */
const TARGETED: ChartType = { reads: 'series', axesRole: 'none', values: { keys: ['value', 'target'], min: 1 } };
/** a list of samples per line, its axis titled by the `axes:` line; a new one counts up, so it has a spread to draw */
const SAMPLES: ChartType = { reads: 'series', axesRole: 'title', part: 'series', fresh: [1, 2, 3] };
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
    axesRole: 'title',
    part: 'point',
    values: { keys: ['x', 'y', 'size'], min: 2 },
    props: ['ticks'],
    draw: SCATTER,
  },
  gauge: { ...TARGETED, part: 'gauge', props: ['min', 'max'], draw: GAUGE },
  bullet: { ...TARGETED, part: 'measure', props: ['min', 'max', 'ticks'], draw: BULLET },
  histogram: { ...SAMPLES, props: ['min', 'max', 'ticks', 'legend', 'bins'], draw: HISTOGRAM },
  boxplot: { ...SAMPLES, props: ['min', 'max', 'ticks'], draw: BOXPLOT },
  pyramid: { reads: 'plain', draw: PYRAMID },
};
const TYPES = Object.keys(CHART_TYPES) as (PlainType | SeriesType)[];

/** a chart type as messages name it */
const typeName = (type: string) => (type === 'boxplot' ? 'box plot' : type);

/** `a`, `a and b`, `a, b and c` */
const andList = (words: string[]) =>
  words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : (words[0] ?? '');

/**
 * the chart types that read header prop `key`, but those in `skip`, as
 * messages name them: `type: radar` for one, else `radar, histogram and
 * multi-series charts`
 */
function readers(key: string, skip: string[] = []) {
  const types = TYPES.filter((type) => CHART_TYPES[type].props?.includes(key) && !skip.includes(type));
  const own = types.filter((type) => CHART_TYPES[type].reads === 'series').map(typeName);
  const xy = types.filter((type) => CHART_TYPES[type].reads === 'xy');
  if (!xy.length) {
    return own.length === 1 ? `type: ${own[0]}` : andList(own);
  }
  // bar, column, line and area charts read these only once they hold series
  const every = xy.length === TYPES.filter((type) => CHART_TYPES[type].reads === 'xy').length;
  return andList([...own, `multi-series ${every ? '' : `${andList(xy)} `}charts`]);
}

/** where each header prop that only some types read applies, for messages */
const PROP_WHERE: Record<string, string> = Object.fromEntries(
  [...new Set(TYPES.flatMap((type) => CHART_TYPES[type].props ?? []))].map((key) => [key, readers(key)]),
);

/** the types that read header prop `key`, as its help starts */
const helpWhere = (key: string, skip?: string[]) => readers(key, skip).replace(/^type: /, '');

function kindOf(chart: ChartData): Drawer<ChartData, Geometry> {
  const info = CHART_TYPES[chart.type];
  return info.draw ?? (isSeries(chart) ? XY : info.plain!);
}

/** whether `chart` has nothing to draw */
const isEmpty = (chart: ChartData) => kindOf(chart).isEmpty?.(chart) ?? !chart.items.length;

const sized = (chart: ChartData, ctx: PanelCtx) =>
  kindOf(chart).geometry(chart, ctx, ctx.fs * 0.88, ctx.offsets.size ?? { x: 0, y: 0 });

/** the chart's geometry with the values as written, which the value handles start from */
const written = perPass(sized);

/** the chart's value handles */
const gripsOf = (chart: ChartData, ctx: PanelCtx) => kindOf(chart).grips?.(chart, written(chart, ctx)) ?? [];

/** a one-axis handle's offset, a distance along its axis, as a point */
const screen = (axis: Grip['axis'], offset: Point): Point =>
  axis === 'xy' ? offset : axis === 'x' ? { x: offset.x, y: 0 } : { x: 0, y: offset.x };

/** `value` rounded to about the size of `per`, the value one pixel is worth */
function snapTo(value: number, per: number) {
  const decimals = Math.min(4, Math.max(0, Math.floor(-Math.log10(per || 1))));
  return Number(value.toFixed(decimals));
}

/** how many decimals `value` is written with */
const places = (value: number) => Math.min(10, String(value).split('.')[1]?.length ?? 0);

/** `value` moved by `step`, written with as many decimals as either */
const shifted = (value: number, step: number) => Number((value + step).toFixed(Math.max(places(value), places(step))));

/** an item's values after its handle `grip` moved by `offset`; only the values the move changes differ */
function dragValues(values: number[], grip: Grip, offset: Point) {
  const point = screen(grip.axis, offset);
  const out = [...values];
  for (const move of grip.moves) {
    const delta = point.x * move.ax + point.y * move.ay;
    if (delta && out[move.j] !== undefined) {
      const per = Math.hypot(move.ax, move.ay);
      out[move.j] = grip.shift
        ? shifted(out[move.j], snapTo(delta, per))
        : snapTo(Math.max(move.min ?? -Infinity, out[move.j] + delta), per);
    }
  }
  return out;
}

/** an item's values: a series' list, or a plain item's one */
const valuesOf = (item: ChartData['items'][number]) => ('values' in item ? item.values : [item.value]);

/** the chart as the editor previews it: each dragged handle's values moved */
const shown = perPass((chart: ChartData, ctx: PanelCtx) => {
  const moved = gripsOf(chart, ctx).filter((grip) => ctx.offsets[grip.part]);
  if (!moved.length) {
    return chart;
  }
  const items: ChartData['items'][number][] = chart.items.map((item) => ({ ...item }));
  for (const grip of moved) {
    const item = items[grip.k];
    const values = dragValues(valuesOf(item), grip, ctx.offsets[grip.part]);
    Object.assign(item, 'values' in item ? { values } : { value: values[0] });
  }
  return { ...chart, items } as ChartData;
});

/** the geometry of the chart as shown */
const drawn = perPass(sized);
const geometryOf = (chart: ChartData, ctx: PanelCtx) => {
  const preview = shown(chart, ctx);
  return preview === chart ? written(chart, ctx) : drawn(preview, ctx);
};

function renderChart(chart: ChartData, box: Box, ctx: PanelCtx) {
  if (isEmpty(chart)) {
    return '';
  }
  const geometry = geometryOf(chart, ctx);
  return kindOf(chart).render(shown(chart, ctx), box, ctx, geometry, labeler(ctx.theme, geometry.fs));
}

/** the handle of one value grip: where its value is now, and the line it writes when dropped */
function gripHandle(chart: ChartData, box: Box, ctx: PanelCtx, grip: Grip): PanelHandle {
  const item = chart.items[grip.k];
  const offset = screen(grip.axis, ctx.offsets[grip.part] ?? { x: 0, y: 0 });
  const valueIndex = grip.moves.length === 1 && !grip.shift ? grip.moves[0].j : -1;
  const name =
    isSeries(chart) && valueIndex >= 0
      ? chart.axes[valueIndex] || (valueIndex > 0 && CHART_TYPES[chart.type].values?.keys[valueIndex])
      : '';
  const what = name ? `${item.label}, ${name}` : item.label;
  return {
    part: grip.part,
    x: box.x + grip.x + offset.x,
    y: box.y + grip.y + offset.y,
    ...(grip.axis === 'xy' ? {} : { axis: grip.axis }),
    title: `${grip.axis === 'xy' || grip.shift ? 'move' : 'set'} ${what}`,
    editPosition: (body, dragged) => setValues(body, chart, grip.k, dragValues(valuesOf(item), grip, dragged)),
  };
}

const CHART_EXAMPLE = `chart sales "Sales by region" {
  type: column
  unit: k
  legend: right

  axes: Q1, Q2, Q3, Q4
  North [#3b82f6]: 12, 15, 18, 21
  South: 8, 9, 14, 11
}`;

export const chartKind: PanelKind<ChartData> = {
  name: 'chart',
  title: 'Chart',
  description: 'Bar, line, pie, donut or radar chart from labeled values.',
  aliases: { pie: 'type: pie', donut: 'type: donut', bar: '', line: 'type: line', xychart: '' },
  guide:
    "`label [color]: number` per line; `unit` is appended to values. `type: radar` takes `axes: a, b, c` and one `series [color]: 1, 2, 3` line per series, a value per axis; `min`, `max`, `ticks`, `grid` and `legend` shape it. Bar, column, line and area charts read series the same way, side by side or piled up with `stack`. `type: heatmap` reads rows of cells under `axes:` columns; `type: scatter` takes `point: x, y` or `point: x, y, size` and an optional `axes: X, Y`. `type: funnel` narrows stage by stage; `type: pyramid` stacks levels from the top, each as tall as its share; `type: waterfall` adds each value to a running total, and `label: =` draws the total so far. `type: gauge` (a dial each) and `type: bullet` (a bar on bands each) take `label: value` or `label: value, target` on a `min`..`max` scale. `type: histogram` counts each line's samples, `label: 12, 15, 9, 31`, into `bins`; `type: boxplot` draws each line's samples as a box (quartiles), whiskers and outliers.",
  layoutParts:
    "`size DX DY` grows the plot; `i2 D` (one axis) or `i2 DX DY` (a scatter point) and `i2v3 D` (a series value) drag a value, written into its line when dropped (a box plot's `i2` moves all its samples); `bins D` widens a histogram's bins",
  syntax: `chart id "Title" { type: ${TYPES.join('|')}; unit: %; label: 42 }`,
  parse: parseChart,
  example: CHART_EXAMPLE,
  text: chartText,
  measure(chart, ctx) {
    if (isEmpty(chart)) {
      return { w: 0, h: 0 };
    }
    const geometry = geometryOf(chart, ctx);
    return { w: geometry.w, h: geometry.h };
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
    min: `${helpWhere('min')}: the low end of the scale (radar: the value at the centre)`,
    max: `${helpWhere('max')}: the high end of the scale (default: the data, rounded up)`,
    ticks: `radar: how many grid rings (default 5); ${helpWhere('ticks', ['radar'])}: about how many axis steps (default 5)`,
    grid: `${helpWhere('grid')}: circle or polygon rings`,
    legend: `${helpWhere('legend')}: where the series legend goes`,
    bins: `${helpWhere('bins')}: about how many bars the samples are counted into (default: from the sample count)`,
    stack: `${helpWhere('stack')}: pile the series on top of each other`,
  },
  parts: chartParts,
  editPart: editChart,
  adds: 'item',
  handles(chart, box, ctx) {
    if (isEmpty(chart)) {
      return [];
    }
    const geometry = geometryOf(chart, ctx);
    const shapers = kindOf(chart).shapers?.(chart, geometry) ?? [];
    return [
      ...gripsOf(chart, ctx).map((grip) => gripHandle(chart, box, ctx, grip)),
      ...shapers.map((handle) => ({ ...handle, x: box.x + handle.x, y: box.y + handle.y })),
      { part: 'size', x: box.x + geometry.w, y: box.y + geometry.h, title: 'resize chart' },
    ];
  },
};

export const chart: YuhwaPlugin = {
  name: 'chart',
  description: 'Adds the chart panel with bar, line, pie, donut and radar types.',
  panels: [chartKind],
};
