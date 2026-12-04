/**
 * Bar, column, line and area charts with several series: an `axes:` line
 * names the categories and each series line gives a value per category.
 * Series sit side by side, or on top of each other with `stack`.
 */
import type { Box, PanelCtx, Point } from '../../plugin.ts';
import { bool, f } from '../../plugin.ts';
import { formatNumber, maxOf, minOf, pick } from '../shared.ts';
import type { SeriesChart } from '../chart.ts';
import {
  colorOf,
  drawLegend,
  gridLine,
  type Label,
  type Legend,
  LEGENDS,
  legendLayout,
  niceScale,
  numProp,
  paper,
  type Scale,
  widest,
} from './common.ts';

/** whether the series stack: `stack` on a bar, column or area chart */
export const stacks = (c: SeriesChart, props: Record<string, string>): boolean =>
  c.type !== 'line' && bool(props.stack, false);

/** each category's stacked bottoms and tops per series, positives up and negatives down */
function stackSpans(c: SeriesChart): [number, number][][] {
  return c.axes.map((_, j) => {
    let pos = 0;
    let neg = 0;
    return c.items.map((s) => {
      const v = s.values[j] ?? 0;
      if (v >= 0) {
        pos += v;
        return [pos - v, pos] as [number, number];
      }
      neg += v;
      return [neg - v, neg] as [number, number];
    });
  });
}

export interface XyGeometry extends Legend {
  fs: number;
  unit: string;
  stack: boolean;
  /** per category, each series' bottom and top when stacked */
  spans: [number, number][][];
  scale: Scale;
  tickW: number;
  tickFs: number;
  lw: number;
  plotW: number;
  plotH: number;
  catW: number;
  pitch: number;
  barMax: number;
}

export function xyGeometry(c: SeriesChart, ctx: PanelCtx, fs: number, size: Point): XyGeometry {
  const { props } = ctx;
  const unit = props.unit ?? '';
  const stack = stacks(c, props);
  const n = Math.max(1, c.axes.length);
  const s = Math.max(1, c.items.length);
  const spans = stack ? stackSpans(c) : [];
  const all = stack ? spans.flat(2) : c.items.flatMap((it) => it.values);
  const scale = niceScale(
    minOf(all, 0),
    maxOf(all, 0),
    numProp(props.ticks) ?? 5,
    numProp(props.min),
    numProp(props.max),
  );
  const tickFs = fs * 0.85;
  const tickW = widest(
    ctx,
    scale.ticks.map((t) => formatNumber(t, { unit })),
    tickFs,
  );
  const lw = widest(ctx, c.axes, fs);
  const horizontal = c.type === 'bar';
  let plotW: number;
  let plotH: number;
  let catW = 0;
  let pitch = 0;
  let barMax = 0;
  if (horizontal) {
    barMax = Math.max(ctx.fs * 3, ctx.fs * 14 + size.x);
    pitch = Math.max(fs * 1.6, (stack ? fs * 1.6 : s * fs * 1.1 + fs * 0.6) + size.y / n);
    plotW = lw + 12 + barMax + tickW / 2;
    plotH = n * pitch + fs * 1.8;
  } else {
    const groupW = stack || c.type !== 'column' ? fs * 2.4 : s * fs * 1.2 + fs;
    catW = Math.max(fs * 2.5, lw + 12, groupW) + size.x / n;
    plotW = tickW + 10 + catW * n;
    plotH = fs * 0.8 + Math.max(ctx.fs * 3, ctx.fs * 9 + size.y) + fs * 2;
  }
  const place = pick(props.legend, LEGENDS, c.items.length > 1 ? 'bottom' : 'none');
  const lg = legendLayout(
    c.items.map((it) => it.label),
    ctx,
    fs,
    plotW,
    plotH,
    place,
  );
  return { ...lg, fs, unit, stack, spans, scale, tickW, tickFs, lw, plotW, plotH, catW, pitch, barMax };
}

export function renderXy(c: SeriesChart, box: Box, ctx: PanelCtx, g: XyGeometry, label: Label): string {
  const T = ctx.theme;
  const { fs, scale } = g;
  const out: string[] = [];
  const t = (v: number) => (Math.min(scale.hi, Math.max(scale.lo, v)) - scale.lo) / (scale.hi - scale.lo);
  const tick = (v: number) => formatNumber(v, { unit: g.unit });
  const bg = paper(T);
  const colors = c.items.map((s, i) => colorOf(s, i, ctx, true));
  const seg = (x: number, y: number, w: number, h: number, color: string, rx: number) =>
    `<rect x="${f(x)}" y="${f(y)}" width="${f(Math.max(1, w))}" height="${f(Math.max(1, h))}" rx="${rx}" fill="${color}"${g.stack ? ` stroke="${bg}" stroke-width="1"` : ''}/>`;

  if (c.type === 'bar') {
    const bx = box.x + g.lw + 12;
    const xAt = (v: number) => bx + t(v) * g.barMax;
    const bottom = box.y + c.axes.length * g.pitch;
    for (const v of scale.ticks) {
      out.push(gridLine(T, xAt(v), box.y, xAt(v), bottom));
      out.push(label(xAt(v), bottom + fs * 0.9, tick(v), 'middle', T.node.sub, 400, g.tickFs));
    }
    c.axes.forEach((a, j) => {
      const cy = box.y + j * g.pitch + g.pitch / 2;
      out.push(label(bx - 12, cy, a, 'end', T.node.sub));
      if (g.stack) {
        const h = fs * 1.1;
        c.items.forEach((s, i) => {
          const [v0, v1] = g.spans[j][i];
          const x0 = Math.min(xAt(v0), xAt(v1));
          out.push(seg(x0, cy - h / 2, Math.abs(xAt(v1) - xAt(v0)), h, colors[i], 1.5));
        });
        return;
      }
      const h = Math.min(fs * 1.1, (g.pitch - fs * 0.6) / c.items.length);
      const top = cy - (h * c.items.length) / 2;
      c.items.forEach((s, i) => {
        const v = s.values[j] ?? 0;
        const x0 = Math.min(xAt(0), xAt(v));
        out.push(seg(x0, top + i * h + 0.5, Math.abs(xAt(v) - xAt(0)), h - 1, colors[i], 2));
      });
    });
    out.push(
      `<path d="M${f(xAt(0))},${f(box.y)}V${f(bottom)}" stroke="${T.node.stroke}" stroke-width="1"/>`,
      drawLegend(c.items, box, ctx, g, g.plotW, g.plotH, fs, label),
    );
    return out.join('');
  }

  const left = box.x + g.tickW + 10;
  const top = box.y + fs * 0.8;
  const plotH = g.plotH - fs * 2.8;
  const right = left + g.catW * c.axes.length;
  const xAt = (j: number) => left + g.catW * (j + 0.5);
  const yAt = (v: number) => top + (1 - t(v)) * plotH;
  for (const v of scale.ticks) {
    out.push(gridLine(T, left, yAt(v), right, yAt(v)));
    out.push(label(left - 10, yAt(v), tick(v), 'end', T.node.sub, 400, g.tickFs));
  }
  if (c.type === 'column') {
    c.axes.forEach((_, j) => {
      if (g.stack) {
        const bw = Math.min(g.catW * 0.62, fs * 3.2);
        c.items.forEach((s, i) => {
          const [v0, v1] = g.spans[j][i];
          const y0 = Math.min(yAt(v0), yAt(v1));
          out.push(seg(xAt(j) - bw / 2, y0, bw, Math.abs(yAt(v1) - yAt(v0)), colors[i], 1.5));
        });
        return;
      }
      const gw = Math.min(g.catW * 0.8, c.items.length * fs * 1.6);
      const bw = gw / c.items.length;
      c.items.forEach((s, i) => {
        const v = s.values[j] ?? 0;
        const y0 = Math.min(yAt(0), yAt(v));
        out.push(seg(xAt(j) - gw / 2 + i * bw + 0.5, y0, bw - 1, Math.abs(yAt(v) - yAt(0)), colors[i], 2));
      });
    });
  } else {
    // area and line: one path per series; stacked areas fill between running totals
    const shapes = c.items.map((s, i) => {
      const color = colors[i];
      const tops = c.axes.map((_, j) => (g.stack ? g.spans[j][i][1] : (s.values[j] ?? 0)));
      const bottoms = c.axes.map((_, j) => (g.stack ? g.spans[j][i][0] : 0));
      const pts = tops.map((v, j) => `${f(xAt(j))},${f(yAt(v))}`);
      const back = bottoms.map((v, j) => `${f(xAt(j))},${f(yAt(v))}`).reverse();
      const fill =
        c.type === 'area'
          ? `<path d="M${pts.join('L')}L${back.join('L')}Z" fill="${color}" opacity="${g.stack ? 0.55 : 0.2}"/>`
          : '';
      const line = `<path d="M${pts.join('L')}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
      const dots =
        c.type === 'line'
          ? tops
              .map(
                (v, j) =>
                  `<circle cx="${f(xAt(j))}" cy="${f(yAt(v))}" r="${f(fs * 0.3)}" fill="${bg}" stroke="${color}" stroke-width="2"/>`,
              )
              .join('')
          : '';
      return { fill, line: line + dots };
    });
    // fills first, so no series' line hides under another's area
    out.push(...shapes.map((s) => s.fill), ...shapes.map((s) => s.line));
  }
  out.push(`<path d="M${f(left)},${f(yAt(0))}H${f(right)}" stroke="${T.node.stroke}" stroke-width="1"/>`);
  c.axes.forEach((a, j) => out.push(label(xAt(j), top + plotH + fs * 1.1, a, 'middle', T.node.sub)));
  out.push(drawLegend(c.items, box, ctx, g, g.plotW, g.plotH, fs, label));
  return out.join('');
}
