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
const range = (c: SeriesChart, ctx: PanelCtx) =>
  valueRange(
    c.items.flatMap((it) => it.values),
    ctx.props,
    { zero: true, nice: true },
  );

/** where value `v` sits between `lo` and `hi`, kept within 0..1 */
const share = (v: number, lo: number, hi: number) => Math.min(1, Math.max(0, (v - lo) / (hi - lo)));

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

function gaugeGeometry(c: SeriesChart, ctx: PanelCtx, fs: number, size: Point): GaugeGeometry {
  const unit = ctx.props.unit ?? '';
  const [lo, hi] = range(c, ctx);
  const n = Math.max(1, c.items.length);
  const r = Math.max(fs * 3, fs * 4.5 + Math.min(size.x / (2 * n), size.y));
  const lw = widest(
    ctx,
    c.items.map((it) => it.label),
    fs,
  );
  const cw = Math.max(2 * r + fs * 2, lw + fs);
  const top = fs * 0.6;
  return { fs, unit, lo, hi, r, cw, top, w: cw * n, h: top + r + fs * 2.6 };
}

/** the point at share `t` along a dial of radius `r` around (cx, cy), left to right over the top */
function arcAt(cx: number, cy: number, r: number, t: number): [number, number] {
  const a = Math.PI * (1 - t);
  return [cx + r * Math.cos(a), cy - r * Math.sin(a)];
}

/** an arc of the dial from share `t0` to `t1` */
function arc(cx: number, cy: number, r: number, t0: number, t1: number): string {
  const [x0, y0] = arcAt(cx, cy, r, t0);
  const [x1, y1] = arcAt(cx, cy, r, t1);
  return `M${f(x0)},${f(y0)}A${f(r)},${f(r)} 0 0 1 ${f(x1)},${f(y1)}`;
}

/** the dial's centre, from the chart's top left corner */
const dialCentre = (g: GaugeGeometry, k: number): [number, number] => [g.cw * (k + 0.5), g.top + g.r];

/** the dial's track width */
const trackW = (g: GaugeGeometry) => g.r * 0.22;

/** the value's end and the target mark drag along the dial, across its width */
const gaugeGrips = (c: SeriesChart, g: GaugeGeometry): Grip[] =>
  c.items.flatMap((it, k) => {
    const [cx, cy] = dialCentre(g, k);
    const r = g.r - trackW(g) / 2;
    return it.values.slice(0, 2).map((v, j) => {
      const [x, y] = arcAt(cx, cy, r, share(v, g.lo, g.hi));
      return {
        part: gripId(k, j),
        k,
        x,
        y,
        axis: 'x' as const,
        moves: [{ j, ax: (g.hi - g.lo) / (2 * r), ay: 0 }],
      };
    });
  });

function renderGauge(c: SeriesChart, box: Box, ctx: PanelCtx, g: GaugeGeometry, label: Label): string {
  const T = ctx.theme;
  const { fs } = g;
  const out: string[] = [];
  const tw = trackW(g);
  const r = g.r - tw / 2;
  c.items.forEach((it, k) => {
    const [dx, dy] = dialCentre(g, k);
    const cx = box.x + dx;
    const cy = box.y + dy;
    const [value, target] = it.values;
    const color = colorOf(it, k, ctx, false);
    out.push(
      `<path d="${arc(cx, cy, r, 0, 1)}" fill="none" stroke="${T.node.sub}" stroke-opacity="0.18" stroke-width="${f(tw)}"/>`,
    );
    const t = share(value, g.lo, g.hi);
    if (t > 0) {
      out.push(`<path d="${arc(cx, cy, r, 0, t)}" fill="none" stroke="${color}" stroke-width="${f(tw)}"/>`);
    }
    if (target !== undefined) {
      const tt = share(target, g.lo, g.hi);
      const [x0, y0] = arcAt(cx, cy, g.r + fs * 0.25, tt);
      const [x1, y1] = arcAt(cx, cy, g.r - tw - fs * 0.25, tt);
      out.push(
        `<path d="M${f(x0)},${f(y0)}L${f(x1)},${f(y1)}" stroke="${T.node.text}" stroke-width="2.5" stroke-linecap="round"/>`,
      );
    }
    out.push(label(cx, cy - fs * 0.7, formatNumber(value, { unit: g.unit }), 'middle', T.node.text, 700, fs * 1.4));
    const ends = fs * TICK;
    out.push(label(cx - r, cy + fs * 0.8, formatNumber(g.lo, { unit: g.unit }), 'middle', T.node.sub, 400, ends));
    out.push(label(cx + r, cy + fs * 0.8, formatNumber(g.hi, { unit: g.unit }), 'middle', T.node.sub, 400, ends));
    out.push(label(cx, cy + fs * 1.9, it.label, 'middle', T.node.sub));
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

function bulletGeometry(c: SeriesChart, ctx: PanelCtx, fs: number, size: Point): BulletGeometry {
  const unit = ctx.props.unit ?? '';
  const [lo, hi] = range(c, ctx);
  // the scale's ends stay where `min`, `max` or the range put them
  const scale = niceScale(lo, hi, num(ctx.props.ticks) ?? 5, lo, hi);
  const { lw, vw } = itemWidths(
    ctx,
    c.items.map((it) => ({ label: it.label, value: it.values[0] })),
    fs,
    unit,
  );
  const { pw, pitch, w } = rowFrame(ctx, fs, size, c.items.length, lw, vw, fs * 2.4);
  return { fs, unit, scale, lw, vw, pw, pitch, w, h: c.items.length * pitch + fs * 1.6 };
}

/** the x of value `v` from the chart's left edge */
const bulletX = (g: BulletGeometry, v: number) => g.lw + ROW_GAP + share(v, g.scale.lo, g.scale.hi) * g.pw;

/** a row's band height */
const bandH = (g: BulletGeometry) => Math.min(g.pitch * 0.7, g.fs * 1.6);

/** the bar's end and the target mark drag across the row */
const bulletGrips = (c: SeriesChart, g: BulletGeometry): Grip[] =>
  c.items.flatMap((it, k) =>
    it.values.slice(0, 2).map((v, j) => ({
      part: gripId(k, j),
      k,
      x: bulletX(g, v),
      y: k * g.pitch + bandH(g) / 2,
      axis: 'x' as const,
      moves: [{ j, ax: (g.scale.hi - g.scale.lo) / g.pw, ay: 0 }],
    })),
  );

/** the shaded bands behind each bar: poor, fair and good, as shares of the scale */
const BANDS: [number, number, number][] = [
  [0, 0.6, 0.22],
  [0.6, 0.8, 0.14],
  [0.8, 1, 0.07],
];

function renderBullet(c: SeriesChart, box: Box, ctx: PanelCtx, g: BulletGeometry, label: Label): string {
  const T = ctx.theme;
  const { fs, scale } = g;
  const out: string[] = [];
  const x0 = box.x + g.lw + ROW_GAP;
  const xAt = (v: number) => box.x + bulletX(g, v);
  const bh = bandH(g);
  c.items.forEach((it, k) => {
    const y = box.y + k * g.pitch;
    const cy = y + bh / 2;
    for (const [a, b, o] of BANDS) {
      out.push(
        `<rect x="${f(x0 + a * g.pw)}" y="${f(y)}" width="${f((b - a) * g.pw)}" height="${f(bh)}" fill="${T.node.sub}" fill-opacity="${o}"/>`,
      );
    }
    const [value, target] = it.values;
    const base = xAt(Math.max(scale.lo, Math.min(0, scale.hi)));
    const end = xAt(value);
    const mh = bh * 0.36;
    out.push(
      `<rect x="${f(Math.min(base, end))}" y="${f(cy - mh / 2)}" width="${f(Math.abs(end - base))}" height="${f(mh)}" fill="${colorOf(it, k, ctx, false)}"/>`,
    );
    if (target !== undefined) {
      const tx = xAt(target);
      out.push(
        `<path d="M${f(tx)},${f(y + bh * 0.15)}V${f(y + bh * 0.85)}" stroke="${T.node.text}" stroke-width="2.5"/>`,
      );
    }
    out.push(label(x0 - ROW_GAP, cy, it.label, 'end', T.node.sub));
    out.push(label(x0 + g.pw + ROW_GAP, cy, formatNumber(value, { unit: g.unit }), 'start', T.node.text, 600));
  });
  const ty = box.y + c.items.length * g.pitch + fs * 0.5;
  for (const v of scale.ticks) {
    out.push(label(xAt(v), ty, formatNumber(v, { unit: g.unit }), 'middle', T.node.sub, 400, fs * TICK));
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
