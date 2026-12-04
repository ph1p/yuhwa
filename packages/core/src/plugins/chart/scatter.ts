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

export function scatterGeometry(c: SeriesChart, ctx: PanelCtx, fs: number, size: Point): ScatterGeometry {
  const { props } = ctx;
  const unit = props.unit ?? '';
  const count = num(props.ticks) ?? 5;
  const xs = c.items.map((it) => it.values[0]);
  const ys = c.items.map((it) => it.values[1]);
  const span = (vs: number[]) => {
    const [lo, hi] = extent(vs);
    // a single value gets room on both sides; otherwise a margin keeps
    // points off the axes and the edge ticks
    const pad = hi > lo ? (hi - lo) * 0.08 : 1;
    return niceScale(lo - pad, hi + pad, count);
  };
  const x = span(xs);
  const y = span(ys);
  const yw = widest(
    ctx,
    y.ticks.map((t) => formatNumber(t, { unit })),
    fs * TICK,
  );
  const sizes = c.items.map((it) => it.values[2]).filter((v) => v !== undefined);
  const maxSize = maxOf(
    sizes.map((v) => Math.abs(v)),
    0,
  );
  const lw = widest(
    ctx,
    c.items.map((it) => it.label),
    fs * 0.85,
  );
  const [xTitle = '', yTitle = ''] = c.axes;
  const pw = Math.max(ctx.fs * 3, ctx.fs * 16 + size.x);
  const ph = Math.max(ctx.fs * 3, ctx.fs * 11 + size.y);
  const left = (yTitle ? fs * 1.8 : 0) + yw + 10;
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

export function renderScatter(c: SeriesChart, box: Box, ctx: PanelCtx, g: ScatterGeometry, label: Label): string {
  const T = ctx.theme;
  const { fs } = g;
  const tickFs = fs * TICK;
  const out: string[] = [];
  const x0 = box.x + g.left;
  const y0 = box.y + g.top;
  const xAt = (v: number) => x0 + ((v - g.x.lo) / (g.x.hi - g.x.lo)) * g.pw;
  const yAt = (v: number) => y0 + (1 - (v - g.y.lo) / (g.y.hi - g.y.lo)) * g.ph;
  const tick = (v: number) => formatNumber(v, { unit: g.unit });
  for (const v of g.y.ticks) {
    out.push(gridLine(T, x0, yAt(v), x0 + g.pw, yAt(v)));
    out.push(label(x0 - 10, yAt(v), tick(v), 'end', T.node.sub, 400, tickFs));
  }
  for (const v of g.x.ticks) {
    out.push(gridLine(T, xAt(v), y0, xAt(v), y0 + g.ph));
    out.push(label(xAt(v), y0 + g.ph + fs * 0.9, tick(v), 'middle', T.node.sub, 400, tickFs));
  }
  out.push(
    `<path d="M${f(x0)},${f(y0)}V${f(y0 + g.ph)}H${f(x0 + g.pw)}" fill="none" stroke="${T.node.stroke}" stroke-width="1"/>`,
  );
  if (g.xTitle) {
    out.push(label(x0 + g.pw / 2, y0 + g.ph + fs * 2.4, g.xTitle, 'middle', T.node.text, 600));
  }
  if (g.yTitle) {
    const tx = box.x + fs * 0.6;
    const ty = y0 + g.ph / 2;
    out.push(label(tx, ty, g.yTitle, 'middle', T.node.text, 600, fs, `transform="rotate(-90 ${f(tx)} ${f(ty)})"`));
  }
  // big bubbles first, so small ones stay on top
  const order = c.items.map((it, i) => ({ it, i })).sort((a, b) => (b.it.values[2] ?? 0) - (a.it.values[2] ?? 0));
  for (const { it, i } of order) {
    const [vx, vy, vs] = it.values;
    const r =
      vs !== undefined && g.maxSize > 0 ? fs * 0.35 + Math.sqrt(Math.abs(vs) / g.maxSize) * fs * 1.5 : fs * 0.38;
    const color = colorOf(it, i, ctx, false);
    const cx = xAt(vx);
    const cy = yAt(vy);
    out.push(
      `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="${color}" fill-opacity="0.7" stroke="${color}" stroke-width="1.5"/>`,
    );
    if (it.label) {
      out.push(label(cx + r + fs * 0.35, cy, it.label, 'start', T.node.sub, 400, fs * 0.85));
    }
  }
  return out.join('');
}

/** each point drags both its values: x across, y up and down */
export const scatterGrips = (c: SeriesChart, g: ScatterGeometry): Grip[] =>
  c.items.map((it, k) => ({
    part: gripId(k),
    k,
    x: g.left + ((it.values[0] - g.x.lo) / (g.x.hi - g.x.lo)) * g.pw,
    y: g.top + (1 - (it.values[1] - g.y.lo) / (g.y.hi - g.y.lo)) * g.ph,
    axis: 'xy',
    moves: [
      { j: 0, ax: (g.x.hi - g.x.lo) / g.pw, ay: 0 },
      { j: 1, ax: 0, ay: -(g.y.hi - g.y.lo) / g.ph },
    ],
  }));
