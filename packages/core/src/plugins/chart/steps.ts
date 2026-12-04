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

function funnelGeometry(c: PlainChart, ctx: PanelCtx, fs: number, size: Point): FunnelGeometry {
  const { theme, measure, props } = ctx;
  const unit = props.unit ?? '';
  const n = Math.max(1, c.items.length);
  const { lw, vw } = itemWidths(ctx, c.items, fs, unit);
  const pctW = measure('100%', fs, 400, theme.mono);
  const barMax = Math.max(ctx.fs * 3, ctx.fs * 14 + size.x);
  const pitch = Math.max(fs * 1.8, fs * 2.2 + size.y / n);
  const max =
    maxOf(
      c.items.map((it) => it.value),
      0,
    ) || 1;
  return { fs, unit, lw, vw, max, barMax, pitch, w: lw + 12 + barMax + 12 + vw + 10 + pctW, h: c.items.length * pitch };
}

/** a funnel stage's width: its share of the widest, never thinner than a sliver */
const stageW = (g: FunnelGeometry, v: number) => Math.max(g.fs * 0.6, (Math.max(0, v) / g.max) * g.barMax);

/** the gap between two funnel stages */
const stageGap = (g: FunnelGeometry) => Math.min(g.fs * 0.25, g.pitch * 0.15);

/** each stage's right edge drags its value: the stage widens on both sides, so twice as fast */
const funnelGrips = (c: PlainChart, g: FunnelGeometry): Grip[] =>
  c.items.map((it, k) => ({
    part: gripId(k),
    k,
    x: g.lw + 12 + g.barMax / 2 + stageW(g, it.value) / 2,
    y: k * g.pitch + (g.pitch - stageGap(g)) / 2,
    axis: 'x',
    moves: [{ j: 0, ax: (2 * g.max) / g.barMax, ay: 0, min: 0 }],
  }));

function renderFunnel(c: PlainChart, box: Box, ctx: PanelCtx, g: FunnelGeometry, label: Label): string {
  const T = ctx.theme;
  const { pitch, barMax } = g;
  const out: string[] = [];
  const first = c.items[0]?.value ?? 0;
  const cx = box.x + g.lw + 12 + barMax / 2;
  const width = (v: number) => stageW(g, v);
  const gap = stageGap(g);
  c.items.forEach((it, i) => {
    const y0 = box.y + i * pitch;
    const y1 = y0 + pitch - gap;
    const wTop = width(it.value);
    // each stage narrows to the next one's width; the last keeps a slight taper
    const wBottom = Math.min(wTop, i + 1 < c.items.length ? width(c.items[i + 1].value) : wTop * 0.85);
    out.push(
      `<path d="M${f(cx - wTop / 2)},${f(y0)}H${f(cx + wTop / 2)}L${f(cx + wBottom / 2)},${f(y1)}H${f(cx - wBottom / 2)}Z" fill="${colorOf(it, i, ctx, true)}" stroke-linejoin="round"/>`,
    );
    const cy = (y0 + y1) / 2;
    out.push(label(cx - barMax / 2 - 12, cy, it.label, 'end', T.node.sub));
    const vx = cx + barMax / 2 + 12;
    out.push(label(vx, cy, formatNumber(it.value, { unit: g.unit }), 'start', T.node.text, 600));
    if (i > 0 && first > 0) {
      out.push(
        label(
          box.x + box.w,
          cy,
          formatNumber(it.value, { format: 'percent', total: first, decimals: 0 }),
          'end',
          T.node.sub,
        ),
      );
    }
  });
  return out.join('');
}

/** each waterfall bar's bottom and top; a total runs from zero to the sum so far */
function waterfallSpans(c: PlainChart): { from: number; to: number }[] {
  let run = 0;
  return c.items.map((it) => {
    if (it.total) {
      return { from: 0, to: run };
    }
    run += it.value;
    return { from: run - it.value, to: run };
  });
}

/** a change as a waterfall labels it: signed, the unit kept in its place */
function signed(v: number, unit: string): string {
  return (v > 0 ? '+' : v < 0 ? '−' : '') + formatNumber(Math.abs(v), { unit });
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

function waterfallGeometry(c: PlainChart, ctx: PanelCtx, fs: number, size: Point): WaterfallGeometry {
  const { props } = ctx;
  const unit = props.unit ?? '';
  const spans = waterfallSpans(c);
  const lw = widest(
    ctx,
    c.items.map((it) => it.label),
    fs,
  );
  const vw = widest(
    ctx,
    c.items.map((it) => (it.total ? formatNumber(it.value, { unit }) : signed(it.value, unit))),
    fs,
    600,
  );
  const ends = spans.flatMap((s) => [s.from, s.to]);
  const scale = niceScale(minOf(ends, 0), maxOf(ends, 0), 4);
  const { colW, plotH } = columnFrame(ctx, fs, size, c.items.length, lw, vw);
  return { fs, unit, spans, scale, colW, plotH, w: colW * c.items.length, h: plotH + fs * 4.5 };
}

/** how far down the chart value `v` sits */
const stepY = (g: WaterfallGeometry, v: number) =>
  g.fs * 1.6 + (1 - (v - g.scale.lo) / (g.scale.hi - g.scale.lo)) * g.plotH;

/** each change's bar end drags its value up and down; totals follow from the rest */
const waterfallGrips = (c: PlainChart, g: WaterfallGeometry): Grip[] =>
  c.items.flatMap((it, k) =>
    it.total
      ? []
      : [
          {
            part: gripId(k),
            k,
            x: g.colW * (k + 0.5),
            y: stepY(g, g.spans[k].to),
            axis: 'y' as const,
            moves: [{ j: 0, ax: 0, ay: -(g.scale.hi - g.scale.lo) / g.plotH }],
          },
        ],
  );

function renderWaterfall(c: PlainChart, box: Box, ctx: PanelCtx, g: WaterfallGeometry, label: Label): string {
  const T = ctx.theme;
  const { fs, scale } = g;
  const out: string[] = [];
  const top = box.y + fs * 1.6;
  const yAt = (v: number) => box.y + stepY(g, v);
  const xAt = (i: number) => box.x + g.colW * (i + 0.5);
  const bw = Math.min(g.colW * 0.62, fs * 3.2);
  const shade = T.dark ? 400 : 500;
  const up = ramp('green', shade)!;
  const down = ramp('red', shade)!;
  for (const v of scale.ticks.slice(1, -1)) {
    out.push(gridLine(T, box.x, yAt(v), box.x + box.w, yAt(v)));
  }
  c.items.forEach((it, i) => {
    const { from, to } = g.spans[i];
    const y0 = Math.min(yAt(from), yAt(to));
    const y1 = Math.max(yAt(from), yAt(to));
    const color = it.tone ? inkColor(it.tone, T, T.accent) : it.total ? T.accent : it.value < 0 ? down : up;
    out.push(
      `<rect x="${f(xAt(i) - bw / 2)}" y="${f(y0)}" width="${f(bw)}" height="${f(Math.max(2, y1 - y0))}" rx="2" fill="${color}"/>`,
    );
    // totals and an opening bar from zero read as amounts, the rest as changes
    const text = it.total || (i === 0 && from === 0) ? formatNumber(to, { unit: g.unit }) : signed(it.value, g.unit);
    const below = !it.total && it.value < 0;
    out.push(label(xAt(i), below ? y1 + fs * 0.8 : y0 - fs * 0.8, text, 'middle', T.node.text, 600));
    // a dashed step to the next bar at the running total
    if (i + 1 < c.items.length) {
      out.push(
        `<path d="M${f(xAt(i) + bw / 2)},${f(yAt(to))}H${f(xAt(i + 1) - bw / 2)}" stroke="${T.node.sub}" stroke-width="1" stroke-dasharray="3 3" opacity="0.7"/>`,
      );
    }
  });
  const base = yAt(0);
  out.push(`<path d="M${f(box.x)},${f(base)}H${f(box.x + box.w)}" stroke="${T.node.stroke}" stroke-width="1"/>`);
  const labelsY = top + g.plotH + fs * 2.2;
  c.items.forEach((it, i) =>
    out.push(label(xAt(i), labelsY, it.label, 'middle', it.total ? T.node.text : T.node.sub, it.total ? 600 : 400)),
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

function pyramidGeometry(c: PlainChart, ctx: PanelCtx, fs: number, size: Point): PyramidGeometry {
  const unit = ctx.props.unit ?? '';
  const n = Math.max(1, c.items.length);
  const { lw, vw } = itemWidths(ctx, c.items, fs, unit);
  const max =
    maxOf(
      c.items.map((it) => it.value),
      0,
    ) || 1;
  const unitH = Math.max(fs * 2, fs * 4 + size.y / n);
  let y = 0;
  // each level as tall as its share of the largest, never too thin for its label
  const levels = c.items.map((it) => {
    const h = Math.max(fs * 1.4, (Math.max(0, it.value) / max) * unitH);
    const level = { y, h };
    y += h;
    return level;
  });
  const base = Math.max(ctx.fs * 4, ctx.fs * 14 + size.x);
  return { fs, unit, lw, levels, unitH, max, base, w: base + 16 + lw + 12 + vw, h: y };
}

/** each level's bottom edge drags its value up and down */
const pyramidGrips = (c: PlainChart, g: PyramidGeometry): Grip[] =>
  c.items.map((_, k) => ({
    part: gripId(k),
    k,
    x: g.base / 2,
    y: g.levels[k].y + g.levels[k].h,
    axis: 'y',
    moves: [{ j: 0, ax: 0, ay: g.max / g.unitH, min: 0 }],
  }));

function renderPyramid(c: PlainChart, box: Box, ctx: PanelCtx, g: PyramidGeometry, label: Label): string {
  const T = ctx.theme;
  const out: string[] = [];
  const cx = box.x + g.base / 2;
  // the pyramid's half width at depth `y`: zero at the apex, the base at the bottom
  const half = (y: number) => (g.h > 0 ? (y / g.h) * (g.base / 2) : 0);
  const gap = Math.min(g.fs * 0.2, 3);
  const lx = box.x + g.base + 16;
  c.items.forEach((it, i) => {
    const { y, h } = g.levels[i];
    const y0 = y + (i > 0 ? gap / 2 : 0);
    const y1 = y + h - (i + 1 < c.items.length ? gap / 2 : 0);
    const a = half(y0);
    const b = half(y1);
    out.push(
      `<path d="M${f(cx - a)},${f(box.y + y0)}H${f(cx + a)}L${f(cx + b)},${f(box.y + y1)}H${f(cx - b)}Z" fill="${colorOf(it, i, ctx, true)}" stroke-linejoin="round"/>`,
    );
    const cy = box.y + y + h / 2;
    out.push(label(lx, cy, it.label, 'start', T.node.sub));
    out.push(label(lx + g.lw + 12, cy, formatNumber(it.value, { unit: g.unit }), 'start', T.node.text, 600));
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
