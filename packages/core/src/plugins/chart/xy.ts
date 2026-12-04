/**
 * Bar, column, line and area charts with several series: an `axes:` line
 * names the categories and each series line gives a value per category.
 * Series sit side by side, or on top of each other with `stack`.
 */
import type { Box, PanelCtx, Point } from '../../plugin.ts';
import { bool, f, num } from '../../plugin.ts';
import { formatNumber, maxOf, minOf, paper, pick } from '../shared.ts';
import { readsProp, type SeriesChart } from '../chart.ts';
import {
  colorOf,
  drawLegend,
  gridLine,
  type Label,
  type Legend,
  LEGENDS,
  legendLayout,
  niceScale,
  type Scale,
  TICK,
  widest,
} from './common.ts';
import { gripId, type Grip } from './common.ts';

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

export function xyGeometry(c: SeriesChart, ctx: PanelCtx, fs: number, size: Point): XyGeometry {
  const { props } = ctx;
  const unit = props.unit ?? '';
  const stack = readsProp(c, 'stack') && bool(props.stack, false);
  const n = Math.max(1, c.axes.length);
  const s = Math.max(1, c.items.length);
  const spans = stack ? stackSpans(c) : [];
  const all = stack ? spans.flat(2) : c.items.flatMap((it) => it.values);
  const scale = niceScale(minOf(all, 0), maxOf(all, 0), num(props.ticks) ?? 5, num(props.min), num(props.max));
  const tickW = widest(
    ctx,
    scale.ticks.map((t) => formatNumber(t, { unit })),
    fs * TICK,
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
  return { ...lg, unit, stack, spans, scale, tickW, lw, catW, pitch, barMax };
}

/** where `v` falls on `scale`, from 0 at its low end to 1 at its high end, held inside */
const share = (scale: Scale, v: number) =>
  (Math.min(scale.hi, Math.max(scale.lo, v)) - scale.lo) / (scale.hi - scale.lo);

/** the height of one series' bar in a group of side by side bars */
const barH = (c: SeriesChart, g: XyGeometry) => Math.min(g.fs * 1.1, (g.pitch - g.fs * 0.6) / c.items.length);

/** the width of a group of side by side columns */
const groupW = (c: SeriesChart, g: XyGeometry) => Math.min(g.catW * 0.8, c.items.length * g.fs * 1.6);

/** the height of the plot of columns, lines or areas, between the top margin and the category labels */
const innerH = (g: XyGeometry) => g.plotH - g.fs * 2.8;

export function renderXy(c: SeriesChart, box: Box, ctx: PanelCtx, g: XyGeometry, label: Label): string {
  const T = ctx.theme;
  const { fs, scale } = g;
  const tickFs = fs * TICK;
  const out: string[] = [];
  const t = (v: number) => share(scale, v);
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
      out.push(label(xAt(v), bottom + fs * 0.9, tick(v), 'middle', T.node.sub, 400, tickFs));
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
      const h = barH(c, g);
      const top = cy - (h * c.items.length) / 2;
      c.items.forEach((s, i) => {
        const v = s.values[j] ?? 0;
        const x0 = Math.min(xAt(0), xAt(v));
        out.push(seg(x0, top + i * h + 0.5, Math.abs(xAt(v) - xAt(0)), h - 1, colors[i], 2));
      });
    });
    out.push(
      `<path d="M${f(xAt(0))},${f(box.y)}V${f(bottom)}" stroke="${T.node.stroke}" stroke-width="1"/>`,
      drawLegend(c.items, box, ctx, g, label),
    );
    return out.join('');
  }

  const left = box.x + g.tickW + 10;
  const top = box.y + fs * 0.8;
  const plotH = innerH(g);
  const right = left + g.catW * c.axes.length;
  const xAt = (j: number) => left + g.catW * (j + 0.5);
  const yAt = (v: number) => top + (1 - t(v)) * plotH;
  for (const v of scale.ticks) {
    out.push(gridLine(T, left, yAt(v), right, yAt(v)));
    out.push(label(left - 10, yAt(v), tick(v), 'end', T.node.sub, 400, tickFs));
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
      const gw = groupW(c, g);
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
  out.push(drawLegend(c.items, box, ctx, g, label));
  return out.join('');
}

/**
 * each value's end drags it: a bar's end left and right, a column's top or a
 * line's point up and down; stacked, the end of the series' segment
 */
export function xyGrips(c: SeriesChart, g: XyGeometry): Grip[] {
  const { fs, scale } = g;
  const per = scale.hi - scale.lo;
  const end = (k: number, j: number) => (g.stack ? g.spans[j][k][1] : (c.items[k].values[j] ?? 0));
  const out: Grip[] = [];
  c.items.forEach((s, k) =>
    c.axes.forEach((_, j) => {
      if (s.values[j] === undefined) {
        return;
      }
      const at =
        c.type === 'bar'
          ? {
              x: g.lw + 12 + share(scale, end(k, j)) * g.barMax,
              y: (j + 0.5) * g.pitch + (g.stack ? 0 : (k + 0.5 - c.items.length / 2) * barH(c, g)),
              axis: 'x' as const,
              moves: [{ j, ax: per / g.barMax, ay: 0 }],
            }
          : {
              x:
                g.tickW +
                10 +
                g.catW * (j + 0.5) +
                (c.type === 'column' && !g.stack
                  ? (k + 0.5 - c.items.length / 2) * (groupW(c, g) / c.items.length)
                  : 0),
              y: fs * 0.8 + (1 - share(scale, end(k, j))) * innerH(g),
              axis: 'y' as const,
              moves: [{ j, ax: 0, ay: -per / innerH(g) }],
            };
      out.push({ part: gripId(k, j), k, ...at });
    }),
  );
  return out;
}
