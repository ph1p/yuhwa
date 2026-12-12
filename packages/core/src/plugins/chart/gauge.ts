/**
 * Gauge and bullet charts: one `label: value` or `label: value, target` line
 * per measure, on a shared `min`..`max` scale.
 *
 * A gauge draws a half dial per measure; a bullet draws a bar over shaded
 * bands, one row per measure. A target shows as a mark across the dial or bar.
 */
import type { Box, PanelCtx, Point } from '../../plugin.ts';
import { f, num } from '../../plugin.ts';
import { formatNumber } from '../shared.ts';
import type { Drawer, SeriesChart } from '../chart.ts';
import {
  colorOf,
  type Grip,
  gripId,
  itemWidths,
  type Label,
  niceScale,
  ROW_GAP,
  rowFrame,
  type Scale,
  TICK,
  valueRange,
  widest,
} from './common.ts';

/** the scale every measure shares: `min` and `max`, else zero up to the data rounded up */
const range = (chart: SeriesChart, ctx: PanelCtx) =>
  valueRange(
    chart.items.flatMap((item) => item.values),
    ctx.props,
    { zero: true, nice: true },
  );

/** where `value` sits between `lo` and `hi`, kept within 0..1 */
const share = (value: number, lo: number, hi: number) => Math.min(1, Math.max(0, (value - lo) / (hi - lo)));

export interface GaugeGeometry {
  fs: number;
  unit: string;
  lo: number;
  hi: number;
  /** the dial's radius */
  r: number;
  /** one dial's cell width */
  cw: number;
  top: number;
  w: number;
  h: number;
}

function gaugeGeometry(chart: SeriesChart, ctx: PanelCtx, fs: number, size: Point): GaugeGeometry {
  const unit = ctx.props.unit ?? '';
  const [lo, hi] = range(chart, ctx);
  const count = Math.max(1, chart.items.length);
  const radius = Math.max(fs * 3, fs * 4.5 + Math.min(size.x / (2 * count), size.y));
  const lw = widest(
    ctx,
    chart.items.map((item) => item.label),
    fs,
  );
  const cw = Math.max(2 * radius + fs * 2, lw + fs);
  const top = fs * 0.6;
  return { fs, unit, lo, hi, r: radius, cw, top, w: cw * count, h: top + radius + fs * 2.6 };
}

/** the point at share `fraction` along a dial of `radius` around (cx, cy), left to right over the top */
function arcAt(cx: number, cy: number, radius: number, fraction: number): [number, number] {
  const angle = Math.PI * (1 - fraction);
  return [cx + radius * Math.cos(angle), cy - radius * Math.sin(angle)];
}

/** an arc of the dial from share `t0` to `t1` */
function arc(cx: number, cy: number, radius: number, t0: number, t1: number) {
  const [x0, y0] = arcAt(cx, cy, radius, t0);
  const [x1, y1] = arcAt(cx, cy, radius, t1);
  return `M${f(x0)},${f(y0)}A${f(radius)},${f(radius)} 0 0 1 ${f(x1)},${f(y1)}`;
}

/** the dial's centre, from the chart's top left corner */
const dialCentre = (geometry: GaugeGeometry, index: number): [number, number] => [
  geometry.cw * (index + 0.5),
  geometry.top + geometry.r,
];

/** the dial's track width */
const trackW = (geometry: GaugeGeometry) => geometry.r * 0.22;

/** the value's end and the target mark drag along the dial, across its width */
const gaugeGrips = (chart: SeriesChart, geometry: GaugeGeometry): Grip[] =>
  chart.items.flatMap((item, index) => {
    const [cx, cy] = dialCentre(geometry, index);
    const radius = geometry.r - trackW(geometry) / 2;
    return item.values.slice(0, 2).map((value, valueIndex) => {
      const [x, y] = arcAt(cx, cy, radius, share(value, geometry.lo, geometry.hi));
      return {
        part: gripId(index, valueIndex),
        k: index,
        x,
        y,
        axis: 'x' as const,
        moves: [{ j: valueIndex, ax: (geometry.hi - geometry.lo) / (2 * radius), ay: 0 }],
      };
    });
  });

function renderGauge(chart: SeriesChart, box: Box, ctx: PanelCtx, geometry: GaugeGeometry, label: Label) {
  const theme = ctx.theme;
  const { fs } = geometry;
  const out: string[] = [];
  const trackWidth = trackW(geometry);
  const radius = geometry.r - trackWidth / 2;
  chart.items.forEach((item, index) => {
    const [dx, dy] = dialCentre(geometry, index);
    const cx = box.x + dx;
    const cy = box.y + dy;
    const [value, target] = item.values;
    const color = colorOf(item, index, ctx, false);
    out.push(
      `<path d="${arc(cx, cy, radius, 0, 1)}" fill="none" stroke="${theme.node.sub}" stroke-opacity="0.18" stroke-width="${f(trackWidth)}"/>`,
    );
    const fraction = share(value, geometry.lo, geometry.hi);
    if (fraction > 0) {
      out.push(
        `<path d="${arc(cx, cy, radius, 0, fraction)}" fill="none" stroke="${color}" stroke-width="${f(trackWidth)}"/>`,
      );
    }
    if (target !== undefined) {
      const targetShare = share(target, geometry.lo, geometry.hi);
      const [x0, y0] = arcAt(cx, cy, geometry.r + fs * 0.25, targetShare);
      const [x1, y1] = arcAt(cx, cy, geometry.r - trackWidth - fs * 0.25, targetShare);
      out.push(
        `<path d="M${f(x0)},${f(y0)}L${f(x1)},${f(y1)}" stroke="${theme.node.text}" stroke-width="2.5" stroke-linecap="round"/>`,
      );
    }
    out.push(
      label(cx, cy - fs * 0.7, formatNumber(value, { unit: geometry.unit }), 'middle', theme.node.text, 700, fs * 1.4),
    );
    const ends = fs * TICK;
    out.push(
      label(
        cx - radius,
        cy + fs * 0.8,
        formatNumber(geometry.lo, { unit: geometry.unit }),
        'middle',
        theme.node.sub,
        400,
        ends,
      ),
    );
    out.push(
      label(
        cx + radius,
        cy + fs * 0.8,
        formatNumber(geometry.hi, { unit: geometry.unit }),
        'middle',
        theme.node.sub,
        400,
        ends,
      ),
    );
    out.push(label(cx, cy + fs * 1.9, item.label, 'middle', theme.node.sub));
  });
  return out.join('');
}

export interface BulletGeometry {
  fs: number;
  unit: string;
  scale: Scale;
  lw: number;
  vw: number;
  pw: number;
  pitch: number;
  w: number;
  h: number;
}

function bulletGeometry(chart: SeriesChart, ctx: PanelCtx, fs: number, size: Point): BulletGeometry {
  const unit = ctx.props.unit ?? '';
  const [lo, hi] = range(chart, ctx);
  // the scale's ends stay where `min`, `max` or the range put them
  const scale = niceScale(lo, hi, num(ctx.props.ticks) ?? 5, lo, hi);
  const { lw, vw } = itemWidths(
    ctx,
    chart.items.map((item) => ({ label: item.label, value: item.values[0] })),
    fs,
    unit,
  );
  const { pw, pitch, w } = rowFrame(ctx, fs, size, chart.items.length, lw, vw, fs * 2.4);
  return { fs, unit, scale, lw, vw, pw, pitch, w, h: chart.items.length * pitch + fs * 1.6 };
}

/** the x of `value` from the chart's left edge */
const bulletX = (geometry: BulletGeometry, value: number) =>
  geometry.lw + ROW_GAP + share(value, geometry.scale.lo, geometry.scale.hi) * geometry.pw;

/** a row's band height */
const bandH = (geometry: BulletGeometry) => Math.min(geometry.pitch * 0.7, geometry.fs * 1.6);

/** the bar's end and the target mark drag across the row */
const bulletGrips = (chart: SeriesChart, geometry: BulletGeometry): Grip[] =>
  chart.items.flatMap((item, index) =>
    item.values.slice(0, 2).map((value, valueIndex) => ({
      part: gripId(index, valueIndex),
      k: index,
      x: bulletX(geometry, value),
      y: index * geometry.pitch + bandH(geometry) / 2,
      axis: 'x' as const,
      moves: [{ j: valueIndex, ax: (geometry.scale.hi - geometry.scale.lo) / geometry.pw, ay: 0 }],
    })),
  );

/** the shaded bands behind each bar: poor, fair and good, as shares of the scale */
const BANDS: [number, number, number][] = [
  [0, 0.6, 0.22],
  [0.6, 0.8, 0.14],
  [0.8, 1, 0.07],
];

function renderBullet(chart: SeriesChart, box: Box, ctx: PanelCtx, geometry: BulletGeometry, label: Label) {
  const theme = ctx.theme;
  const { fs, scale } = geometry;
  const out: string[] = [];
  const x0 = box.x + geometry.lw + ROW_GAP;
  const xAt = (value: number) => box.x + bulletX(geometry, value);
  const bandHeight = bandH(geometry);
  chart.items.forEach((item, index) => {
    const y = box.y + index * geometry.pitch;
    const cy = y + bandHeight / 2;
    for (const [from, to, opacity] of BANDS) {
      out.push(
        `<rect x="${f(x0 + from * geometry.pw)}" y="${f(y)}" width="${f((to - from) * geometry.pw)}" height="${f(bandHeight)}" fill="${theme.node.sub}" fill-opacity="${opacity}"/>`,
      );
    }
    const [value, target] = item.values;
    const base = xAt(Math.max(scale.lo, Math.min(0, scale.hi)));
    const end = xAt(value);
    const markH = bandHeight * 0.36;
    out.push(
      `<rect x="${f(Math.min(base, end))}" y="${f(cy - markH / 2)}" width="${f(Math.abs(end - base))}" height="${f(markH)}" fill="${colorOf(item, index, ctx, false)}"/>`,
    );
    if (target !== undefined) {
      const targetX = xAt(target);
      out.push(
        `<path d="M${f(targetX)},${f(y + bandHeight * 0.15)}V${f(y + bandHeight * 0.85)}" stroke="${theme.node.text}" stroke-width="2.5"/>`,
      );
    }
    out.push(label(x0 - ROW_GAP, cy, item.label, 'end', theme.node.sub));
    out.push(
      label(
        x0 + geometry.pw + ROW_GAP,
        cy,
        formatNumber(value, { unit: geometry.unit }),
        'start',
        theme.node.text,
        600,
      ),
    );
  });
  const tickY = box.y + chart.items.length * geometry.pitch + fs * 0.5;
  for (const value of scale.ticks) {
    out.push(
      label(xAt(value), tickY, formatNumber(value, { unit: geometry.unit }), 'middle', theme.node.sub, 400, fs * TICK),
    );
  }
  return out.join('');
}

export const GAUGE: Drawer<SeriesChart, GaugeGeometry> = {
  geometry: gaugeGeometry,
  render: renderGauge,
  grips: gaugeGrips,
};

export const BULLET: Drawer<SeriesChart, BulletGeometry> = {
  geometry: bulletGeometry,
  render: renderBullet,
  grips: bulletGrips,
};
