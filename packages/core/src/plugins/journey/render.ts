/** Journey geometry and drawing. */
import type { Box, PanelCtx, Theme } from '../../plugin.ts';
import { esc, f, inkColor, perPass, ramp, resolveColor } from '../../plugin.ts';
import { ellipsize, maxOf, seriesTone } from '../shared.ts';
import { type JTask, type Journey, MAX_SCORE, MIN_SCORE } from './parse.ts';

/** the most lines a task label wraps to */
const MAX_LINES = 3;

/** the tone of a score: red for 1 up to green for 5 */
const SCORE_TONES = ['red', 'orange', 'amber', 'lime', 'green'];

export interface Geometry {
  fs: number;
  /** the score axis labels' column */
  gutter: number;
  colW: number;
  bandH: number;
  plotTop: number;
  plotBottom: number;
  /** pixels per score point */
  step: number;
  faceR: number;
  /** each task's label lines */
  labels: string[][];
  labelTop: number;
  lineH: number;
  /** the row of actor dots; NaN when no task has actors */
  actorY: number;
  legend: { x: number; y: number; name: string; tone: string }[];
  /** the score each task shows, its drag preview included */
  scores: number[];
  w: number;
  h: number;
}

const clampScore = (s: number) => Math.min(MAX_SCORE, Math.max(MIN_SCORE, s));

/** the score a task shows after a drag of `dy` pixels (down is positive), snapped to whole points */
export const dragScore = (score: number, dy: number, step: number): number => clampScore(Math.round(score - dy / step));

/** words into lines no wider than `maxW`; the last line ellipsized */
function wrap(text: string, maxW: number, width: (s: string) => number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (let k = 0; k < words.length; k++) {
    const next = cur ? `${cur} ${words[k]}` : words[k];
    if (!cur || width(next) <= maxW) {
      cur = next;
      continue;
    }
    if (lines.length === MAX_LINES - 1) {
      cur = `${cur} ${words.slice(k).join(' ')}`;
      break;
    }
    lines.push(cur);
    cur = words[k];
  }
  if (cur) {
    lines.push(cur);
  }
  return lines.map((l) => (width(l) <= maxW ? l : ellipsize(l, (c) => width(c) <= maxW) || l.slice(0, 1)));
}

export const actorTone = (j: Journey, name: string): string => seriesTone(undefined, j.actors.indexOf(name));

export const geometry: (j: Journey, ctx: PanelCtx) => Geometry = perPass(function geometry(
  j: Journey,
  ctx: PanelCtx,
): Geometry {
  const { measure, theme } = ctx;
  const fs = ctx.fs * 0.85;
  const width = (s: string, size = fs, weight = 400) => measure(s, size, weight, theme.mono);
  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const n = Math.max(1, j.tasks.length);
  const gutter = fs * 1.8;
  const dot = fs * 0.32;
  const actorRowW = maxOf(
    j.tasks.map((t) => t.actors.length * dot * 2.8),
    0,
  );
  const labelW = maxOf(
    j.tasks.map((t) => width(t.label)),
    0,
  );
  const colW = Math.max(fs * 4, Math.max(fs * 5.5, Math.min(fs * 9, labelW + fs * 1.2), actorRowW + fs) + size.x / n);
  const bandH = j.sections.length ? fs * 2 : 0;
  const faceR = j.faces ? fs * 0.85 : fs * 0.4;
  const plotTop = bandH + (bandH ? fs * 0.4 : 0);
  const plotH = Math.max(fs * 5, fs * 9 + size.y);
  const step = plotH / (MAX_SCORE - MIN_SCORE);
  const plotBottom = plotTop + plotH + (faceR + fs * 0.5) * 2;
  const labels = j.tasks.map((t) => wrap(t.label, colW - fs * 0.6, (s) => width(s)));
  const lineH = fs * 1.25;
  const labelTop = plotBottom + fs * 0.4;
  let y =
    labelTop +
    maxOf(
      labels.map((l) => l.length),
      0,
    ) *
      lineH;
  const actorY = j.tasks.some((t) => t.actors.length) ? y + fs * 0.6 : NaN;
  if (!Number.isNaN(actorY)) {
    y = actorY + fs * 0.6;
  }
  const plotW = n * colW;
  let w = gutter + plotW;
  const legend: Geometry['legend'] = [];
  const items = j.legend === 'none' ? [] : j.actors.map((name) => ({ name, tone: actorTone(j, name) }));
  if (items.length && j.legend === 'right') {
    const x = w + fs * 1.4;
    let ly = plotTop + fs * 0.6;
    for (const it of items) {
      legend.push({ x, y: ly, ...it });
      ly += fs * 1.5;
    }
    w =
      x +
      maxOf(
        items.map((it) => dot * 2 + fs * 0.5 + width(it.name)),
        0,
      );
    y = Math.max(y, ly);
  } else if (items.length) {
    // rows of `● name`, wrapped to the plot's width
    const rows: (typeof items)[] = [[]];
    let rowW = 0;
    const itemW = (name: string) => dot * 2 + fs * 0.5 + width(name);
    for (const it of items) {
      const iw = itemW(it.name);
      if (rows[rows.length - 1].length && rowW + fs * 1.2 + iw > plotW) {
        rows.push([]);
        rowW = 0;
      }
      rows[rows.length - 1].push(it);
      rowW += (rowW ? fs * 1.2 : 0) + iw;
    }
    let ly = y + fs * 1.2;
    for (const row of rows) {
      const rw = row.reduce((s, it) => s + itemW(it.name), 0) + fs * 1.2 * (row.length - 1);
      let x = gutter + Math.max(0, (plotW - rw) / 2);
      for (const it of row) {
        legend.push({ x, y: ly, ...it });
        x += itemW(it.name) + fs * 1.2;
      }
      w = Math.max(w, x - fs * 1.2);
      ly += fs * 1.5;
    }
    y = ly - fs * 0.6;
  }
  const scores = j.tasks.map((t) => {
    const dy = ctx.offsets[t.id]?.x;
    return dy ? dragScore(t.score, dy, step) : t.score;
  });
  return {
    fs,
    gutter,
    colW,
    bandH,
    plotTop,
    plotBottom,
    step,
    faceR,
    labels,
    labelTop,
    lineH,
    actorY,
    legend,
    scores,
    w,
    h: y,
  };
});

/** the y of a score */
export const scoreY = (g: Geometry, s: number): number =>
  g.plotTop + g.faceR + g.fs * 0.5 + (MAX_SCORE - clampScore(s)) * g.step;

/** the centre x of task `k` */
export const taskX = (g: Geometry, k: number): number => g.gutter + g.colW * (k + 0.5);

const soft = (tone: string, T: Theme, light: 50 | 100) =>
  T.tone(tone)?.fill ?? resolveColor(tone, T, T.dark ? 900 : light) ?? T.group.fill;

/** a face: a circle with eyes and a mouth that smiles at 5 and frowns at 1 */
function face(x: number, y: number, r: number, score: number, tone: string | undefined, T: Theme): string {
  const st = tone ?? SCORE_TONES[Math.round(clampScore(score)) - 1];
  const fill = resolveColor(st, T, T.dark ? 500 : 300) ?? T.accent;
  const stroke = ramp(st, T.dark ? 300 : 700) ?? inkColor(st, T, T.node.stroke);
  const ink = ramp(st, T.dark ? 950 : 900) ?? T.node.text;
  const k = (score - 3) / 2;
  const my = y + r * 0.3;
  const mx = r * 0.42;
  const eye = r * 0.11;
  return (
    `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>` +
    `<circle cx="${f(x - r * 0.33)}" cy="${f(y - r * 0.22)}" r="${f(eye)}" fill="${ink}"/>` +
    `<circle cx="${f(x + r * 0.33)}" cy="${f(y - r * 0.22)}" r="${f(eye)}" fill="${ink}"/>` +
    `<path d="M${f(x - mx)},${f(my - k * r * 0.12)}Q${f(x)},${f(my + k * r * 0.5)} ${f(x + mx)},${f(my - k * r * 0.12)}" fill="none" stroke="${ink}" stroke-width="${f(Math.max(1.2, r * 0.12))}" stroke-linecap="round"/>`
  );
}

function plainDot(x: number, y: number, r: number, score: number, tone: string | undefined, T: Theme): string {
  const st = tone ?? SCORE_TONES[Math.round(clampScore(score)) - 1];
  const fill = resolveColor(st, T, T.dark ? 400 : 500) ?? T.accent;
  const bg = T.background === 'none' ? T.node.fill : T.background;
  return `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${fill}" stroke="${bg}" stroke-width="2"/>`;
}

const text = (x: number, y: number, s: string, size: number, fill: string, anchor = 'middle', weight = 400) =>
  `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" text-anchor="${anchor}" font-size="${f(size)}"${weight !== 400 ? ` font-weight="${weight}"` : ''} fill="${fill}">${esc(s)}</text>`;

export function renderJourney(j: Journey, box: Box, ctx: PanelCtx): string {
  if (!j.tasks.length) {
    return '';
  }
  const T = ctx.theme;
  const g = geometry(j, ctx);
  const { fs, colW, gutter } = g;
  const n = j.tasks.length;
  const out: string[] = [`<g transform="translate(${f(box.x)},${f(box.y)})">`];
  const plotW = n * colW;
  const rx = Math.min(T.radius, fs * 0.6);
  // the paper behind the plot
  out.push(
    `<rect x="${f(gutter)}" y="${f(g.plotTop)}" width="${f(plotW)}" height="${f(g.plotBottom - g.plotTop)}" rx="${f(rx)}" fill="${T.node.fill}" stroke="${T.group.stroke}" stroke-width="1"/>`,
  );
  // each section: a tinted span of columns under a coloured band
  j.sections.forEach((s, k) => {
    const idx = j.tasks.flatMap((t, i) => (t.section === k ? [i] : []));
    if (!idx.length) {
      return;
    }
    const tone = seriesTone(s.tone, k);
    const x0 = gutter + idx[0] * colW;
    const x1 = gutter + (idx[idx.length - 1] + 1) * colW;
    const inset = 1.5;
    out.push(
      `<g data-part="${s.id}">`,
      `<rect x="${f(x0 + inset)}" y="${f(g.plotTop + inset)}" width="${f(x1 - x0 - inset * 2)}" height="${f(g.plotBottom - g.plotTop - inset * 2)}" rx="${f(Math.max(0, rx - inset))}" fill="${soft(tone, T, 50)}" fill-opacity="0.7"/>`,
      `<rect x="${f(x0 + inset)}" y="0" width="${f(x1 - x0 - inset * 2)}" height="${f(g.bandH)}" rx="${f(rx)}" fill="${resolveColor(tone, T, T.dark ? 700 : 200) ?? T.group.fill}"/>`,
    );
    const maxW = x1 - x0 - fs;
    const width = (c: string) => ctx.measure(c, fs, 600, T.mono) <= maxW;
    const name = width(s.name) ? s.name : ellipsize(s.name, width);
    if (name) {
      out.push(text((x0 + x1) / 2, g.bandH / 2, name, fs, ramp(tone, T.dark ? 50 : 900) ?? T.node.text, 'middle', 600));
    }
    out.push('</g>');
  });
  // the score scale
  for (let s = MIN_SCORE; s <= MAX_SCORE; s++) {
    const y = scoreY(g, s);
    out.push(
      `<path d="M${f(gutter)},${f(y)}H${f(gutter + plotW)}" stroke="${T.group.stroke}" stroke-width="1" stroke-dasharray="2 4"/>`,
      text(gutter - fs * 0.5, y, String(s), fs * 0.8, T.node.sub, 'end'),
    );
  }
  // the line through the scores: level at each point, so it never overshoots
  const pts = g.scores.map((s, k) => ({ x: taskX(g, k), y: scoreY(g, s) }));
  let d = `M${f(pts[0].x)},${f(pts[0].y)}`;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1];
    const b = pts[k];
    const mx = (a.x + b.x) / 2;
    d += `C${f(mx)},${f(a.y)} ${f(mx)},${f(b.y)} ${f(b.x)},${f(b.y)}`;
  }
  if (pts.length > 1) {
    out.push(
      `<path d="${d}" fill="none" stroke="${T.edge.ink}" stroke-width="2" stroke-linecap="round" opacity="0.55"/>`,
    );
  }
  j.tasks.forEach((t, k) => out.push(task(j, t, k, g, T)));
  for (const it of g.legend) {
    const r = fs * 0.32;
    out.push(
      `<circle cx="${f(it.x + r)}" cy="${f(it.y)}" r="${f(r)}" fill="${ramp(it.tone, T.dark ? 400 : 500) ?? T.accent}"/>`,
      text(it.x + r * 2 + fs * 0.5, it.y, it.name, fs, T.node.text, 'start'),
    );
  }
  out.push('</g>');
  return out.join('');
}

function task(j: Journey, t: JTask, k: number, g: Geometry, T: Theme): string {
  const { fs } = g;
  const x = taskX(g, k);
  const y = scoreY(g, g.scores[k]);
  const out = [`<g data-part="${t.id}">`];
  out.push(j.faces ? face(x, y, g.faceR, g.scores[k], t.tone, T) : plainDot(x, y, g.faceR, g.scores[k], t.tone, T));
  g.labels[k].forEach((line, i) => out.push(text(x, g.labelTop + g.lineH * (i + 0.5), line, fs, T.node.text)));
  if (t.actors.length) {
    const r = fs * 0.32;
    const pitch = r * 2.8;
    let ax = x - ((t.actors.length - 1) * pitch) / 2;
    for (const a of t.actors) {
      out.push(
        `<circle cx="${f(ax)}" cy="${f(g.actorY)}" r="${f(r)}" fill="${ramp(actorTone(j, a), T.dark ? 400 : 500) ?? T.accent}"><title>${esc(a)}</title></circle>`,
      );
      ax += pitch;
    }
  }
  out.push('</g>');
  return out.join('');
}
