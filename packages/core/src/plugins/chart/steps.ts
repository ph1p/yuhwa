/**
 * Funnel and waterfall charts: one `label: number` line per stage.
 *
 * A funnel narrows from stage to stage and shows each one's share of the
 * first. A waterfall adds each value to a running total; `label: =` draws
 * the total so far.
 */
import type { Box, PanelCtx, Point } from '../../plugin.ts';
import { f, inkColor, ramp } from '../../plugin.ts';
import { formatNumber, maxOf, minOf } from '../shared.ts';
import type { PlainChart } from '../chart.ts';
import { colorOf, gridLine, type Label, niceScale, type Scale, widest } from './common.ts';

export interface FunnelGeometry {
  fs: number;
  unit: string;
  lw: number;
  vw: number;
  barMax: number;
  pitch: number;
  w: number;
  h: number;
}

export function funnelGeometry(c: PlainChart, ctx: PanelCtx, fs: number, size: Point): FunnelGeometry {
  const { theme, measure, props } = ctx;
  const unit = props.unit ?? '';
  const n = Math.max(1, c.items.length);
  const lw = widest(
    ctx,
    c.items.map((it) => it.label),
    fs,
  );
  const vw = widest(
    ctx,
    c.items.map((it) => formatNumber(it.value, { unit })),
    fs,
    600,
  );
  const pctW = measure('100%', fs, 400, theme.mono);
  const barMax = Math.max(ctx.fs * 3, ctx.fs * 14 + size.x);
  const pitch = Math.max(fs * 1.8, fs * 2.2 + size.y / n);
  return { fs, unit, lw, vw, barMax, pitch, w: lw + 12 + barMax + 12 + vw + 10 + pctW, h: c.items.length * pitch };
}

export function renderFunnel(c: PlainChart, box: Box, ctx: PanelCtx, g: FunnelGeometry, label: Label): string {
  const T = ctx.theme;
  const { fs, pitch, barMax } = g;
  const out: string[] = [];
  const max =
    maxOf(
      c.items.map((it) => it.value),
      0,
    ) || 1;
  const first = c.items[0]?.value ?? 0;
  const cx = box.x + g.lw + 12 + barMax / 2;
  const width = (v: number) => Math.max(fs * 0.6, (Math.max(0, v) / max) * barMax);
  const gap = Math.min(fs * 0.25, pitch * 0.15);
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
      out.push(label(box.x + box.w, cy, `${Math.round((it.value / first) * 100)}%`, 'end', T.node.sub));
    }
  });
  return out.join('');
}

/** each waterfall bar's bottom and top; a total's value is the running total parsePlain kept */
function waterfallSpans(c: PlainChart): { from: number; to: number }[] {
  let run = 0;
  return c.items.map((it) => {
    const from = it.total ? 0 : run;
    run = it.total ? it.value : run + it.value;
    return { from, to: run };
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

export function waterfallGeometry(c: PlainChart, ctx: PanelCtx, fs: number, size: Point): WaterfallGeometry {
  const { props } = ctx;
  const unit = props.unit ?? '';
  const n = Math.max(1, c.items.length);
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
  const colW = Math.max(fs * 2.5, Math.max(fs * 3, lw + 12, vw + 12) + size.x / n);
  const plotH = Math.max(ctx.fs * 3, ctx.fs * 9 + size.y);
  return { fs, unit, spans, scale, colW, plotH, w: colW * c.items.length, h: plotH + fs * 4.5 };
}

export function renderWaterfall(c: PlainChart, box: Box, ctx: PanelCtx, g: WaterfallGeometry, label: Label): string {
  const T = ctx.theme;
  const { fs, scale } = g;
  const out: string[] = [];
  const top = box.y + fs * 1.6;
  const yAt = (v: number) => top + (1 - (v - scale.lo) / (scale.hi - scale.lo)) * g.plotH;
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
