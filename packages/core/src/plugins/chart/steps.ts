/**
 * Funnel, pyramid and waterfall charts: one `label: number` line per stage.
 *
 * A funnel narrows from stage to stage and shows each one's share of the
 * first. A pyramid stacks levels from the apex, each as tall as its share
 * of the largest. A waterfall adds each value to a running total; `label: =` draws
 * the total so far.
 */
import type { Box, PanelCtx, Point } from '../../plugin.ts';
import { f, inkColor, ramp } from '../../plugin.ts';
import { formatNumber, maxOf, minOf } from '../shared.ts';
import type { Drawer, PlainChart } from '../chart.ts';
import {
  colorOf,
  columnFrame,
  gridLine,
  type Grip,
  gripId,
  itemWidths,
  type Label,
  niceScale,
  type Scale,
  widest,
} from './common.ts';

export interface FunnelGeometry {
  fs: number;
  unit: string;
  lw: number;
  vw: number;
  /** the widest stage's value */
  max: number;
  barMax: number;
  pitch: number;
  w: number;
  h: number;
}

function funnelGeometry(chart: PlainChart, ctx: PanelCtx, fs: number, size: Point): FunnelGeometry {
  const { theme, measure, props } = ctx;
  const unit = props.unit ?? '';
  const count = Math.max(1, chart.items.length);
  const { lw, vw } = itemWidths(ctx, chart.items, fs, unit);
  const pctW = measure('100%', fs, 400, theme.mono);
  const barMax = Math.max(ctx.fs * 3, ctx.fs * 14 + size.x);
  const pitch = Math.max(fs * 1.8, fs * 2.2 + size.y / count);
  const max =
    maxOf(
      chart.items.map((item) => item.value),
      0,
    ) || 1;
  return {
    fs,
    unit,
    lw,
    vw,
    max,
    barMax,
    pitch,
    w: lw + 12 + barMax + 12 + vw + 10 + pctW,
    h: chart.items.length * pitch,
  };
}

/** a funnel stage's width: its share of the widest, never thinner than a sliver */
const stageW = (geometry: FunnelGeometry, value: number) =>
  Math.max(geometry.fs * 0.6, (Math.max(0, value) / geometry.max) * geometry.barMax);

/** the gap between two funnel stages */
const stageGap = (geometry: FunnelGeometry) => Math.min(geometry.fs * 0.25, geometry.pitch * 0.15);

/** each stage's right edge drags its value: the stage widens on both sides, so twice as fast */
const funnelGrips = (chart: PlainChart, geometry: FunnelGeometry): Grip[] =>
  chart.items.map((item, index) => ({
    part: gripId(index),
    k: index,
    x: geometry.lw + 12 + geometry.barMax / 2 + stageW(geometry, item.value) / 2,
    y: index * geometry.pitch + (geometry.pitch - stageGap(geometry)) / 2,
    axis: 'x',
    moves: [{ j: 0, ax: (2 * geometry.max) / geometry.barMax, ay: 0, min: 0 }],
  }));

function renderFunnel(chart: PlainChart, box: Box, ctx: PanelCtx, geometry: FunnelGeometry, label: Label) {
  const theme = ctx.theme;
  const { pitch, barMax } = geometry;
  const out: string[] = [];
  const first = chart.items[0]?.value ?? 0;
  const cx = box.x + geometry.lw + 12 + barMax / 2;
  const width = (value: number) => stageW(geometry, value);
  const gap = stageGap(geometry);
  chart.items.forEach((item, index) => {
    const y0 = box.y + index * pitch;
    const y1 = y0 + pitch - gap;
    const wTop = width(item.value);
    // each stage narrows to the next one's width; the last keeps a slight taper
    const wBottom = Math.min(wTop, index + 1 < chart.items.length ? width(chart.items[index + 1].value) : wTop * 0.85);
    out.push(
      `<path d="M${f(cx - wTop / 2)},${f(y0)}H${f(cx + wTop / 2)}L${f(cx + wBottom / 2)},${f(y1)}H${f(cx - wBottom / 2)}Z" fill="${colorOf(item, index, ctx, true)}" stroke-linejoin="round"/>`,
    );
    const cy = (y0 + y1) / 2;
    out.push(label(cx - barMax / 2 - 12, cy, item.label, 'end', theme.node.sub));
    const valueX = cx + barMax / 2 + 12;
    out.push(label(valueX, cy, formatNumber(item.value, { unit: geometry.unit }), 'start', theme.node.text, 600));
    if (index > 0 && first > 0) {
      out.push(
        label(
          box.x + box.w,
          cy,
          formatNumber(item.value, { format: 'percent', total: first, decimals: 0 }),
          'end',
          theme.node.sub,
        ),
      );
    }
  });
  return out.join('');
}

/** each waterfall bar's bottom and top; a total runs from zero to the sum so far */
function waterfallSpans(chart: PlainChart) {
  let run = 0;
  return chart.items.map((item) => {
    if (item.total) {
      return { from: 0, to: run };
    }
    run += item.value;
    return { from: run - item.value, to: run };
  });
}

/** a change as a waterfall labels it: signed, the unit kept in its place */
function signed(value: number, unit: string) {
  return (value > 0 ? '+' : value < 0 ? '−' : '') + formatNumber(Math.abs(value), { unit });
}

export interface WaterfallGeometry {
  fs: number;
  unit: string;
  spans: { from: number; to: number }[];
  scale: Scale;
  colW: number;
  plotH: number;
  w: number;
  h: number;
}

function waterfallGeometry(chart: PlainChart, ctx: PanelCtx, fs: number, size: Point): WaterfallGeometry {
  const { props } = ctx;
  const unit = props.unit ?? '';
  const spans = waterfallSpans(chart);
  const lw = widest(
    ctx,
    chart.items.map((item) => item.label),
    fs,
  );
  const vw = widest(
    ctx,
    chart.items.map((item) => (item.total ? formatNumber(item.value, { unit }) : signed(item.value, unit))),
    fs,
    600,
  );
  const ends = spans.flatMap((span) => [span.from, span.to]);
  const scale = niceScale(minOf(ends, 0), maxOf(ends, 0), 4);
  const { colW, plotH } = columnFrame(ctx, fs, size, chart.items.length, lw, vw);
  return { fs, unit, spans, scale, colW, plotH, w: colW * chart.items.length, h: plotH + fs * 4.5 };
}

/** how far down the chart `value` sits */
const stepY = (geometry: WaterfallGeometry, value: number) =>
  geometry.fs * 1.6 + (1 - (value - geometry.scale.lo) / (geometry.scale.hi - geometry.scale.lo)) * geometry.plotH;

/** each change's bar end drags its value up and down; totals follow from the rest */
const waterfallGrips = (chart: PlainChart, geometry: WaterfallGeometry): Grip[] =>
  chart.items.flatMap((item, index) =>
    item.total
      ? []
      : [
          {
            part: gripId(index),
            k: index,
            x: geometry.colW * (index + 0.5),
            y: stepY(geometry, geometry.spans[index].to),
            axis: 'y' as const,
            moves: [{ j: 0, ax: 0, ay: -(geometry.scale.hi - geometry.scale.lo) / geometry.plotH }],
          },
        ],
  );

function renderWaterfall(chart: PlainChart, box: Box, ctx: PanelCtx, geometry: WaterfallGeometry, label: Label) {
  const theme = ctx.theme;
  const { fs, scale } = geometry;
  const out: string[] = [];
  const top = box.y + fs * 1.6;
  const yAt = (value: number) => box.y + stepY(geometry, value);
  const xAt = (column: number) => box.x + geometry.colW * (column + 0.5);
  const barWidth = Math.min(geometry.colW * 0.62, fs * 3.2);
  const shade = theme.dark ? 400 : 500;
  const up = ramp('green', shade)!;
  const down = ramp('red', shade)!;
  for (const value of scale.ticks.slice(1, -1)) {
    out.push(gridLine(theme, box.x, yAt(value), box.x + box.w, yAt(value)));
  }
  chart.items.forEach((item, index) => {
    const { from, to } = geometry.spans[index];
    const y0 = Math.min(yAt(from), yAt(to));
    const y1 = Math.max(yAt(from), yAt(to));
    const color = item.tone
      ? inkColor(item.tone, theme, theme.accent)
      : item.total
        ? theme.accent
        : item.value < 0
          ? down
          : up;
    out.push(
      `<rect x="${f(xAt(index) - barWidth / 2)}" y="${f(y0)}" width="${f(barWidth)}" height="${f(Math.max(2, y1 - y0))}" rx="2" fill="${color}"/>`,
    );
    // totals and an opening bar from zero read as amounts, the rest as changes
    const text =
      item.total || (index === 0 && from === 0)
        ? formatNumber(to, { unit: geometry.unit })
        : signed(item.value, geometry.unit);
    const below = !item.total && item.value < 0;
    out.push(label(xAt(index), below ? y1 + fs * 0.8 : y0 - fs * 0.8, text, 'middle', theme.node.text, 600));
    // a dashed step to the next bar at the running total
    if (index + 1 < chart.items.length) {
      out.push(
        `<path d="M${f(xAt(index) + barWidth / 2)},${f(yAt(to))}H${f(xAt(index + 1) - barWidth / 2)}" stroke="${theme.node.sub}" stroke-width="1" stroke-dasharray="3 3" opacity="0.7"/>`,
      );
    }
  });
  const base = yAt(0);
  out.push(`<path d="M${f(box.x)},${f(base)}H${f(box.x + box.w)}" stroke="${theme.node.stroke}" stroke-width="1"/>`);
  const labelsY = top + geometry.plotH + fs * 2.2;
  chart.items.forEach((item, index) =>
    out.push(
      label(
        xAt(index),
        labelsY,
        item.label,
        'middle',
        item.total ? theme.node.text : theme.node.sub,
        item.total ? 600 : 400,
      ),
    ),
  );
  return out.join('');
}

export interface PyramidGeometry {
  fs: number;
  unit: string;
  lw: number;
  /** each level's top and height, apex first */
  levels: { y: number; h: number }[];
  /** the height of the tallest level, and the value it stands for */
  unitH: number;
  max: number;
  /** the base's width */
  base: number;
  w: number;
  h: number;
}

function pyramidGeometry(chart: PlainChart, ctx: PanelCtx, fs: number, size: Point): PyramidGeometry {
  const unit = ctx.props.unit ?? '';
  const count = Math.max(1, chart.items.length);
  const { lw, vw } = itemWidths(ctx, chart.items, fs, unit);
  const max =
    maxOf(
      chart.items.map((item) => item.value),
      0,
    ) || 1;
  const unitH = Math.max(fs * 2, fs * 4 + size.y / count);
  let y = 0;
  // each level as tall as its share of the largest, never too thin for its label
  const levels = chart.items.map((item) => {
    const height = Math.max(fs * 1.4, (Math.max(0, item.value) / max) * unitH);
    const level = { y, h: height };
    y += height;
    return level;
  });
  const base = Math.max(ctx.fs * 4, ctx.fs * 14 + size.x);
  return { fs, unit, lw, levels, unitH, max, base, w: base + 16 + lw + 12 + vw, h: y };
}

/** each level's bottom edge drags its value up and down */
const pyramidGrips = (chart: PlainChart, geometry: PyramidGeometry): Grip[] =>
  chart.items.map((_, index) => ({
    part: gripId(index),
    k: index,
    x: geometry.base / 2,
    y: geometry.levels[index].y + geometry.levels[index].h,
    axis: 'y',
    moves: [{ j: 0, ax: 0, ay: geometry.max / geometry.unitH, min: 0 }],
  }));

function renderPyramid(chart: PlainChart, box: Box, ctx: PanelCtx, geometry: PyramidGeometry, label: Label) {
  const theme = ctx.theme;
  const out: string[] = [];
  const cx = box.x + geometry.base / 2;
  // the pyramid's half width at depth `y`: zero at the apex, the base at the bottom
  const half = (y: number) => (geometry.h > 0 ? (y / geometry.h) * (geometry.base / 2) : 0);
  const gap = Math.min(geometry.fs * 0.2, 3);
  const labelX = box.x + geometry.base + 16;
  chart.items.forEach((item, index) => {
    const { y, h: height } = geometry.levels[index];
    const y0 = y + (index > 0 ? gap / 2 : 0);
    const y1 = y + height - (index + 1 < chart.items.length ? gap / 2 : 0);
    const halfTop = half(y0);
    const halfBottom = half(y1);
    out.push(
      `<path d="M${f(cx - halfTop)},${f(box.y + y0)}H${f(cx + halfTop)}L${f(cx + halfBottom)},${f(box.y + y1)}H${f(cx - halfBottom)}Z" fill="${colorOf(item, index, ctx, true)}" stroke-linejoin="round"/>`,
    );
    const cy = box.y + y + height / 2;
    out.push(label(labelX, cy, item.label, 'start', theme.node.sub));
    out.push(
      label(
        labelX + geometry.lw + 12,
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

export const FUNNEL: Drawer<PlainChart, FunnelGeometry> = {
  geometry: funnelGeometry,
  render: renderFunnel,
  grips: funnelGrips,
};

export const WATERFALL: Drawer<PlainChart, WaterfallGeometry> = {
  geometry: waterfallGeometry,
  render: renderWaterfall,
  grips: waterfallGrips,
};

export const PYRAMID: Drawer<PlainChart, PyramidGeometry> = {
  geometry: pyramidGeometry,
  render: renderPyramid,
  grips: pyramidGrips,
};
