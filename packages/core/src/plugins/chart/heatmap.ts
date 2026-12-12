/**
 * A heatmap: an `axes:` line names the columns and each row line gives a
 * value per column. Cells shade from faint to full in the accent, or in the
 * row's own color; `min` and `max` pin the ends of the scale.
 */
import type { Box, PanelCtx, Point } from '../../plugin.ts';
import { f, inkColor } from '../../plugin.ts';
import { formatNumber } from '../shared.ts';
import type { SeriesChart } from '../chart.ts';
import { type Label, valueRange, widest } from './common.ts';

/** the faintest cell's opacity, so a low value still reads as a cell */
const FLOOR = 0.08;
/** a scale strip below the grid: this many steps */
const STEPS = 5;

/** a cell: the empty track, then the color at `opacity` over it */
const shaded = (
  x: number,
  y: number,
  w: number,
  h: number,
  rx: number,
  track: string,
  color: string,
  opacity: number,
) =>
  `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${rx}" fill="${track}"/>` +
  `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${rx}" fill="${color}" fill-opacity="${f(opacity)}"/>`;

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

export function heatmapGeometry(chart: SeriesChart, ctx: PanelCtx, fs: number, size: Point): HeatmapGeometry {
  const { props } = ctx;
  const unit = props.unit ?? '';
  const all = chart.items.flatMap((item) => item.values);
  const [lo, hi] = valueRange(all, props);
  const cols = Math.max(1, chart.axes.length);
  const rows = Math.max(1, chart.items.length);
  const lw = widest(
    ctx,
    chart.items.map((item) => item.label),
    fs,
  );
  const vw = widest(
    ctx,
    // many cells share a value: measure each printed one once
    [...new Set(all.map((value) => formatNumber(value, { unit })))],
    fs * 0.9,
    600,
  );
  const headW = widest(ctx, chart.axes, fs * 0.9, 600);
  const cellW = Math.max(fs * 2.6, vw + fs * 0.9, headW + fs * 0.4) + size.x / cols;
  const cellH = Math.max(fs * 1.4, fs * 1.9 + size.y / rows);
  const left = lw ? lw + 12 : 0;
  const head = fs * 1.6;
  const gridH = head + rows * cellH;
  const scaleH = fs * 2.4;
  // the scale strip: low label, the steps, high label
  const lowW = widest(ctx, [formatNumber(lo, { unit })], fs * 0.8);
  const scaleW = lowW + fs * 0.8 + STEPS * fs * 1.6 + widest(ctx, [formatNumber(hi, { unit })], fs * 0.8);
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

export function renderHeatmap(
  chart: SeriesChart,
  box: Box,
  ctx: PanelCtx,
  geometry: HeatmapGeometry,
  label: Label,
): string {
  const theme = ctx.theme;
  const { fs, cellW, cellH } = geometry;
  const out: string[] = [];
  const share = (value: number) => Math.min(1, Math.max(0, (value - geometry.lo) / (geometry.hi - geometry.lo)));
  const x0 = box.x + geometry.left;
  const y0 = box.y + geometry.head;
  chart.axes.forEach((axis, column) =>
    out.push(label(x0 + (column + 0.5) * cellW, box.y + fs * 0.7, axis, 'middle', theme.node.sub, 600, fs * 0.9)),
  );
  chart.items.forEach((row, rowIndex) => {
    const y = y0 + rowIndex * cellH;
    const color = row.tone ? inkColor(row.tone, theme, theme.accent) : theme.accent;
    out.push(label(x0 - 12, y + cellH / 2, row.label, 'end', theme.node.text));
    row.values.forEach((value, column) => {
      const x = x0 + column * cellW;
      const fraction = share(value);
      const opacity = FLOOR + (1 - FLOOR) * fraction;
      out.push(shaded(x + 1, y + 1, cellW - 2, cellH - 2, 3, theme.group.fill, color, opacity));
      // light text once the cell is dark enough to need it
      const ink = opacity > 0.55 ? '#ffffff' : theme.node.text;
      out.push(
        label(x + cellW / 2, y + cellH / 2, formatNumber(value, { unit: geometry.unit }), 'middle', ink, 600, fs * 0.9),
      );
    });
  });
  // the scale: a strip of steps from the low end to the high end
  const stepW = fs * 1.6;
  const stripY = box.y + geometry.gridH + fs * 0.9;
  const stripX = x0 + fs * 0.4 + geometry.lowW;
  out.push(
    label(
      stripX - fs * 0.4,
      stripY,
      formatNumber(geometry.lo, { unit: geometry.unit }),
      'end',
      theme.node.sub,
      400,
      fs * 0.8,
    ),
  );
  for (let step = 0; step < STEPS; step++) {
    const opacity = FLOOR + ((1 - FLOOR) * step) / (STEPS - 1);
    out.push(
      shaded(stripX + step * stepW, stripY - fs * 0.4, stepW, fs * 0.8, 0, theme.group.fill, theme.accent, opacity),
    );
  }
  out.push(
    label(
      stripX + STEPS * stepW + fs * 0.4,
      stripY,
      formatNumber(geometry.hi, { unit: geometry.unit }),
      'start',
      theme.node.sub,
      400,
      fs * 0.8,
    ),
  );
  return out.join('');
}
