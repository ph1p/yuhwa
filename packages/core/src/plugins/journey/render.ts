/** Journey geometry and drawing. */
import type { Box, PanelCtx, Theme } from '../../plugin.ts';
import { esc, f, inkColor, perPass, ramp, resolveColor } from '../../plugin.ts';
import { drawLegend, gridLine, type Legend, legendLayout } from '../chart/common.ts';
import { ellipsize, type Label, labeler, maxOf, paper, seriesTone, wrapWords } from '../shared.ts';
import { clampScore, type JTask, type Journey, MAX_SCORE, MIN_SCORE } from './parse.ts';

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
  /** each actor's tone, in order of first appearance */
  tones: Map<string, string>;
  /** each section's span of columns and its name as it fits the band; null when it has no tasks */
  spans: ({ x0: number; x1: number; name: string } | null)[];
  legend: Legend;
  /** the score each task shows, its drag preview included */
  scores: number[];
  w: number;
  h: number;
}

/** the score a task shows after a drag of `dy` pixels (down is positive), snapped to whole points */
export const dragScore = (score: number, dy: number, step: number): number => clampScore(Math.round(score - dy / step));

/** words into at most MAX_LINES lines no wider than `maxW`; an overlong line ellipsized */
function wrap(text: string, maxW: number, width: (s: string) => number): string[] {
  if (!text.trim()) {
    return [];
  }
  const lines = wrapWords(text, maxW, width);
  if (lines.length > MAX_LINES) {
    lines.splice(MAX_LINES - 1, Infinity, lines.slice(MAX_LINES - 1).join(' '));
  }
  return lines.map((l) => (width(l) <= maxW ? l : ellipsize(l, (c) => width(c) <= maxW) || l.slice(0, 1)));
}

export const geometry: (j: Journey, ctx: PanelCtx) => Geometry = perPass(function geometry(
  j: Journey,
  ctx: PanelCtx,
): Geometry {
  const { measure, theme } = ctx;
  const fs = ctx.fs * 0.85;
  // labels are measured for their width and again while wrapping: measure each text once
  const widths = new Map<string, number>();
  const width = (s: string) => {
    let w = widths.get(s);
    if (w === undefined) {
      w = measure(s, fs, 400, theme.mono);
      widths.set(s, w);
    }
    return w;
  };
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
  const labels = j.tasks.map((t) => wrap(t.label, colW - fs * 0.6, width));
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
  const tones = new Map(j.actors.map((a, k) => [a, seriesTone(undefined, k)]));
  // each section's first and last task, in one pass
  const ranges: [number, number][] = [];
  j.tasks.forEach((t, k) => {
    if (t.section >= 0) {
      const r = (ranges[t.section] ??= [k, k]);
      r[1] = k;
    }
  });
  const spans = j.sections.map((s, k) => {
    const r = ranges[k];
    if (!r) {
      return null;
    }
    const x0 = gutter + r[0] * colW;
    const x1 = gutter + (r[1] + 1) * colW;
    const maxW = x1 - x0 - fs;
    const fits = (c: string) => measure(c, fs, 600, theme.mono) <= maxW;
    return { x0, x1, name: fits(s.name) ? s.name : ellipsize(s.name, fits) };
  });
  const legend = legendLayout(j.actors, ctx, fs, gutter + n * colW, y, j.legend);
  // a row of legend items wider than the plot widens the panel
  const rowW = legend.legend === 'bottom' ? Math.min(j.actors.length, legend.perRow) * legend.itemW : 0;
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
    tones,
    spans,
    legend,
    scores,
    w: Math.max(legend.w, rowW),
    h: legend.h,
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
  return `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${fill}" stroke="${paper(T)}" stroke-width="2"/>`;
}

export function renderJourney(j: Journey, box: Box, ctx: PanelCtx): string {
  if (!j.tasks.length) {
    return '';
  }
  const T = ctx.theme;
  const g = geometry(j, ctx);
  const { fs, colW, gutter } = g;
  const label = labeler(T, fs);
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
    const span = g.spans[k];
    if (!span) {
      return;
    }
    const { x0, x1, name } = span;
    const tone = seriesTone(s.tone, k);
    const inset = 1.5;
    out.push(
      `<g data-part="${s.id}">`,
      `<rect x="${f(x0 + inset)}" y="${f(g.plotTop + inset)}" width="${f(x1 - x0 - inset * 2)}" height="${f(g.plotBottom - g.plotTop - inset * 2)}" rx="${f(Math.max(0, rx - inset))}" fill="${soft(tone, T, 50)}" fill-opacity="0.7"/>`,
      `<rect x="${f(x0 + inset)}" y="0" width="${f(x1 - x0 - inset * 2)}" height="${f(g.bandH)}" rx="${f(rx)}" fill="${resolveColor(tone, T, T.dark ? 700 : 200) ?? T.group.fill}"/>`,
    );
    if (name) {
      out.push(label((x0 + x1) / 2, g.bandH / 2, name, 'middle', ramp(tone, T.dark ? 50 : 900) ?? T.node.text, 600));
    }
    out.push('</g>');
  });
  // the score scale
  for (let s = MIN_SCORE; s <= MAX_SCORE; s++) {
    const y = scoreY(g, s);
    out.push(
      gridLine(T, gutter, y, gutter + plotW, y),
      label(gutter - fs * 0.5, y, String(s), 'end', T.node.sub, 400, fs * 0.8),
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
  j.tasks.forEach((t, k) => out.push(task(j, t, k, g, T, label)));
  // the swatches take the palette in actor order, as the dots do
  out.push(
    drawLegend(
      j.actors.map((a) => ({ label: a })),
      { x: 0, y: 0, w: g.w, h: g.h },
      ctx,
      g.legend,
      label,
    ),
  );
  out.push('</g>');
  return out.join('');
}

function task(j: Journey, t: JTask, k: number, g: Geometry, T: Theme, label: Label): string {
  const { fs } = g;
  const x = taskX(g, k);
  const y = scoreY(g, g.scores[k]);
  const out = [`<g data-part="${t.id}">`];
  out.push(j.faces ? face(x, y, g.faceR, g.scores[k], t.tone, T) : plainDot(x, y, g.faceR, g.scores[k], t.tone, T));
  g.labels[k].forEach((line, i) => out.push(label(x, g.labelTop + g.lineH * (i + 0.5), line, 'middle')));
  if (t.actors.length) {
    const r = fs * 0.32;
    const pitch = r * 2.8;
    let ax = x - ((t.actors.length - 1) * pitch) / 2;
    for (const a of t.actors) {
      out.push(
        `<circle cx="${f(ax)}" cy="${f(g.actorY)}" r="${f(r)}" fill="${ramp(g.tones.get(a)!, T.dark ? 400 : 500) ?? T.accent}"><title>${esc(a)}</title></circle>`,
      );
      ax += pitch;
    }
  }
  out.push('</g>');
  return out.join('');
}

/** the journey as text: each section and its tasks with their scores */
export function journeyText(j: Journey, opts: { ascii: boolean }): string[] {
  const [on, off] = opts.ascii ? ['#', '.'] : ['●', '○'];
  const w = maxOf(
    j.tasks.map((t) => t.label.length),
    0,
  );
  const rows: string[] = [];
  let sec = -1;
  const line = (t: JTask, pad: string) => {
    const s = Math.round(clampScore(t.score));
    const bar = on.repeat(s - MIN_SCORE + 1) + off.repeat(MAX_SCORE - s);
    const who = t.actors.length ? `  ${t.actors.join(', ')}` : '';
    return `${pad}${t.label.padEnd(w)}  ${bar} ${t.score}${who}`;
  };
  for (const t of j.tasks) {
    while (sec < t.section) {
      rows.push(j.sections[++sec].name);
    }
    rows.push(line(t, t.section < 0 ? '' : '  '));
  }
  while (sec < j.sections.length - 1) {
    rows.push(j.sections[++sec].name);
  }
  return rows;
}
