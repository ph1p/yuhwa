/** Timing geometry and drawing. */
import type { Box, PanelCtx, Theme } from '../../plugin.ts';
import { f, inkColor, parseInline, perPass, plainText, segsW } from '../../plugin.ts';
import { chipColors, ellipsize, type Label, labeler, maxOf } from '../shared.ts';
import type { Lane, Piece, Timing } from './parse.ts';

export interface Geometry {
  fs: number;
  /** width of the name column */
  nameW: number;
  /** width of one step */
  stepW: number;
  /** height of the wave inside a lane, and the lane pitch */
  waveH: number;
  pitch: number;
  /** room above the first lane for markers and tick numbers */
  top: number;
  /** each lane's top */
  ys: number[];
  /** each `---` gap's top */
  seps: number[];
  w: number;
  /** the bottom of the last lane */
  h: number;
}

export const geometry: (t: Timing, ctx: PanelCtx) => Geometry = perPass(function geometry(
  t: Timing,
  ctx: PanelCtx,
): Geometry {
  const { measure, theme } = ctx;
  const fs = ctx.fs * 0.85;
  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const steps = Math.max(1, t.steps);
  const names = t.lanes.map((l) => segsW(parseInline(l.name), fs, theme.mono, measure, 600));
  const nameW = t.lanes.length ? maxOf(names, 0) + fs * 1.2 : 0;
  const stepW = Math.max(fs * 0.8, fs * 2 * t.step + size.x / steps);
  const waveH = fs * 1.5;
  const lanes = Math.max(1, t.lanes.length);
  const pitch = Math.max(waveH + fs * 0.4, waveH + fs * 0.9 + size.y / lanes);
  const top =
    (t.ticks ? fs * 1.2 : 0) + (t.markers.length ? fs * 1.4 : 0) + (t.ticks || t.markers.length ? fs * 0.2 : 0);
  const sepH = fs * 0.9;
  const ys: number[] = [];
  const seps: number[] = [];
  let y = top;
  const gap = (n: number) => {
    for (let i = 0; i < n; i++, y += sepH) {
      seps.push(y);
    }
  };
  for (const l of t.lanes) {
    gap(l.seps);
    ys.push(y);
    y += pitch;
  }
  gap(t.seps);
  return { fs, nameW, stepW, waveH, pitch, top, ys, seps, w: nameW + steps * stepW, h: y };
});

/** the lane's line colour: its own tone, else the theme accent */
const laneInk = (l: Lane, T: Theme) => inkColor(l.tone, T, T.accent);

/** marker `at` dragged `dx` pixels, snapped to a whole step inside the wave */
export const dragStep = (at: number, dx: number, G: Geometry, steps: number): number =>
  Math.min(Math.max(1, steps), Math.max(0, Math.round(at + dx / G.stepW)));

/** lane `k` of `n` dragged `dy` pixels: the lane index it lands on */
export const dragLane = (k: number, dy: number, G: Geometry, n: number): number =>
  Math.min(n - 1, Math.max(0, k + Math.round(dy / G.pitch)));

const twoLine = (k: Piece['kind']) => k === 'x' || k === 'data';

export function renderTiming(t: Timing, box: Box, ctx: PanelCtx): string {
  const T = ctx.theme;
  const G = geometry(t, ctx);
  const { fs, stepW, nameW } = G;
  const id = `${ctx.idPrefix ?? 'tm'}-timing`;
  const x0 = box.x + nameW;
  const xAt = (s: number) => x0 + s * stepW;
  const out: string[] = [];
  const text = labeler(T, fs);
  const grid = T.group.stroke;
  const hatch = T.node.sub;
  out.push(
    `<defs><pattern id="${id}-hatch" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="5" stroke="${hatch}" stroke-width="1.2" stroke-opacity="0.55"/></pattern></defs>`,
  );
  const steps = Math.max(1, t.steps);
  const gridTop = box.y + G.top;
  const gridBot = box.y + G.h;
  // the step grid, faint and dashed
  const lines: string[] = [];
  for (let s = 0; s <= steps; s++) {
    lines.push(`M${f(xAt(s))},${f(gridTop)}V${f(gridBot)}`);
  }
  out.push(
    `<path d="${lines.join('')}" fill="none" stroke="${grid}" stroke-width="0.75" stroke-dasharray="2 3" stroke-opacity="0.7"/>`,
  );
  if (t.ticks) {
    const ty = gridTop - fs * 0.75;
    for (let s = 0; s <= steps; s++) {
      out.push(text(xAt(s), ty, String(s), 'middle', T.node.sub, 400, fs * 0.62));
    }
  }
  // the `---` gaps, each drawn in reading order before the lane below it
  let next = 0;
  const seps = (n: number) =>
    G.seps.slice(next, (next += n)).forEach((sy) => {
      const my = box.y + sy + fs * 0.45;
      out.push(`<path d="M${f(box.x)},${f(my)}H${f(xAt(steps))}" fill="none" stroke="${grid}" stroke-width="1"/>`);
    });
  t.lanes.forEach((lane, k) => {
    seps(lane.seps);
    // a lane being dragged follows the pointer
    const y = box.y + G.ys[k] + (ctx.offsets[lane.id]?.x ?? 0);
    const top = y + (G.pitch - G.waveH) / 2;
    const ink = laneInk(lane, T);
    out.push(
      text(box.x, top + G.waveH / 2, plainText(lane.name), 'start', T.node.text, 600),
      wave(lane, top, G, xAt, ink, T, id, ctx, text),
    );
  });
  seps(t.seps);
  for (const mk of t.markers) {
    // a marker being dragged previews its snapped step
    const dx = ctx.offsets[mk.id]?.x;
    const x = xAt(dx ? dragStep(mk.at, dx, G, steps) : Math.min(mk.at, steps));
    const ink = inkColor(mk.tone, T, T.accent);
    out.push(
      `<path d="M${f(x)},${f(t.ticks ? gridTop : box.y + fs * 1.2)}V${f(gridBot)}" fill="none" stroke="${ink}" stroke-width="1.25" stroke-dasharray="4 3"/>`,
    );
    if (mk.label) {
      out.push(text(x, box.y + fs * 0.6, mk.label, 'middle', ink, 600, fs * 0.8));
    }
  }
  return out.join('');
}

/** one lane's wave: data fills and hatching, then the lines, edges, gaps and labels */
function wave(
  lane: Lane,
  top: number,
  G: Geometry,
  xAt: (s: number) => number,
  ink: string,
  T: Theme,
  id: string,
  ctx: PanelCtx,
  text: Label,
): string {
  const { fs, waveH, stepW } = G;
  const yH = top;
  const yL = top + waveH;
  const yM = top + waveH / 2;
  const s = Math.min(stepW * 0.12, fs * 0.35);
  const level = (p: Piece) => (p.kind === 'hi' ? yH : p.kind === 'lo' ? yL : yM);
  const ps = lane.pieces;
  /** half the slope at the edge into piece k (0 at the wave's ends and into `l`/`h`) */
  const half = (k: number) => (k <= 0 || k >= ps.length || ps[k].sharp ? 0 : s / 2);
  const fills: string[] = [];
  const d: string[] = [];
  const labels: string[] = [];
  const arrows: string[] = [];
  ps.forEach((p, k) => {
    const a = xAt(p.from);
    const b = xAt(p.to);
    const hl = half(k);
    const hr = half(k + 1);
    const prev = ps[k - 1];
    const next = ps[k + 1];
    if (twoLine(p.kind)) {
      // the outline: a hexagon whose tips meet the neighbours' edges
      const left = !prev
        ? [`${f(a)},${f(yM)}`]
        : twoLine(prev.kind)
          ? [`${f(a)},${f(yM)}`]
          : [`${f(a - hl)},${f(level(prev))}`];
      const right = !next
        ? [`${f(b)},${f(yM)}`]
        : twoLine(next.kind)
          ? [`${f(b)},${f(yM)}`]
          : [`${f(b + hr)},${f(level(next))}`];
      const lx = !prev ? a + s / 2 : a + hl;
      const rx = !next ? b - s / 2 : b - hr;
      const poly = [
        ...left,
        `${f(lx)},${f(yH)}`,
        `${f(rx)},${f(yH)}`,
        ...right,
        `${f(rx)},${f(yL)}`,
        `${f(lx)},${f(yL)}`,
      ];
      const fill = p.kind === 'x' ? `url(#${id}-hatch)` : chipColors(p.tone ?? lane.tone, T).fill;
      fills.push(
        `<polygon points="${poly.join(' ')}" fill="${fill}"${p.kind === 'data' ? ' fill-opacity="0.85"' : ''}/>`,
      );
      d.push(`M${left[0]}L${f(lx)},${f(yH)}H${f(rx)}L${right[0]}L${f(rx)},${f(yL)}H${f(lx)}Z`);
      if (p.label) {
        const w = rx - lx - fs * 0.2;
        const lfs = fs * 0.75;
        const fits = (c: string) => ctx.measure(c, lfs, 400, T.mono) <= w;
        const shown = fits(p.label) ? p.label : ellipsize(p.label, fits);
        if (shown) {
          labels.push(text((a + b) / 2, yM, shown, 'middle', T.node.text, 400, lfs));
        }
      }
      return;
    }
    const y = level(p);
    // the edge into this piece from a single-line neighbour (a two-line one draws its own)
    const from =
      prev && !twoLine(prev.kind) ? `M${f(a - hl)},${f(level(prev))}L${f(a + hl)},${f(y)}` : `M${f(a + hl)},${f(y)}`;
    const end = next && twoLine(next.kind) ? b - hr : b - (next ? hr : 0);
    d.push(`${from}H${f(end)}`);
    if (p.arrow && prev) {
      const ax = a;
      const dir = p.kind === 'hi' ? -1 : 1;
      const ay = yM + dir * fs * 0.1;
      const aw = fs * 0.28;
      arrows.push(
        `<path d="M${f(ax - aw)},${f(ay - dir * aw)}L${f(ax)},${f(ay)}L${f(ax + aw)},${f(ay - dir * aw)}" fill="none" stroke="${ink}" stroke-width="${f(T.edgeWidth)}" stroke-linecap="round" stroke-linejoin="round"/>`,
      );
    }
  });
  // a `|` break: two slanted strokes over the wave
  const breaks = lane.gaps.map((g) => {
    const x = xAt(g + 0.5);
    const w = fs * 0.25;
    const pts = `M${f(x - w * 1.6)},${f(yL + fs * 0.25)}L${f(x - w * 0.2)},${f(yH - fs * 0.25)}M${f(x + w * 0.2)},${f(yL + fs * 0.25)}L${f(x + w * 1.6)},${f(yH - fs * 0.25)}`;
    return `<path d="${pts}" fill="none" stroke="${T.node.sub}" stroke-width="1"/>`;
  });
  return (
    fills.join('') +
    `<path d="${d.join('')}" fill="none" stroke="${ink}" stroke-width="${f(T.edgeWidth)}" stroke-linejoin="round"/>` +
    arrows.join('') +
    labels.join('') +
    breaks.join('')
  );
}
