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

export const geometry: (diagram: Timing, ctx: PanelCtx) => Geometry = perPass(function geometry(
  diagram: Timing,
  ctx: PanelCtx,
): Geometry {
  const { measure, theme } = ctx;
  const fs = ctx.fs * 0.85;
  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const steps = Math.max(1, diagram.steps);
  const names = diagram.lanes.map((lane) => segsW(parseInline(lane.name), fs, theme.mono, measure, 600));
  const nameW = diagram.lanes.length ? maxOf(names, 0) + fs * 1.2 : 0;
  const stepW = Math.max(fs * 0.8, fs * 2 * diagram.step + size.x / steps);
  const waveH = fs * 1.5;
  const lanes = Math.max(1, diagram.lanes.length);
  const pitch = Math.max(waveH + fs * 0.4, waveH + fs * 0.9 + size.y / lanes);
  const top =
    (diagram.ticks ? fs * 1.2 : 0) +
    (diagram.markers.length ? fs * 1.4 : 0) +
    (diagram.ticks || diagram.markers.length ? fs * 0.2 : 0);
  const sepH = fs * 0.9;
  const ys: number[] = [];
  const seps: number[] = [];
  let y = top;
  const gap = (count: number) => {
    for (let i = 0; i < count; i++, y += sepH) {
      seps.push(y);
    }
  };
  for (const lane of diagram.lanes) {
    gap(lane.seps);
    ys.push(y);
    y += pitch;
  }
  gap(diagram.seps);
  return { fs, nameW, stepW, waveH, pitch, top, ys, seps, w: nameW + steps * stepW, h: y };
});

/** the lane's line color: its own tone, else the theme accent */
const laneInk = (lane: Lane, theme: Theme) => inkColor(lane.tone, theme, theme.accent);

/** marker `at` dragged `dx` pixels, snapped to a whole step inside the wave */
export const dragStep = (at: number, dx: number, geo: Geometry, steps: number): number =>
  Math.min(Math.max(1, steps), Math.max(0, Math.round(at + dx / geo.stepW)));

/** lane `k` of `count` dragged `dy` pixels: the lane index it lands on */
export const dragLane = (k: number, dy: number, geo: Geometry, count: number): number =>
  Math.min(count - 1, Math.max(0, k + Math.round(dy / geo.pitch)));

const twoLine = (kind: Piece['kind']) => kind === 'x' || kind === 'data';

export function renderTiming(diagram: Timing, box: Box, ctx: PanelCtx): string {
  const theme = ctx.theme;
  const geo = geometry(diagram, ctx);
  const { fs, stepW, nameW } = geo;
  const id = `${ctx.idPrefix ?? 'tm'}-timing`;
  const x0 = box.x + nameW;
  const xAt = (step: number) => x0 + step * stepW;
  const out: string[] = [];
  const text = labeler(theme, fs);
  const grid = theme.group.stroke;
  const hatch = theme.node.sub;
  out.push(
    `<defs><pattern id="${id}-hatch" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="5" stroke="${hatch}" stroke-width="1.2" stroke-opacity="0.55"/></pattern></defs>`,
  );
  const steps = Math.max(1, diagram.steps);
  const gridTop = box.y + geo.top;
  const gridBot = box.y + geo.h;
  // the step grid, faint and dashed
  const lines: string[] = [];
  for (let step = 0; step <= steps; step++) {
    lines.push(`M${f(xAt(step))},${f(gridTop)}V${f(gridBot)}`);
  }
  out.push(
    `<path d="${lines.join('')}" fill="none" stroke="${grid}" stroke-width="0.75" stroke-dasharray="2 3" stroke-opacity="0.7"/>`,
  );
  if (diagram.ticks) {
    const ty = gridTop - fs * 0.75;
    for (let step = 0; step <= steps; step++) {
      out.push(text(xAt(step), ty, String(step), 'middle', theme.node.sub, 400, fs * 0.62));
    }
  }
  // the `---` gaps, each drawn in reading order before the lane below it
  let next = 0;
  const seps = (count: number) =>
    geo.seps.slice(next, (next += count)).forEach((sy) => {
      const my = box.y + sy + fs * 0.45;
      out.push(`<path d="M${f(box.x)},${f(my)}H${f(xAt(steps))}" fill="none" stroke="${grid}" stroke-width="1"/>`);
    });
  diagram.lanes.forEach((lane, k) => {
    seps(lane.seps);
    // a lane being dragged follows the pointer
    const y = box.y + geo.ys[k] + (ctx.offsets[lane.id]?.x ?? 0);
    const top = y + (geo.pitch - geo.waveH) / 2;
    const ink = laneInk(lane, theme);
    out.push(
      text(box.x, top + geo.waveH / 2, plainText(lane.name), 'start', theme.node.text, 600),
      wave(lane, top, geo, xAt, ink, theme, id, ctx, text),
    );
  });
  seps(diagram.seps);
  for (const marker of diagram.markers) {
    // a marker being dragged previews its snapped step
    const dx = ctx.offsets[marker.id]?.x;
    const x = xAt(dx ? dragStep(marker.at, dx, geo, steps) : Math.min(marker.at, steps));
    const ink = inkColor(marker.tone, theme, theme.accent);
    out.push(
      `<path d="M${f(x)},${f(diagram.ticks ? gridTop : box.y + fs * 1.2)}V${f(gridBot)}" fill="none" stroke="${ink}" stroke-width="1.25" stroke-dasharray="4 3"/>`,
    );
    if (marker.label) {
      out.push(text(x, box.y + fs * 0.6, marker.label, 'middle', ink, 600, fs * 0.8));
    }
  }
  return out.join('');
}

/** one lane's wave: data fills and hatching, then the lines, edges, gaps and labels */
function wave(
  lane: Lane,
  top: number,
  geo: Geometry,
  xAt: (step: number) => number,
  ink: string,
  theme: Theme,
  id: string,
  ctx: PanelCtx,
  text: Label,
): string {
  const { fs, waveH, stepW } = geo;
  const yH = top;
  const yL = top + waveH;
  const yM = top + waveH / 2;
  const slope = Math.min(stepW * 0.12, fs * 0.35);
  const level = (piece: Piece) => (piece.kind === 'hi' ? yH : piece.kind === 'lo' ? yL : yM);
  const pieces = lane.pieces;
  /** half the slope at the edge into piece k (0 at the wave's ends and into `l`/`h`) */
  const half = (k: number) => (k <= 0 || k >= pieces.length || pieces[k].sharp ? 0 : slope / 2);
  const fills: string[] = [];
  const path: string[] = [];
  const labels: string[] = [];
  const arrows: string[] = [];
  pieces.forEach((piece, k) => {
    const startX = xAt(piece.from);
    const endX = xAt(piece.to);
    const halfLeft = half(k);
    const halfRight = half(k + 1);
    const prev = pieces[k - 1];
    const next = pieces[k + 1];
    if (twoLine(piece.kind)) {
      // the outline: a hexagon whose tips meet the neighbours' edges
      const left = !prev
        ? [`${f(startX)},${f(yM)}`]
        : twoLine(prev.kind)
          ? [`${f(startX)},${f(yM)}`]
          : [`${f(startX - halfLeft)},${f(level(prev))}`];
      const right = !next
        ? [`${f(endX)},${f(yM)}`]
        : twoLine(next.kind)
          ? [`${f(endX)},${f(yM)}`]
          : [`${f(endX + halfRight)},${f(level(next))}`];
      const lx = !prev ? startX + slope / 2 : startX + halfLeft;
      const rx = !next ? endX - slope / 2 : endX - halfRight;
      const poly = [
        ...left,
        `${f(lx)},${f(yH)}`,
        `${f(rx)},${f(yH)}`,
        ...right,
        `${f(rx)},${f(yL)}`,
        `${f(lx)},${f(yL)}`,
      ];
      const fill = piece.kind === 'x' ? `url(#${id}-hatch)` : chipColors(piece.tone ?? lane.tone, theme).fill;
      fills.push(
        `<polygon points="${poly.join(' ')}" fill="${fill}"${piece.kind === 'data' ? ' fill-opacity="0.85"' : ''}/>`,
      );
      path.push(`M${left[0]}L${f(lx)},${f(yH)}H${f(rx)}L${right[0]}L${f(rx)},${f(yL)}H${f(lx)}Z`);
      if (piece.label) {
        const room = rx - lx - fs * 0.2;
        const lfs = fs * 0.75;
        const fits = (candidate: string) => ctx.measure(candidate, lfs, 400, theme.mono) <= room;
        const shown = fits(piece.label) ? piece.label : ellipsize(piece.label, fits);
        if (shown) {
          labels.push(text((startX + endX) / 2, yM, shown, 'middle', theme.node.text, 400, lfs));
        }
      }
      return;
    }
    const y = level(piece);
    // the edge into this piece from a single-line neighbour (a two-line one draws its own)
    const from =
      prev && !twoLine(prev.kind)
        ? `M${f(startX - halfLeft)},${f(level(prev))}L${f(startX + halfLeft)},${f(y)}`
        : `M${f(startX + halfLeft)},${f(y)}`;
    const end = next && twoLine(next.kind) ? endX - halfRight : endX - (next ? halfRight : 0);
    path.push(`${from}H${f(end)}`);
    if (piece.arrow && prev) {
      const ax = startX;
      const dir = piece.kind === 'hi' ? -1 : 1;
      const ay = yM + dir * fs * 0.1;
      const aw = fs * 0.28;
      arrows.push(
        `<path d="M${f(ax - aw)},${f(ay - dir * aw)}L${f(ax)},${f(ay)}L${f(ax + aw)},${f(ay - dir * aw)}" fill="none" stroke="${ink}" stroke-width="${f(theme.edgeWidth)}" stroke-linecap="round" stroke-linejoin="round"/>`,
      );
    }
  });
  // a `|` break: two slanted strokes over the wave
  const breaks = lane.gaps.map((gap) => {
    const x = xAt(gap + 0.5);
    const unit = fs * 0.25;
    const pts = `M${f(x - unit * 1.6)},${f(yL + fs * 0.25)}L${f(x - unit * 0.2)},${f(yH - fs * 0.25)}M${f(x + unit * 0.2)},${f(yL + fs * 0.25)}L${f(x + unit * 1.6)},${f(yH - fs * 0.25)}`;
    return `<path d="${pts}" fill="none" stroke="${theme.node.sub}" stroke-width="1"/>`;
  });
  return (
    fills.join('') +
    `<path d="${path.join('')}" fill="none" stroke="${ink}" stroke-width="${f(theme.edgeWidth)}" stroke-linejoin="round"/>` +
    arrows.join('') +
    labels.join('') +
    breaks.join('')
  );
}
