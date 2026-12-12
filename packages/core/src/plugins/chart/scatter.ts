/**
 * A scatter chart: one `label [color]: x, y` line per point, or `x, y, size`
 * for a bubble. An optional `axes: X title, Y title` line names the axes.
 */
import type { Box, PanelCtx, Point } from '../../plugin.ts';
import { f, num } from '../../plugin.ts';
import { extent, formatNumber, maxOf } from '../shared.ts';
import type { SeriesChart } from '../chart.ts';
import { colorOf, gripId, gridLine, type Grip, type Label, niceScale, type Scale, TICK, widest } from './common.ts';

export interface ScatterGeometry {
  fs: number;
  unit: string;
  x: Scale;
  y: Scale;
  maxSize: number;
  xTitle: string;
  yTitle: string;
  left: number;
  top: number;
  pw: number;
  ph: number;
  w: number;
  h: number;
}

export function scatterGeometry(chart: SeriesChart, ctx: PanelCtx, fs: number, size: Point): ScatterGeometry {
  const { props } = ctx;
  const unit = props.unit ?? '';
  const count = num(props.ticks) ?? 5;
  const xs = chart.items.map((item) => item.values[0]);
  const ys = chart.items.map((item) => item.values[1]);
  const span = (values: number[]) => {
    const [lo, hi] = extent(values);
    // a single value gets room on both sides; otherwise a margin keeps
    // points off the axes and the edge ticks
    const pad = hi > lo ? (hi - lo) * 0.08 : 1;
    return niceScale(lo - pad, hi + pad, count);
  };
  const x = span(xs);
  const y = span(ys);
  const tickW = widest(
    ctx,
    y.ticks.map((tick) => formatNumber(tick, { unit })),
    fs * TICK,
  );
  const sizes = chart.items.map((item) => item.values[2]).filter((value) => value !== undefined);
  const maxSize = maxOf(
    sizes.map((value) => Math.abs(value)),
    0,
  );
  const lw = widest(
    ctx,
    chart.items.map((item) => item.label),
    fs * 0.85,
  );
  const [xTitle = '', yTitle = ''] = chart.axes;
  const pw = Math.max(ctx.fs * 3, ctx.fs * 16 + size.x);
  const ph = Math.max(ctx.fs * 3, ctx.fs * 11 + size.y);
  const left = (yTitle ? fs * 1.8 : 0) + tickW + 10;
  const top = fs * 0.8;
  return {
    fs,
    unit,
    x,
    y,
    maxSize,
    xTitle,
    yTitle,
    left,
    top,
    pw,
    ph,
    w: left + pw + fs * 0.8 + lw,
    h: top + ph + fs * 1.8 + (xTitle ? fs * 1.5 : 0),
  };
}

export function renderScatter(
  chart: SeriesChart,
  box: Box,
  ctx: PanelCtx,
  geometry: ScatterGeometry,
  label: Label,
): string {
  const theme = ctx.theme;
  const { fs } = geometry;
  const tickFs = fs * TICK;
  const out: string[] = [];
  const x0 = box.x + geometry.left;
  const y0 = box.y + geometry.top;
  const xAt = (value: number) => x0 + ((value - geometry.x.lo) / (geometry.x.hi - geometry.x.lo)) * geometry.pw;
  const yAt = (value: number) => y0 + (1 - (value - geometry.y.lo) / (geometry.y.hi - geometry.y.lo)) * geometry.ph;
  const tick = (value: number) => formatNumber(value, { unit: geometry.unit });
  for (const value of geometry.y.ticks) {
    out.push(gridLine(theme, x0, yAt(value), x0 + geometry.pw, yAt(value)));
    out.push(label(x0 - 10, yAt(value), tick(value), 'end', theme.node.sub, 400, tickFs));
  }
  for (const value of geometry.x.ticks) {
    out.push(gridLine(theme, xAt(value), y0, xAt(value), y0 + geometry.ph));
    out.push(label(xAt(value), y0 + geometry.ph + fs * 0.9, tick(value), 'middle', theme.node.sub, 400, tickFs));
  }
  out.push(
    `<path d="M${f(x0)},${f(y0)}V${f(y0 + geometry.ph)}H${f(x0 + geometry.pw)}" fill="none" stroke="${theme.node.stroke}" stroke-width="1"/>`,
  );
  if (geometry.xTitle) {
    out.push(label(x0 + geometry.pw / 2, y0 + geometry.ph + fs * 2.4, geometry.xTitle, 'middle', theme.node.text, 600));
  }
  if (geometry.yTitle) {
    const titleX = box.x + fs * 0.6;
    const titleY = y0 + geometry.ph / 2;
    out.push(
      label(
        titleX,
        titleY,
        geometry.yTitle,
        'middle',
        theme.node.text,
        600,
        fs,
        `transform="rotate(-90 ${f(titleX)} ${f(titleY)})"`,
      ),
    );
  }
  // big bubbles first, so small ones stay on top; the size's magnitude sets the radius
  const order = chart.items
    .map((item, index) => ({ item, index }))
    .sort((left, right) => Math.abs(right.item.values[2] ?? 0) - Math.abs(left.item.values[2] ?? 0));
  for (const { item, index } of order) {
    const [vx, vy, sizeValue] = item.values;
    const radius =
      sizeValue !== undefined && geometry.maxSize > 0
        ? fs * 0.35 + Math.sqrt(Math.abs(sizeValue) / geometry.maxSize) * fs * 1.5
        : fs * 0.38;
    const color = colorOf(item, index, ctx, false);
    const cx = xAt(vx);
    const cy = yAt(vy);
    out.push(
      `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(radius)}" fill="${color}" fill-opacity="0.7" stroke="${color}" stroke-width="1.5"/>`,
    );
    if (item.label) {
      out.push(label(cx + radius + fs * 0.35, cy, item.label, 'start', theme.node.sub, 400, fs * 0.85));
    }
  }
  return out.join('');
}

/** each point drags both its values: x across, y up and down */
export const scatterGrips = (chart: SeriesChart, geometry: ScatterGeometry): Grip[] =>
  chart.items.map((item, index) => ({
    part: gripId(index),
    k: index,
    x: geometry.left + ((item.values[0] - geometry.x.lo) / (geometry.x.hi - geometry.x.lo)) * geometry.pw,
    y: geometry.top + (1 - (item.values[1] - geometry.y.lo) / (geometry.y.hi - geometry.y.lo)) * geometry.ph,
    axis: 'xy',
    moves: [
      { j: 0, ax: (geometry.x.hi - geometry.x.lo) / geometry.pw, ay: 0 },
      { j: 1, ax: 0, ay: -(geometry.y.hi - geometry.y.lo) / geometry.ph },
    ],
  }));
