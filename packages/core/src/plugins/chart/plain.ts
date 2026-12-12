import type { Box, PanelCtx, Point } from '../../plugin.ts';
import { f, num } from '../../plugin.ts';
import { formatNumber, maxOf, paper, pick } from '../shared.ts';
import {
  colorOf,
  columnFrame,
  drawLegend,
  gridLine,
  type Grip,
  gripId,
  itemWidths,
  type Label,
  LEGENDS,
  legendLayout,
  valueRange,
  widest,
} from './common.ts';
import type { Drawer, Geometry, PlainChart, SeriesChart } from './types.ts';

export const GRIDS = ['circle', 'polygon'] as const;

/** radar layout: centre, radius, scale and the legend's place */
interface RadarGeometry extends ReturnType<typeof legendLayout> {
  unit: string;
  r: number;
  cx: number;
  cy: number;
  lo: number;
  hi: number;
  ticks: number;
  plotW: number;
  grid: (typeof GRIDS)[number] | undefined;
}

function radarGeometry(chart: SeriesChart, ctx: PanelCtx, fs: number, size: Point): RadarGeometry {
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

export const PIE: Drawer<PlainChart, PieGeometry> = { geometry: pieGeometry, render: renderPie };

export const BAR: Drawer<PlainChart, BarGeometry> = { geometry: barGeometry, render: renderBar, grips: barGrips };

export const COLUMN: Drawer<PlainChart, ColumnGeometry> = {
  geometry: columnGeometry,
  render: renderColumns,
  grips: columnGrips,
};

export const RADAR: Drawer<SeriesChart, RadarGeometry> = {
  // axes alone still draw the empty web
  isEmpty: (chart) => !chart.items.length && !chart.axes.length,
  geometry: radarGeometry,
  render: renderRadar,
  grips: radarGrips,
};
