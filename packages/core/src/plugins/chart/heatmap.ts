/**
 * A heatmap: an `axes:` line names the columns and each row line gives a
 * value per column. Cells shade from faint to full in the accent, or in the
 * row's own colour; `min` and `max` pin the ends of the scale.
 */
import type { Box, PanelCtx, Point } from '../../plugin.ts';
import { f, inkColor } from '../../plugin.ts';
import { formatNumber, maxOf, minOf } from '../shared.ts';
import type { SeriesChart } from '../chart.ts';
import { type Label, numProp, widest } from './common.ts';

/** the faintest cell's opacity, so a low value still reads as a cell */
const FLOOR = 0.08;
/** a scale strip below the grid: this many steps */
const STEPS = 5;

/** a cell: the empty track, then the colour at `op` over it */
const shaded = (x: number, y: number, w: number, h: number, rx: number, track: string, color: string, op: number) =>
  `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${rx}" fill="${track}"/>` +
  `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${rx}" fill="${color}" fill-opacity="${f(op)}"/>`;

export interface HeatmapGeometry {
  fs: number;
  unit: string;
  lo: number;
  hi: number;
  left: number;
  head: number;
  cellW: number;
  cellH: number;
  gridH: number;
  /** the low label's width: the scale strip starts after it */
  lowW: number;
  w: number;
  h: number;
}

export function heatmapGeometry(c: SeriesChart, ctx: PanelCtx, fs: number, size: Point): HeatmapGeometry {
  const { theme, measure, props } = ctx;
  const unit = props.unit ?? '';
  const all = c.items.flatMap((it) => it.values);
  const lo = numProp(props.min) ?? (all.length ? minOf(all, Infinity) : 0);
  const hi0 = numProp(props.max) ?? (all.length ? maxOf(all, -Infinity) : 1);
  const hi = hi0 > lo ? hi0 : lo + 1;
  const cols = Math.max(1, c.axes.length);
  const rows = Math.max(1, c.items.length);
  const lw = widest(
    ctx,
    c.items.map((it) => it.label),
    fs,
  );
  const vw = widest(
    ctx,
    all.map((v) => formatNumber(v, { unit })),
    fs * 0.9,
    600,
  );
  const hw = widest(ctx, c.axes, fs * 0.9, 600);
  const cellW = Math.max(fs * 2.6, vw + fs * 0.9, hw + fs * 0.4) + size.x / cols;
  const cellH = Math.max(fs * 1.4, fs * 1.9 + size.y / rows);
  const left = lw ? lw + 12 : 0;
  const head = fs * 1.6;
  const gridH = head + rows * cellH;
  const scaleH = fs * 2.4;
  // the scale strip: low label, the steps, high label
  const lowW = measure(formatNumber(lo, { unit }), fs * 0.8, 400, theme.mono);
  const scaleW = lowW + fs * 0.8 + STEPS * fs * 1.6 + measure(formatNumber(hi, { unit }), fs * 0.8, 400, theme.mono);
  return {
    fs,
    unit,
    lo,
    hi,
    left,
    head,
    cellW,
    cellH,
    gridH,
    lowW,
    w: Math.max(left + cols * cellW, left + scaleW),
    h: gridH + scaleH,
  };
}

export function renderHeatmap(c: SeriesChart, box: Box, ctx: PanelCtx, g: HeatmapGeometry, label: Label): string {
  const T = ctx.theme;
  const { fs, cellW, cellH } = g;
  const out: string[] = [];
  const share = (v: number) => Math.min(1, Math.max(0, (v - g.lo) / (g.hi - g.lo)));
  const x0 = box.x + g.left;
  const y0 = box.y + g.head;
  c.axes.forEach((a, j) =>
    out.push(label(x0 + (j + 0.5) * cellW, box.y + fs * 0.7, a, 'middle', T.node.sub, 600, fs * 0.9)),
  );
  c.items.forEach((row, i) => {
    const y = y0 + i * cellH;
    const color = row.tone ? inkColor(row.tone, T, T.accent) : T.accent;
    out.push(label(x0 - 12, y + cellH / 2, row.label, 'end', T.node.text));
    row.values.forEach((v, j) => {
      const x = x0 + j * cellW;
      const t = share(v);
      const op = FLOOR + (1 - FLOOR) * t;
      out.push(shaded(x + 1, y + 1, cellW - 2, cellH - 2, 3, T.group.fill, color, op));
      // light text once the cell is dark enough to need it
      const ink = op > 0.55 ? '#ffffff' : T.node.text;
      out.push(label(x + cellW / 2, y + cellH / 2, formatNumber(v, { unit: g.unit }), 'middle', ink, 600, fs * 0.9));
    });
  });
  // the scale: a strip of steps from the low end to the high end
  const sw = fs * 1.6;
  const sy = box.y + g.gridH + fs * 0.9;
  const sx = x0 + fs * 0.4 + g.lowW;
  out.push(label(sx - fs * 0.4, sy, formatNumber(g.lo, { unit: g.unit }), 'end', T.node.sub, 400, fs * 0.8));
  for (let k = 0; k < STEPS; k++) {
    const op = FLOOR + ((1 - FLOOR) * k) / (STEPS - 1);
    out.push(shaded(sx + k * sw, sy - fs * 0.4, sw, fs * 0.8, 0, T.group.fill, T.accent, op));
  }
  out.push(
    label(sx + STEPS * sw + fs * 0.4, sy, formatNumber(g.hi, { unit: g.unit }), 'start', T.node.sub, 400, fs * 0.8),
  );
  return out.join('');
}
