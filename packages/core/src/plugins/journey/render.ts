/** Journey geometry and drawing. */
import type { Box, PanelCtx, Theme } from '../../plugin.ts';
import { esc, f, inkColor, perPass, ramp, resolveColor } from '../../plugin.ts';
import { drawLegend, gridLine, type Legend, legendLayout } from '../chart/common.ts';
import { ellipsize, type Label, labeler, maxOf, paper, wrapWords } from '../shared.ts';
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
function wrap(text: string, maxW: number, width: (text: string) => number): string[] {
  if (!text.trim()) {
    return [];
  }
  const lines = wrapWords(text, maxW, width);
  if (lines.length > MAX_LINES) {
    lines.splice(MAX_LINES - 1, Infinity, lines.slice(MAX_LINES - 1).join(' '));
  }
  return lines.map((line) =>
    width(line) <= maxW ? line : ellipsize(line, (candidate) => width(candidate) <= maxW) || line.slice(0, 1),
  );
}

export const geometry: (journey: Journey, ctx: PanelCtx) => Geometry = perPass(function geometry(
  journey: Journey,
  ctx: PanelCtx,
): Geometry {
  const { measure, theme } = ctx;
  const fs = ctx.fs * 0.85;
  // labels are measured for their width and again while wrapping: measure each text once
  const widths = new Map<string, number>();
  const width = (text: string) => {
    let measured = widths.get(text);
    if (measured === undefined) {
      measured = measure(text, fs, 400, theme.mono);
      widths.set(text, measured);
    }
    return measured;
  };
  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const columns = Math.max(1, journey.tasks.length);
  const gutter = fs * 1.8;
  const dot = fs * 0.32;
  const actorRowW = maxOf(
    journey.tasks.map((task) => task.actors.length * dot * 2.8),
    0,
  );
  const labelW = maxOf(
    journey.tasks.map((task) => width(task.label)),
    0,
  );
  const colW = Math.max(
    fs * 4,
    Math.max(fs * 5.5, Math.min(fs * 9, labelW + fs * 1.2), actorRowW + fs) + size.x / columns,
  );
  const bandH = journey.sections.length ? fs * 2 : 0;
  const faceR = journey.faces ? fs * 0.85 : fs * 0.4;
  const plotTop = bandH + (bandH ? fs * 0.4 : 0);
  const plotH = Math.max(fs * 5, fs * 9 + size.y);
  const step = plotH / (MAX_SCORE - MIN_SCORE);
  const plotBottom = plotTop + plotH + (faceR + fs * 0.5) * 2;
  const labels = journey.tasks.map((task) => wrap(task.label, colW - fs * 0.6, width));
  const lineH = fs * 1.25;
  const labelTop = plotBottom + fs * 0.4;
  let y =
    labelTop +
    maxOf(
      labels.map((lines) => lines.length),
      0,
    ) *
      lineH;
  const actorY = journey.tasks.some((task) => task.actors.length) ? y + fs * 0.6 : NaN;
  if (!Number.isNaN(actorY)) {
    y = actorY + fs * 0.6;
  }
  const tones = new Map(journey.actors.map((actor, index) => [actor, ctx.series(index)]));
  // each section's first and last task, in one pass
  const ranges: [number, number][] = [];
  journey.tasks.forEach((task, index) => {
    if (task.section >= 0) {
      const range = (ranges[task.section] ??= [index, index]);
      range[1] = index;
    }
  });
  const spans = journey.sections.map((section, index) => {
    const range = ranges[index];
    if (!range) {
      return null;
    }
    const x0 = gutter + range[0] * colW;
    const x1 = gutter + (range[1] + 1) * colW;
    const maxW = x1 - x0 - fs;
    const fits = (text: string) => measure(text, fs, 600, theme.mono) <= maxW;
    return { x0, x1, name: fits(section.name) ? section.name : ellipsize(section.name, fits) };
  });
  const legend = legendLayout(journey.actors, ctx, fs, gutter + columns * colW, y, journey.legend);
  // a row of legend items wider than the plot widens the panel
  const rowW = legend.legend === 'bottom' ? Math.min(journey.actors.length, legend.perRow) * legend.itemW : 0;
  const scores = journey.tasks.map((task) => {
    const dy = ctx.offsets[task.id]?.x;
    return dy ? dragScore(task.score, dy, step) : task.score;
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
export const scoreY = (geo: Geometry, score: number): number =>
  geo.plotTop + geo.faceR + geo.fs * 0.5 + (MAX_SCORE - clampScore(score)) * geo.step;

/** the centre x of task `index` */
export const taskX = (geo: Geometry, index: number): number => geo.gutter + geo.colW * (index + 0.5);

const soft = (tone: string, theme: Theme, light: 50 | 100) =>
  theme.tone(tone)?.fill ?? resolveColor(tone, theme, theme.dark ? 900 : light) ?? theme.group.fill;

/** a face: a circle with eyes and a mouth that smiles at 5 and frowns at 1 */
function face(x: number, y: number, radius: number, score: number, tone: string | undefined, theme: Theme): string {
  const scoreTone = tone ?? SCORE_TONES[Math.round(clampScore(score)) - 1];
  const fill = resolveColor(scoreTone, theme, theme.dark ? 500 : 300) ?? theme.accent;
  const stroke = ramp(scoreTone, theme.dark ? 300 : 700) ?? inkColor(scoreTone, theme, theme.node.stroke);
  const ink = ramp(scoreTone, theme.dark ? 950 : 900) ?? theme.node.text;
  // -1 a full frown, 1 a full smile
  const smile = (score - 3) / 2;
  const mouthY = y + radius * 0.3;
  const mouthHalfW = radius * 0.42;
  const eye = radius * 0.11;
  return (
    `<circle cx="${f(x)}" cy="${f(y)}" r="${f(radius)}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>` +
    `<circle cx="${f(x - radius * 0.33)}" cy="${f(y - radius * 0.22)}" r="${f(eye)}" fill="${ink}"/>` +
    `<circle cx="${f(x + radius * 0.33)}" cy="${f(y - radius * 0.22)}" r="${f(eye)}" fill="${ink}"/>` +
    `<path d="M${f(x - mouthHalfW)},${f(mouthY - smile * radius * 0.12)}Q${f(x)},${f(mouthY + smile * radius * 0.5)} ${f(x + mouthHalfW)},${f(mouthY - smile * radius * 0.12)}" fill="none" stroke="${ink}" stroke-width="${f(Math.max(1.2, radius * 0.12))}" stroke-linecap="round"/>`
  );
}

function plainDot(x: number, y: number, radius: number, score: number, tone: string | undefined, theme: Theme): string {
  const scoreTone = tone ?? SCORE_TONES[Math.round(clampScore(score)) - 1];
  const fill = resolveColor(scoreTone, theme, theme.dark ? 400 : 500) ?? theme.accent;
  return `<circle cx="${f(x)}" cy="${f(y)}" r="${f(radius)}" fill="${fill}" stroke="${paper(theme)}" stroke-width="2"/>`;
}

export function renderJourney(journey: Journey, box: Box, ctx: PanelCtx): string {
  if (!journey.tasks.length) {
    return '';
  }
  const theme = ctx.theme;
  const geo = geometry(journey, ctx);
  const { fs, colW, gutter } = geo;
  const label = labeler(theme, fs);
  const out: string[] = [`<g transform="translate(${f(box.x)},${f(box.y)})">`];
  const plotW = journey.tasks.length * colW;
  const rx = Math.min(theme.radius, fs * 0.6);
  // the paper behind the plot
  out.push(
    `<rect x="${f(gutter)}" y="${f(geo.plotTop)}" width="${f(plotW)}" height="${f(geo.plotBottom - geo.plotTop)}" rx="${f(rx)}" fill="${theme.node.fill}" stroke="${theme.group.stroke}" stroke-width="1"/>`,
  );
  // each section: a tinted span of columns under a colored band
  journey.sections.forEach((section, index) => {
    const span = geo.spans[index];
    if (!span) {
      return;
    }
    const { x0, x1, name } = span;
    const tone = ctx.series(index, section.tone);
    const inset = 1.5;
    out.push(
      `<g data-part="${section.id}">`,
      `<rect x="${f(x0 + inset)}" y="${f(geo.plotTop + inset)}" width="${f(x1 - x0 - inset * 2)}" height="${f(geo.plotBottom - geo.plotTop - inset * 2)}" rx="${f(Math.max(0, rx - inset))}" fill="${soft(tone, theme, 50)}" fill-opacity="0.7"/>`,
      `<rect x="${f(x0 + inset)}" y="0" width="${f(x1 - x0 - inset * 2)}" height="${f(geo.bandH)}" rx="${f(rx)}" fill="${resolveColor(tone, theme, theme.dark ? 700 : 200) ?? theme.group.fill}"/>`,
    );
    if (name) {
      out.push(
        label((x0 + x1) / 2, geo.bandH / 2, name, 'middle', ramp(tone, theme.dark ? 50 : 900) ?? theme.node.text, 600),
      );
    }
    out.push('</g>');
  });
  // the score scale
  for (let score = MIN_SCORE; score <= MAX_SCORE; score++) {
    const y = scoreY(geo, score);
    out.push(
      gridLine(theme, gutter, y, gutter + plotW, y),
      label(gutter - fs * 0.5, y, String(score), 'end', theme.node.sub, 400, fs * 0.8),
    );
  }
  // the line through the scores: level at each point, so it never overshoots
  const points = geo.scores.map((score, index) => ({ x: taskX(geo, index), y: scoreY(geo, score) }));
  let path = `M${f(points[0].x)},${f(points[0].y)}`;
  for (let index = 1; index < points.length; index++) {
    const from = points[index - 1];
    const to = points[index];
    const midX = (from.x + to.x) / 2;
    path += `C${f(midX)},${f(from.y)} ${f(midX)},${f(to.y)} ${f(to.x)},${f(to.y)}`;
  }
  if (points.length > 1) {
    out.push(
      `<path d="${path}" fill="none" stroke="${theme.edge.ink}" stroke-width="2" stroke-linecap="round" opacity="0.55"/>`,
    );
  }
  journey.tasks.forEach((task, index) => out.push(drawTask(journey, task, index, geo, theme, label)));
  // the swatches take the series colors in actor order, as the dots do
  out.push(
    drawLegend(
      journey.actors.map((actor) => ({ label: actor })),
      { x: 0, y: 0, w: geo.w, h: geo.h },
      ctx,
      geo.legend,
      label,
    ),
  );
  out.push('</g>');
  return out.join('');
}

function drawTask(journey: Journey, task: JTask, index: number, geo: Geometry, theme: Theme, label: Label): string {
  const { fs } = geo;
  const x = taskX(geo, index);
  const y = scoreY(geo, geo.scores[index]);
  const out = [`<g data-part="${task.id}">`];
  out.push(
    journey.faces
      ? face(x, y, geo.faceR, geo.scores[index], task.tone, theme)
      : plainDot(x, y, geo.faceR, geo.scores[index], task.tone, theme),
  );
  geo.labels[index].forEach((line, lineIndex) =>
    out.push(label(x, geo.labelTop + geo.lineH * (lineIndex + 0.5), line, 'middle')),
  );
  if (task.actors.length) {
    const radius = fs * 0.32;
    const pitch = radius * 2.8;
    let actorX = x - ((task.actors.length - 1) * pitch) / 2;
    for (const actor of task.actors) {
      out.push(
        `<circle cx="${f(actorX)}" cy="${f(geo.actorY)}" r="${f(radius)}" fill="${ramp(geo.tones.get(actor)!, theme.dark ? 400 : 500) ?? theme.accent}"><title>${esc(actor)}</title></circle>`,
      );
      actorX += pitch;
    }
  }
  out.push('</g>');
  return out.join('');
}

/** the journey as text: each section and its tasks with their scores */
export function journeyText(journey: Journey, opts: { ascii: boolean }): string[] {
  const [on, off] = opts.ascii ? ['#', '.'] : ['●', '○'];
  const labelW = maxOf(
    journey.tasks.map((task) => task.label.length),
    0,
  );
  const rows: string[] = [];
  let section = -1;
  const line = (task: JTask, pad: string) => {
    const score = Math.round(clampScore(task.score));
    const bar = on.repeat(score - MIN_SCORE + 1) + off.repeat(MAX_SCORE - score);
    const who = task.actors.length ? `  ${task.actors.join(', ')}` : '';
    return `${pad}${task.label.padEnd(labelW)}  ${bar} ${task.score}${who}`;
  };
  for (const task of journey.tasks) {
    while (section < task.section) {
      rows.push(journey.sections[++section].name);
    }
    rows.push(line(task, task.section < 0 ? '' : '  '));
  }
  while (section < journey.sections.length - 1) {
    rows.push(journey.sections[++section].name);
  }
  return rows;
}
