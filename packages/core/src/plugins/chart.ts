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
 * waterfall, radar, heatmap, scatter. `label [color]: value` per line. Pie,
 * donut and funnel slices cycle through tones unless given one. A waterfall
 * adds each value to a running total, and `label: =` draws that total.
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
 * Draggable part (`layout { traffic:size 80 40 }`): the bottom right corner
 * makes the plot wider and taller.
 */
import type { YuhwaPlugin, PanelCtx, PanelKind, Box, Point } from '../plugin.ts';
import { perPass, f, onlyColor, parseProps, splitTrailingProps, unquote } from '../plugin.ts';
import { chartParts, editChart } from './chart-edit.ts';
import { formatNumber, isComment, maxOf, minOf, pick } from './shared.ts';
import {
  colorOf,
  drawLegend,
  gridLine,
  type Label,
  labeler,
  LEGENDS,
  legendLayout,
  niceCeil,
  numProp,
  paper,
  widest,
} from './chart/common.ts';
import { renderXy, xyGeometry } from './chart/xy.ts';
import { funnelGeometry, renderFunnel, renderWaterfall, waterfallGeometry } from './chart/steps.ts';
import { heatmapGeometry, renderHeatmap } from './chart/heatmap.ts';
import { renderScatter, scatterGeometry } from './chart/scatter.ts';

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
type PlainType = 'bar' | 'column' | 'line' | 'area' | 'pie' | 'donut' | 'funnel' | 'waterfall';
/** the chart types that read an `axes:` line and series lines */
type SeriesType = 'radar' | 'heatmap' | 'scatter' | 'bar' | 'column' | 'line' | 'area';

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
   * the x and y axis titles (or none); otherwise the categories
   */
  axes: string[];
}

export type ChartData = PlainChart | SeriesChart;

type Warn = (i: number, msg: string) => void;

/** What one chart type does once parsed: sizes and draws itself. */
interface Drawer<C extends ChartData, G> {
  isEmpty(c: C): boolean;
  geometry(c: C, ctx: PanelCtx, fs: number, size: Point): G;
  render(c: C, box: Box, ctx: PanelCtx, g: G, label: Label): string;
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
  /** when a series line's values are not one per axis: their field keys, and how many it needs */
  values?: { keys: string[]; min: number };
  /** what one series line is to the editor */
  part?: string;
}

const PLAIN_TYPE: ChartType = { reads: 'plain' };
const XY_TYPE: ChartType = { reads: 'xy', axes: 'categories', minAxes: 1, part: 'series' };

export const CHART_TYPES: Record<PlainType | SeriesType, ChartType> = {
  bar: XY_TYPE,
  column: XY_TYPE,
  line: XY_TYPE,
  area: XY_TYPE,
  pie: PLAIN_TYPE,
  donut: PLAIN_TYPE,
  funnel: PLAIN_TYPE,
  waterfall: PLAIN_TYPE,
  radar: { reads: 'series', axes: 'axes', minAxes: 3, part: 'series' },
  heatmap: { reads: 'series', axes: 'columns', minAxes: 1, part: 'row' },
  scatter: { reads: 'series', axes: 'axes', minAxes: 0, part: 'point', values: { keys: ['x', 'y', 'size'], min: 2 } },
};
const TYPES = Object.keys(CHART_TYPES) as (PlainType | SeriesType)[];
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

const multi = (c: ChartData) => isSeries(c) && CHART_TYPES[c.type].reads === 'xy';

const SCALE: [string, (c: ChartData) => boolean] = [
  'radar, heatmap and multi-series charts',
  (c) => isSeries(c) && c.type !== 'scatter',
];

/** header props some chart types read: where each applies, and when */
const PROP_USE: Record<string, [string, (c: ChartData) => boolean]> = {
  min: SCALE,
  max: SCALE,
  ticks: ['radar, scatter and multi-series charts', (c) => isSeries(c) && c.type !== 'heatmap'],
  grid: ['type: radar', (c) => c.type === 'radar'],
  legend: ['radar and multi-series charts', (c) => c.type === 'radar' || multi(c)],
  stack: ['multi-series bar, column and area charts', (c) => multi(c) && c.type !== 'line'],
};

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
  const use = Object.hasOwn(PROP_USE, key) ? PROP_USE[key] : undefined;
  return use && !use[1](c) ? use[0] : undefined;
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
    if (total && type !== 'waterfall') {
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
  const example = vals ? `${info.part}: 3, 4` : 'series: 1, 2, 3';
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
  const lo = numProp(props.min) ?? minOf(all, 0);
  const dataMax = maxOf(all, lo);
  const hi0 = numProp(props.max) ?? lo + niceCeil(dataMax - lo);
  const hi = hi0 > lo ? hi0 : lo + 1;
  const ticks = Math.min(20, Math.max(1, Math.round(numProp(props.ticks) ?? 5) || 5));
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
    fs,
    unit: props.unit ?? '',
    plotH,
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

function plainGeometry(c: PlainChart, ctx: PanelCtx, fs: number, size: Point) {
  const { theme, measure, props } = ctx;
  const unit = props.unit ?? '';
  const lw = widest(
    ctx,
    c.items.map((it) => it.label),
    fs,
  );
  const vw = widest(
    ctx,
    c.items.map((it) => formatNumber(it.value, { unit })),
    fs,
    600,
  );
  const total = c.items.reduce((a, it) => a + Math.max(0, it.value), 0);
  const n = Math.max(1, c.items.length);
  const r = Math.max(ctx.fs * 2, ctx.fs * 5.2 + (size.x + size.y) / 4);
  // a % unit already is the share, so skip the extra percent column
  const pctW = unit === '%' ? -10 : measure('100%', fs, 400, theme.mono);
  switch (c.type) {
    case 'pie':
    case 'donut':
      return {
        fs,
        unit,
        lw,
        vw,
        total,
        r,
        colW: 0,
        plotH: 0,
        w: r * 2 + 28 + fs * 1.6 + lw + 14 + vw + 10 + pctW,
        h: Math.max(r * 2, c.items.length * fs * 1.75),
      };
    case 'bar': {
      const barMax = Math.max(ctx.fs * 3, ctx.fs * 14 + size.x);
      const pitch = Math.max(fs * 1.4, fs * 2 + size.y / n);
      return {
        fs,
        unit,
        lw,
        vw,
        total,
        r,
        colW: 0,
        plotH: 0,
        barMax,
        pitch,
        w: lw + 12 + barMax + 10 + vw,
        // the last bar's centre sits at (n-1)*pitch + 0.7fs; keep 0.7fs below it too
        h: (c.items.length - 1) * pitch + fs * 1.4,
      };
    }
    default: {
      const colW = Math.max(fs * 2.5, Math.max(fs * 3, lw + 12, vw + 12) + size.x / n);
      const plotH = Math.max(ctx.fs * 3, ctx.fs * 9 + size.y);
      return { fs, unit, lw, vw, total, r, colW, plotH, w: colW * c.items.length, h: plotH + fs * 3.2 };
    }
  }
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

function renderPlain(
  c: PlainChart,
  box: Box,
  ctx: PanelCtx,
  g: ReturnType<typeof plainGeometry>,
  label: Label,
): string {
  const T = ctx.theme;
  const { fs, unit } = g;
  const out: string[] = [];
  const max =
    maxOf(
      c.items.map((it) => it.value),
      0,
    ) || 1;

  if (c.type === 'pie' || c.type === 'donut') {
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

  if (c.type === 'bar') {
    const bx = box.x + g.lw + 12;
    const { barMax, pitch } = g as { barMax: number; pitch: number };
    c.items.forEach((it, i) => {
      const cy = box.y + i * pitch + fs * 0.7;
      const len = Math.max(2, (Math.max(0, it.value) / max) * barMax);
      out.push(label(bx - 12, cy, it.label, 'end', T.node.sub));
      out.push(
        `<rect x="${f(bx)}" y="${f(cy - fs * 0.55)}" width="${f(barMax)}" height="${f(fs * 1.1)}" rx="3" fill="${T.group.fill}"/>`,
      );
      out.push(
        `<rect x="${f(bx)}" y="${f(cy - fs * 0.55)}" width="${f(len)}" height="${f(fs * 1.1)}" rx="3" fill="${colorOf(it, i, ctx, false)}"/>`,
      );
      out.push(label(bx + barMax + 10, cy, formatNumber(it.value, { unit }), 'start', T.node.text, 600));
    });
    return out.join('');
  }

  // column, line and area share the x axis
  const base = box.y + fs * 1.6 + g.plotH;
  const xAt = (i: number) => box.x + g.colW * (i + 0.5);
  const yAt = (v: number) => base - (Math.max(0, v) / max) * g.plotH;
  for (let k = 1; k <= 3; k++) {
    const y = base - (g.plotH * k) / 4;
    out.push(gridLine(T, box.x, y, box.x + box.w, y));
  }
  if (c.type === 'column') {
    const bw = Math.min(g.colW * 0.62, fs * 3.2);
    c.items.forEach((it, i) => {
      const y = yAt(it.value);
      out.push(
        `<rect x="${f(xAt(i) - bw / 2)}" y="${f(y)}" width="${f(bw)}" height="${f(Math.max(2, base - y))}" rx="3" fill="${colorOf(it, i, ctx, false)}"/>`,
      );
      out.push(label(xAt(i), y - fs * 0.8, formatNumber(it.value, { unit }), 'middle', T.node.text, 600));
    });
  } else {
    const pts = c.items.map((it, i) => `${f(xAt(i))},${f(yAt(it.value))}`);
    out.push(
      `<path d="M${f(xAt(0))},${f(base)}L${pts.join('L')}L${f(xAt(c.items.length - 1))},${f(base)}Z" fill="${T.accent}" opacity="${c.type === 'area' ? 0.3 : 0.12}"/>`,
    );
    out.push(
      `<path d="M${pts.join('L')}" fill="none" stroke="${T.accent}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`,
    );
    c.items.forEach((it, i) => {
      const color = colorOf(it, i, ctx, false);
      out.push(
        `<circle cx="${f(xAt(i))}" cy="${f(yAt(it.value))}" r="${f(fs * 0.32)}" fill="${paper(T)}" stroke="${color}" stroke-width="2"/>`,
      );
      out.push(label(xAt(i), yAt(it.value) - fs * 0.95, formatNumber(it.value, { unit }), 'middle', T.node.text, 600));
    });
  }
  out.push(`<path d="M${f(box.x)},${f(base)}H${f(box.x + box.w)}" stroke="${T.node.stroke}" stroke-width="1"/>`);
  c.items.forEach((it, i) => out.push(label(xAt(i), base + fs * 1.1, it.label, 'middle', T.node.sub)));
  return out.join('');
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
  const angle = (j: number) => -Math.PI / 2 + (Math.PI * 2 * j) / Math.max(1, n);
  const at = (j: number, d: number): [number, number] => [cx + d * Math.cos(angle(j)), cy + d * Math.sin(angle(j))];
  const scale = (v: number) => Math.min(1, Math.max(0, (v - g.lo) / (g.hi - g.lo))) * r;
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
      ).replace(
        '<text ',
        `<text paint-order="stroke" stroke="${T.group.fill}" stroke-width="3" stroke-linejoin="round" `,
      ),
    );
  }
  out.push(drawLegend(c.items, box, ctx, g, g.plotW, g.plotH, fs, label));
  return out.join('');
}

const PLAIN: Drawer<PlainChart, ReturnType<typeof plainGeometry>> = {
  isEmpty: (c) => !c.items.length,
  geometry: plainGeometry,
  render: renderPlain,
};

const FUNNEL: Drawer<PlainChart, ReturnType<typeof funnelGeometry>> = {
  isEmpty: (c) => !c.items.length,
  geometry: funnelGeometry,
  render: renderFunnel,
};

const WATERFALL: Drawer<PlainChart, ReturnType<typeof waterfallGeometry>> = {
  isEmpty: (c) => !c.items.length,
  geometry: waterfallGeometry,
  render: renderWaterfall,
};

const RADAR: Drawer<SeriesChart, ReturnType<typeof radarGeometry>> = {
  // axes alone still draw the empty web
  isEmpty: (c) => !c.items.length && !c.axes.length,
  geometry: radarGeometry,
  render: renderRadar,
};

const XY: Drawer<SeriesChart, ReturnType<typeof xyGeometry>> = {
  isEmpty: (c) => !c.items.length || !c.axes.length,
  geometry: xyGeometry,
  render: renderXy,
};

const HEATMAP: Drawer<SeriesChart, ReturnType<typeof heatmapGeometry>> = {
  isEmpty: (c) => !c.items.length || !c.axes.length,
  geometry: heatmapGeometry,
  render: renderHeatmap,
};

const SCATTER: Drawer<SeriesChart, ReturnType<typeof scatterGeometry>> = {
  isEmpty: (c) => !c.items.length,
  geometry: scatterGeometry,
  render: renderScatter,
};

/** the drawer of each type that has its own; the rest are XY or PLAIN by shape */
const DRAWERS: Record<string, Drawer<any, Geometry>> = {
  radar: RADAR,
  heatmap: HEATMAP,
  scatter: SCATTER,
  funnel: FUNNEL,
  waterfall: WATERFALL,
};

const kindOf = (c: ChartData): Drawer<ChartData, Geometry> => DRAWERS[c.type] ?? (isSeries(c) ? XY : PLAIN);

const geometry = perPass((c: ChartData, ctx: PanelCtx) =>
  kindOf(c).geometry(c, ctx, ctx.fs * 0.88, ctx.offsets.size ?? { x: 0, y: 0 }),
);

function renderChart(c: ChartData, box: Box, ctx: PanelCtx): string {
  const kind = kindOf(c);
  if (kind.isEmpty(c)) {
    return '';
  }
  const g = geometry(c, ctx);
  return kind.render(c, box, ctx, g, labeler(ctx.theme, g.fs));
}

export const chartKind: PanelKind<ChartData> = {
  name: 'chart',
  aliases: { pie: '[type: pie]', donut: '[type: donut]', bar: '', line: '[type: line]', xychart: '' },
  guide:
    '`label [color]: number` per line; `unit` is appended to values. `type: radar` takes `axes: a, b, c` and one `series [color]: 1, 2, 3` line per series, a value per axis; `min`, `max`, `ticks`, `grid` and `legend` shape it. Bar, column, line and area charts read series the same way, side by side or piled up with `stack`. `type: heatmap` reads rows of cells under `axes:` columns; `type: scatter` takes `point: x, y` or `point: x, y, size` and an optional `axes: X, Y`. `type: funnel` narrows stage by stage; `type: waterfall` adds each value to a running total, and `label: =` draws the total so far.',
  layoutParts: '`size DX DY` grows the plot',
  syntax: `chart id "Title" [type: ${TYPES.join('|')}, unit: %] { label: 42 }`,
  parse: parseChart,
  measure(c, ctx) {
    if (kindOf(c).isEmpty(c)) {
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
  },
  help: {
    type: 'the kind of chart',
    unit: 'appended to every value; a currency sign ($, €, £) goes in front',
    min: 'radar, heatmap and series charts: the low end of the scale (radar: the value at the centre)',
    max: 'radar, heatmap and series charts: the high end of the scale (default: the data, rounded up)',
    ticks: 'radar: how many grid rings (default 5); scatter and series charts: about how many axis steps (default 5)',
    grid: 'radar: circle or polygon rings',
    legend: 'radar and series charts: where the series legend goes',
    stack: 'series bar, column and area charts: pile the series on top of each other',
  },
  parts: chartParts,
  editPart: editChart,
  adds: 'item',
  handles(c, box, ctx) {
    if (kindOf(c).isEmpty(c)) {
      return [];
    }
    const g = geometry(c, ctx);
    return [{ part: 'size', x: box.x + g.w, y: box.y + g.h, title: 'resize chart' }];
  },
};

export const chart: YuhwaPlugin = {
  name: 'chart',
  panels: [chartKind],
};
