/**
 * Bar, column, line and area charts with several series: an `axes:` line
 * names the categories and each series line gives a value per category.
 * Series sit side by side, or on top of each other with `stack`.
 */
import type { Box, PanelCtx, Point } from '../../plugin.ts';
import { bool, f, num } from '../../plugin.ts';
import { formatNumber, maxOf, minOf, paper, pick } from '../shared.ts';
import { readsProp } from './registry.ts';
import type { SeriesChart } from './types.ts';
import {
  colorOf,
  drawLegend,
  gridLine,
  type Label,
  type Legend,
  LEGENDS,
  legendLayout,
  niceScale,
  type Grip,
  gripId,
  type Scale,
  TICK,
  widest,
} from './common.ts';

/** each category's stacked bottoms and tops per series, positives up and negatives down */
function stackSpans(chart: SeriesChart) {
  return chart.axes.map((_, column) => {
    let pos = 0;
    let neg = 0;
    return chart.items.map((series) => {
      const value = series.values[column] ?? 0;
      if (value >= 0) {
        pos += value;
        return [pos - value, pos] as [number, number];
      }
      neg += value;
      return [neg - value, neg] as [number, number];
    });
  });
}

export interface XyGeometry extends Legend {
  unit: string;
  stack: boolean;
  /** per category, each series' bottom and top when stacked */
  spans: [number, number][][];
  scale: Scale;
  tickW: number;
  lw: number;
  catW: number;
  pitch: number;
  barMax: number;
}

export function xyGeometry(chart: SeriesChart, ctx: PanelCtx, fs: number, size: Point): XyGeometry {
  const { props } = ctx;
  const unit = props.unit ?? '';
  const stack = readsProp(chart, 'stack') && bool(props.stack, false);
  const categoryCount = Math.max(1, chart.axes.length);
  const seriesCount = Math.max(1, chart.items.length);
  const spans = stack ? stackSpans(chart) : [];
  const all = stack ? spans.flat(2) : chart.items.flatMap((item) => item.values);
  const scale = niceScale(minOf(all, 0), maxOf(all, 0), num(props.ticks) ?? 5, num(props.min), num(props.max));
  const tickW = widest(
    ctx,
    scale.ticks.map((tick) => formatNumber(tick, { unit })),
    fs * TICK,
  );
  const lw = widest(ctx, chart.axes, fs);
  const horizontal = chart.type === 'bar';
  let plotW: number;
  let plotH: number;
  let catW = 0;
  let pitch = 0;
  let barMax = 0;
  if (horizontal) {
    barMax = Math.max(ctx.fs * 3, ctx.fs * 14 + size.x);
    pitch = Math.max(fs * 1.6, (stack ? fs * 1.6 : seriesCount * fs * 1.1 + fs * 0.6) + size.y / categoryCount);
    plotW = lw + 12 + barMax + tickW / 2;
    plotH = categoryCount * pitch + fs * 1.8;
  } else {
    const groupW = stack || chart.type !== 'column' ? fs * 2.4 : seriesCount * fs * 1.2 + fs;
    catW = Math.max(fs * 2.5, lw + 12, groupW) + size.x / categoryCount;
    plotW = tickW + 10 + catW * categoryCount;
    plotH = fs * 0.8 + Math.max(ctx.fs * 3, ctx.fs * 9 + size.y) + fs * 2;
  }
  const place = pick(props.legend, LEGENDS, chart.items.length > 1 ? 'bottom' : 'none');
  const legend = legendLayout(
    chart.items.map((item) => item.label),
    ctx,
    fs,
    plotW,
    plotH,
    place,
  );
  return { ...legend, unit, stack, spans, scale, tickW, lw, catW, pitch, barMax };
}

/** where `value` falls on `scale`, from 0 at its low end to 1 at its high end, held inside */
const share = (scale: Scale, value: number) =>
  (Math.min(scale.hi, Math.max(scale.lo, value)) - scale.lo) / (scale.hi - scale.lo);

/** the height of one series' bar in a group of side by side bars */
const barH = (chart: SeriesChart, geometry: XyGeometry) =>
  Math.min(geometry.fs * 1.1, (geometry.pitch - geometry.fs * 0.6) / chart.items.length);

/** the width of a group of side by side columns */
const groupW = (chart: SeriesChart, geometry: XyGeometry) =>
  Math.min(geometry.catW * 0.8, chart.items.length * geometry.fs * 1.6);

/** the height of the plot of columns, lines or areas, between the top margin and the category labels */
const innerH = (geometry: XyGeometry) => geometry.plotH - geometry.fs * 2.8;

export function renderXy(chart: SeriesChart, box: Box, ctx: PanelCtx, geometry: XyGeometry, label: Label): string {
  const theme = ctx.theme;
  const { fs, scale } = geometry;
  const tickFs = fs * TICK;
  const out: string[] = [];
  const shareOf = (value: number) => share(scale, value);
  const tick = (value: number) => formatNumber(value, { unit: geometry.unit });
  const background = paper(theme);
  const colors = chart.items.map((series, seriesIndex) => colorOf(series, seriesIndex, ctx, true));
  const segment = (x: number, y: number, width: number, height: number, color: string, rx: number) =>
    `<rect x="${f(x)}" y="${f(y)}" width="${f(Math.max(1, width))}" height="${f(Math.max(1, height))}" rx="${rx}" fill="${color}"${geometry.stack ? ` stroke="${background}" stroke-width="1"` : ''}/>`;

  if (chart.type === 'bar') {
    const barX = box.x + geometry.lw + 12;
    const xAt = (value: number) => barX + shareOf(value) * geometry.barMax;
    const bottom = box.y + chart.axes.length * geometry.pitch;
    for (const value of scale.ticks) {
      out.push(gridLine(theme, xAt(value), box.y, xAt(value), bottom));
      out.push(label(xAt(value), bottom + fs * 0.9, tick(value), 'middle', theme.node.sub, 400, tickFs));
    }
    chart.axes.forEach((category, column) => {
      const cy = box.y + column * geometry.pitch + geometry.pitch / 2;
      out.push(label(barX - 12, cy, category, 'end', theme.node.sub));
      if (geometry.stack) {
        const height = fs * 1.1;
        chart.items.forEach((series, seriesIndex) => {
          const [v0, v1] = geometry.spans[column][seriesIndex];
          const x0 = Math.min(xAt(v0), xAt(v1));
          out.push(segment(x0, cy - height / 2, Math.abs(xAt(v1) - xAt(v0)), height, colors[seriesIndex], 1.5));
        });
        return;
      }
      const height = barH(chart, geometry);
      const top = cy - (height * chart.items.length) / 2;
      chart.items.forEach((series, seriesIndex) => {
        const value = series.values[column] ?? 0;
        const x0 = Math.min(xAt(0), xAt(value));
        out.push(
          segment(
            x0,
            top + seriesIndex * height + 0.5,
            Math.abs(xAt(value) - xAt(0)),
            height - 1,
            colors[seriesIndex],
            2,
          ),
        );
      });
    });
    out.push(
      `<path d="M${f(xAt(0))},${f(box.y)}V${f(bottom)}" stroke="${theme.node.stroke}" stroke-width="1"/>`,
      drawLegend(chart.items, box, ctx, geometry, label),
    );
    return out.join('');
  }

  const left = box.x + geometry.tickW + 10;
  const top = box.y + fs * 0.8;
  const plotH = innerH(geometry);
  const right = left + geometry.catW * chart.axes.length;
  const xAt = (column: number) => left + geometry.catW * (column + 0.5);
  const yAt = (value: number) => top + (1 - shareOf(value)) * plotH;
  for (const value of scale.ticks) {
    out.push(gridLine(theme, left, yAt(value), right, yAt(value)));
    out.push(label(left - 10, yAt(value), tick(value), 'end', theme.node.sub, 400, tickFs));
  }
  if (chart.type === 'column') {
    chart.axes.forEach((_, column) => {
      if (geometry.stack) {
        const barWidth = Math.min(geometry.catW * 0.62, fs * 3.2);
        chart.items.forEach((series, seriesIndex) => {
          const [v0, v1] = geometry.spans[column][seriesIndex];
          const y0 = Math.min(yAt(v0), yAt(v1));
          out.push(
            segment(xAt(column) - barWidth / 2, y0, barWidth, Math.abs(yAt(v1) - yAt(v0)), colors[seriesIndex], 1.5),
          );
        });
        return;
      }
      const groupWidth = groupW(chart, geometry);
      const barWidth = groupWidth / chart.items.length;
      chart.items.forEach((series, seriesIndex) => {
        const value = series.values[column] ?? 0;
        const y0 = Math.min(yAt(0), yAt(value));
        out.push(
          segment(
            xAt(column) - groupWidth / 2 + seriesIndex * barWidth + 0.5,
            y0,
            barWidth - 1,
            Math.abs(yAt(value) - yAt(0)),
            colors[seriesIndex],
            2,
          ),
        );
      });
    });
  } else {
    // area and line: one path per series; stacked areas fill between running totals
    const shapes = chart.items.map((series, seriesIndex) => {
      const color = colors[seriesIndex];
      const tops = chart.axes.map((_, column) =>
        geometry.stack ? geometry.spans[column][seriesIndex][1] : (series.values[column] ?? 0),
      );
      const bottoms = chart.axes.map((_, column) => (geometry.stack ? geometry.spans[column][seriesIndex][0] : 0));
      const points = tops.map((value, column) => `${f(xAt(column))},${f(yAt(value))}`);
      const back = bottoms.map((value, column) => `${f(xAt(column))},${f(yAt(value))}`).reverse();
      const fill =
        chart.type === 'area'
          ? `<path d="M${points.join('L')}L${back.join('L')}Z" fill="${color}" opacity="${geometry.stack ? 0.55 : 0.2}"/>`
          : '';
      const line = `<path d="M${points.join('L')}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
      const dots =
        chart.type === 'line'
          ? tops
              .map(
                (value, column) =>
                  `<circle cx="${f(xAt(column))}" cy="${f(yAt(value))}" r="${f(fs * 0.3)}" fill="${background}" stroke="${color}" stroke-width="2"/>`,
              )
              .join('')
          : '';
      return { fill, line: line + dots };
    });
    // fills first, so no series' line hides under another's area
    out.push(...shapes.map((shape) => shape.fill), ...shapes.map((shape) => shape.line));
  }
  out.push(`<path d="M${f(left)},${f(yAt(0))}H${f(right)}" stroke="${theme.node.stroke}" stroke-width="1"/>`);
  chart.axes.forEach((category, column) =>
    out.push(label(xAt(column), top + plotH + fs * 1.1, category, 'middle', theme.node.sub)),
  );
  out.push(drawLegend(chart.items, box, ctx, geometry, label));
  return out.join('');
}

/**
 * each value's end drags it: a bar's end left and right, a column's top or a
 * line's point up and down; stacked, the end of the series' segment
 */
export function xyGrips(chart: SeriesChart, geometry: XyGeometry): Grip[] {
  const { fs, scale } = geometry;
  const valueSpan = scale.hi - scale.lo;
  const end = (seriesIndex: number, column: number) =>
    geometry.stack ? geometry.spans[column][seriesIndex][1] : (chart.items[seriesIndex].values[column] ?? 0);
  const out: Grip[] = [];
  chart.items.forEach((series, seriesIndex) =>
    chart.axes.forEach((_, column) => {
      if (series.values[column] === undefined) {
        return;
      }
      const at =
        chart.type === 'bar'
          ? {
              x: geometry.lw + 12 + share(scale, end(seriesIndex, column)) * geometry.barMax,
              y:
                (column + 0.5) * geometry.pitch +
                (geometry.stack ? 0 : (seriesIndex + 0.5 - chart.items.length / 2) * barH(chart, geometry)),
              axis: 'x' as const,
              moves: [{ j: column, ax: valueSpan / geometry.barMax, ay: 0 }],
            }
          : {
              x:
                geometry.tickW +
                10 +
                geometry.catW * (column + 0.5) +
                (chart.type === 'column' && !geometry.stack
                  ? (seriesIndex + 0.5 - chart.items.length / 2) * (groupW(chart, geometry) / chart.items.length)
                  : 0),
              y: fs * 0.8 + (1 - share(scale, end(seriesIndex, column))) * innerH(geometry),
              axis: 'y' as const,
              moves: [{ j: column, ax: 0, ay: -valueSpan / innerH(geometry) }],
            };
      out.push({ part: gripId(seriesIndex, column), k: seriesIndex, ...at });
    }),
  );
  return out;
}
