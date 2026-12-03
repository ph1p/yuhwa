/**
 * Charts as a panel:
 *
 *   chart traffic "Traffic by region" [type: donut, unit: %] {
 *     EU: 46
 *     US [green]: 31
 *     APAC: 23
 *   }
 *
 * Types: bar (default, horizontal), column, line, pie, donut, radar. `label
 * [color]: value` per line. Pie and donut slices cycle through tones unless
 * given one.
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
import type { YuhwaPlugin, PanelCtx, PanelKind, Box, Point, Theme } from '../plugin.ts';
import {
  perPass,
  recolor,
  esc,
  f,
  inkColor,
  ramp,
  onlyColor,
  parseProps,
  setLineProp,
  splitTrailingProps,
  unquote,
} from '../plugin.ts';
import { seriesTone, formatNumber, isComment, maxOf, pick } from './shared.ts';

interface Item {
  label: string;
  value: number;
  tone?: string;
}

/** a radar series: one value per axis */
interface Series {
  label: string;
  tone?: string;
  values: number[];
  /** the body line it was read from */
  line: number;
}

interface PlainChart {
  type: 'bar' | 'column' | 'line' | 'pie' | 'donut';
  items: Item[];
}

interface RadarChart {
  type: 'radar';
  items: Series[];
  /** axis labels, clockwise from the top */
  axes: string[];
}

type ChartData = PlainChart | RadarChart;

type Warn = (i: number, msg: string) => void;
type Label = (
  x: number,
  y: number,
  s: string,
  anchor?: string,
  fill?: string,
  weight?: number,
  size?: number,
) => string;

/** What one chart type does once parsed: sizes and draws itself. */
interface ChartType<C extends ChartData, G> {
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

const TYPES = ['bar', 'column', 'line', 'pie', 'donut', 'radar'] as const;
const NUM = String.raw`-?\d+(?:\.\d+)?`;
const SERIES_RE = new RegExp(String.raw`^(.+?)(?:\s*\[([^\]]+)\])?\s*:\s*(${NUM}(?:\s*,\s*${NUM})*)\s*$`);
const AXES_RE = /^axes\s*:\s*(.*)$/i;
const GRIDS = ['circle', 'polygon'] as const;
const LEGENDS = ['right', 'bottom', 'none'] as const;
/** header props only `type: radar` reads */
const RADAR_PROPS = ['min', 'max', 'ticks', 'grid', 'legend'] as const;
const ITEM_RE = /^(.+?)(?:\s*\[([^\]]+)\])?\s*:\s*(-?\d+(?:\.\d+)?)\s*%?$/;
const HEAD_RE = /^(\s*.+?)(?:\s*\[([^\]]*)\])?(\s*:.*)$/;
/** larger values would overflow sums and scaling to Infinity */
const MAX_VALUE = 1e300;

function parseChart(body: string[], props: Record<string, string>, warn: Warn): ChartData {
  const t = (props.type ?? 'bar') as ChartData['type'];
  if (!TYPES.includes(t)) {
    warn(-1, `chart: unknown type "${props.type}" (use ${TYPES.join(', ')})`);
  }
  const type = TYPES.includes(t) ? t : 'bar';
  if (type === 'radar') {
    return parseRadar(body, warn);
  }
  for (const k of RADAR_PROPS) {
    if (props[k] !== undefined) {
      warn(-1, `chart: "${k}" only applies to type: radar`);
    }
  }
  return parsePlain(body, type, warn);
}

function parsePlain(body: string[], type: PlainChart['type'], warn: Warn): PlainChart {
  const items: Item[] = [];
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return;
    }
    const [core, tail] = splitTrailingProps(line, onlyColor);
    const m = core.match(ITEM_RE);
    const value = m ? Number(m[3]) : NaN;
    if (m && !(Math.abs(value) <= MAX_VALUE)) {
      warn(i, `chart: "${m[3].slice(0, 24)}…" is too large a number`);
    } else if (m) {
      items.push({
        label: unquote(m[1]),
        tone: tail.color ?? parseProps(m[2]).color,
        value,
      });
    } else {
      warn(i, `chart: cannot read "${line}" (expected "label: number")`);
    }
  });
  return { type, items };
}

/** splits `a, "b, c", d` on commas outside quotes */
function splitLabels(s: string): string[] {
  return [...s.matchAll(/\s*("(?:[^"\\]|\\.)*"|[^,]+)\s*(?:,|$)/g)].map((m) => unquote(m[1]));
}

function parseRadar(body: string[], warn: Warn): RadarChart {
  const items: Series[] = [];
  let axes: string[] | undefined;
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
      warn(i, `chart: cannot read "${line}" (expected "axes: a, b, c" or "series: 1, 2, 3")`);
    } else if (values.some((v) => !(Math.abs(v) <= MAX_VALUE))) {
      warn(i, `chart: "${line.slice(0, 24)}…" has too large a number`);
    } else {
      items.push({
        label: unquote(m[1]),
        tone: tail.color ?? parseProps(m[2]).color,
        values,
        line: i,
      });
    }
  });
  const n =
    axes?.length ??
    maxOf(
      items.map((it) => it.values.length),
      0,
    );
  if (!axes && items.length) {
    warn(-1, 'chart: a radar chart needs an "axes: a, b, c" line naming its axes');
  } else if (axes && axes.length < 3) {
    warn(-1, `chart: a radar chart needs at least 3 axes, got ${axes.length}`);
  }
  for (const it of items) {
    if (axes && it.values.length !== n) {
      warn(it.line, `chart: "${it.label}" has ${it.values.length} values for ${n} axes`);
    }
    it.values = Array.from({ length: n }, (_, j) => it.values[j] ?? 0);
  }
  return { type: 'radar', items, axes: axes ?? Array.from({ length: n }, (_, j) => String(j + 1)) };
}

/** the smallest round number (1, 2, 2.5 or 5 times a power of ten) at or above `v` */
function niceCeil(v: number): number {
  if (!(v > 0)) {
    return 1;
  }
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 2.5, 5, 10].find((k) => k * p >= v - 1e-9) ?? 10) * p;
}

function colorOf(it: { tone?: string }, i: number, ctx: PanelCtx, multi: boolean): string {
  if (it.tone) {
    return inkColor(it.tone, ctx.theme, ctx.theme.accent);
  }
  if (!multi) {
    return ctx.theme.accent;
  }
  return ramp(seriesTone(undefined, i), ctx.theme.dark ? 400 : 500)!;
}

/** radar layout: centre, radius, scale and the legend's place */
function radarGeometry(c: RadarChart, ctx: PanelCtx, fs: number, size: Point) {
  const { theme, measure, props } = ctx;
  const axes = c.axes;
  const r = Math.max(ctx.fs * 3, ctx.fs * 8 + Math.min(size.x, size.y) / 2);
  const aw = maxOf(
    axes.map((a) => measure(a, fs, 600, theme.mono)),
    0,
  );
  const padX = aw + fs * 0.9;
  const padY = fs * 1.7;
  const legend = pick(props.legend, LEGENDS, 'right');
  const show = legend !== 'none' && c.items.length > 0;
  const nw = maxOf(
    c.items.map((it) => measure(it.label, fs, 400, theme.mono)),
    0,
  );
  const plotW = (r + padX) * 2;
  const plotH = (r + padY) * 2;
  const all = c.items.flatMap((it) => it.values);
  const lo = Number.isFinite(parseFloat(props.min)) ? parseFloat(props.min) : all.reduce((m, v) => Math.min(m, v), 0);
  const dataMax = maxOf(all, lo);
  const hi0 = Number.isFinite(parseFloat(props.max)) ? parseFloat(props.max) : lo + niceCeil(dataMax - lo);
  const hi = hi0 > lo ? hi0 : lo + 1;
  const ticks = Math.min(20, Math.max(1, Math.round(parseFloat(props.ticks)) || 5));
  // the legend: one row per series on the right, or rows that wrap below
  const itemW = fs * 1.6 + nw + fs * 1.4;
  const right = show && legend === 'right';
  const perRow = right ? 1 : Math.max(1, Math.floor(plotW / itemW));
  const rows = show ? (right ? c.items.length : Math.ceil(c.items.length / perRow)) : 0;
  const legendH = rows * fs * 1.75;
  return {
    fs,
    unit: props.unit ?? '',
    plotH,
    r,
    cx: padX + r,
    cy: padY + r + (right ? Math.max(0, (legendH - plotH) / 2) : 0),
    lo,
    hi,
    ticks,
    grid: pick(props.grid, GRIDS),
    legend: show ? legend : 'none',
    itemW,
    perRow,
    w: right ? plotW + fs * 1.2 + fs * 1.6 + nw : plotW,
    h: right ? Math.max(plotH, legendH) : plotH + (rows ? fs * 0.6 + legendH : 0),
  };
}

function plainGeometry(c: PlainChart, ctx: PanelCtx, fs: number, size: Point) {
  const { theme, measure, props } = ctx;
  const unit = props.unit ?? '';
  const lw = maxOf(
    c.items.map((it) => measure(it.label, fs, 400, theme.mono)),
    0,
  );
  const vw = maxOf(
    c.items.map((it) => measure(formatNumber(it.value, { unit }), fs, 600, theme.mono)),
    0,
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

/** a text label drawer in the theme's ink at font size `fs` */
const labeler =
  (T: Theme, fs: number): Label =>
  (x, y, s, anchor = 'start', fill = T.node.text, weight = 400, size = fs) =>
    `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" text-anchor="${anchor}" font-size="${f(size)}"${weight !== 400 ? ` font-weight="${weight}"` : ''} fill="${fill}">${esc(s)}</text>`;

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
    const bg = T.background === 'none' ? T.node.fill : T.background;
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

  // column and line share the x axis
  const base = box.y + fs * 1.6 + g.plotH;
  const xAt = (i: number) => box.x + g.colW * (i + 0.5);
  const yAt = (v: number) => base - (Math.max(0, v) / max) * g.plotH;
  for (let k = 1; k <= 3; k++) {
    const y = base - (g.plotH * k) / 4;
    out.push(
      `<path d="M${f(box.x)},${f(y)}H${f(box.x + box.w)}" stroke="${T.group.stroke}" stroke-width="1" stroke-dasharray="2 4" opacity="0.8"/>`,
    );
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
      `<path d="M${f(xAt(0))},${f(base)}L${pts.join('L')}L${f(xAt(c.items.length - 1))},${f(base)}Z" fill="${T.accent}" opacity="0.12"/>`,
    );
    out.push(
      `<path d="M${pts.join('L')}" fill="none" stroke="${T.accent}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`,
    );
    c.items.forEach((it, i) => {
      const color = colorOf(it, i, ctx, false);
      out.push(
        `<circle cx="${f(xAt(i))}" cy="${f(yAt(it.value))}" r="${f(fs * 0.32)}" fill="${T.background === 'none' ? T.node.fill : T.background}" stroke="${color}" stroke-width="2"/>`,
      );
      out.push(label(xAt(i), yAt(it.value) - fs * 0.95, formatNumber(it.value, { unit }), 'middle', T.node.text, 600));
    });
  }
  out.push(`<path d="M${f(box.x)},${f(base)}H${f(box.x + box.w)}" stroke="${T.node.stroke}" stroke-width="1"/>`);
  c.items.forEach((it, i) => out.push(label(xAt(i), base + fs * 1.1, it.label, 'middle', T.node.sub)));
  return out.join('');
}

function renderRadar(
  c: RadarChart,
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
  const bg = T.background === 'none' ? T.node.fill : T.background;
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
  if (g.legend !== 'none') {
    const right = g.legend === 'right';
    const rowH = fs * 1.75;
    const top = right ? box.y + (g.h - c.items.length * rowH) / 2 : box.y + g.plotH + fs * 0.6;
    const rowW = Math.min(c.items.length, g.perRow) * g.itemW;
    c.items.forEach((it, i) => {
      const col = right ? 0 : i % g.perRow;
      const row = right ? i : Math.floor(i / g.perRow);
      const x = right ? box.x + g.cx * 2 + fs * 1.2 : box.x + (box.w - rowW) / 2 + col * g.itemW;
      const y = top + row * rowH + rowH / 2;
      out.push(
        `<rect x="${f(x)}" y="${f(y - fs * 0.45)}" width="${f(fs * 0.9)}" height="${f(fs * 0.9)}" rx="2.5" fill="${colorOf(it, i, ctx, true)}"/>`,
      );
      out.push(label(x + fs * 1.6, y, it.label));
    });
  }
  return out.join('');
}

const PLAIN: ChartType<PlainChart, ReturnType<typeof plainGeometry>> = {
  isEmpty: (c) => !c.items.length,
  geometry: plainGeometry,
  render: renderPlain,
};

const RADAR: ChartType<RadarChart, ReturnType<typeof radarGeometry>> = {
  // axes alone still draw the empty web
  isEmpty: (c) => !c.items.length && !c.axes.length,
  geometry: radarGeometry,
  render: renderRadar,
};

const kindOf = (c: ChartData): ChartType<ChartData, Geometry> => (c.type === 'radar' ? RADAR : PLAIN);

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
    '`label [color]: number` per line; `unit` is appended to values. `type: radar` takes `axes: a, b, c` and one `series [color]: 1, 2, 3` line per series, a value per axis; `min`, `max`, `ticks`, `grid` and `legend` shape it.',
  layoutParts: '`size DX DY` grows the plot',
  syntax: 'chart id "Title" [type: bar|column|line|pie|donut|radar, unit: %] { label: 42 }',
  parse: parseChart,
  measure(c, ctx) {
    if (kindOf(c).isEmpty(c)) {
      return { w: 0, h: 0 };
    }
    const g = geometry(c, ctx);
    return { w: g.w, h: g.h };
  },
  render: renderChart,
  options: {
    type: [...TYPES],
    unit: 'text',
    min: 'number',
    max: 'number',
    ticks: 'number',
    grid: [...GRIDS],
    legend: [...LEGENDS],
  },
  help: {
    type: 'the kind of chart',
    unit: 'appended to every value; a currency sign ($, €, £) goes in front',
    min: 'radar: the value at the centre (default 0)',
    max: 'radar: the value at the rim (default: the data, rounded up)',
    ticks: 'radar: how many grid rings (default 5)',
    grid: 'radar: circle or polygon rings',
    legend: 'radar: where the series legend goes',
  },
  parts: (c) => c.items.map((it, i) => ({ id: `i${i + 1}`, label: it.label, kind: 'item', tone: it.tone })),
  editPart: recolor((body, id, tone) => {
    const n = Number(id.slice(1)) - 1;
    const at = body.flatMap((raw, i) => {
      const line = raw.trim();
      const core = splitTrailingProps(line, onlyColor)[0];
      return !isComment(line) && !AXES_RE.test(line) && (ITEM_RE.test(core) || SERIES_RE.test(core)) ? [i] : [];
    });
    const i = at[n];
    if (!/^i\d+$/.test(id) || i === undefined) {
      return null;
    }
    const out = [...body];
    out[i] = setLineProp(body[i], HEAD_RE, 'color', tone, onlyColor);
    return out;
  }),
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
