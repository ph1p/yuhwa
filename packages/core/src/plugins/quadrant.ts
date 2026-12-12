/**
 * Quadrant charts as a panel:
 *
 *   quadrant prio "Priorities" {
 *     x-axis: Low effort, High effort
 *     y-axis: Low value, High value
 *     q1: Quick wins
 *     q2: Big bets
 *     q3: Fill-ins
 *     q4: Money pit
 *     Search [green] at 0.25 0.8
 *     Billing at 0.7 0.65
 *   }
 *
 * `q1` is top right, `q2` top left, `q3` bottom left, `q4` bottom right, as in
 * Mermaid; `q1 [teal]: …` colors a quadrant. A point is `Name [color]? at x y`
 * with values from 0 to 1, or 0 to 100 when any value is above 1. Point labels
 * move aside so they never overlap each other or the points.
 *
 * Draggable parts (`layout { prio search by 12 -8 }`): a point, by its name in
 * lower case with `-` for spaces when that is unique, else `p<n>`, moves by
 * that many px; `size DX DY` makes the plot larger.
 *
 * Header props: `labels: hide` drops the point names (they show on hover).
 */
import type { YuhwaPlugin, PanelCtx, PanelEditing, PanelKind, Box, PanelHandle } from '../plugin.ts';
import { perPass, esc, f, inkColor, nodeInk, parseInline, plainText, segsW, tspans } from '../plugin.ts';
import { editQuadrant, quadrantParts } from './quadrant/edit.ts';
import { movePoint, parseQuadrant, Q_TONES, type Quadrant } from './quadrant/parse.ts';
import { formatNumber, paper, softFill } from './shared.ts';

const geometry = perPass(function geometry(chart: Quadrant, ctx: PanelCtx) {
  const { theme, measure } = ctx;
  const fs = ctx.fs * 0.88;
  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const plotSize = Math.max(fs * 12, fs * 24 + (size.x + size.y) / 2);
  const left = chart.y[0] || chart.y[1] ? fs * 2 : 0;
  const bottom = chart.x[0] || chart.x[1] ? fs * 2 : 0;
  const radius = fs * 0.38;
  const labelFs = fs * 0.9;
  // points in plot coordinates, then labels placed greedily around them
  const points = chart.points.map((point) => {
    const offset = ctx.offsets[point.id] ?? { x: 0, y: 0 };
    return {
      x: Math.min(plotSize, Math.max(0, point.x * plotSize + offset.x)),
      y: Math.min(plotSize, Math.max(0, (1 - point.y) * plotSize + offset.y)),
    };
  });
  type Rect = { x: number; y: number; w: number; h: number };
  const taken: Rect[] = [];
  // a grid over `taken`: each rect sits in the cell of its top left corner, and
  // a query widens by the largest rect, so it checks each nearby rect once
  const cell = fs * 2;
  const grid = new Map<number, Rect[]>();
  let maxW = 0;
  let maxH = 0;
  const take = (rect: Rect) => {
    taken.push(rect);
    maxW = Math.max(maxW, rect.w);
    maxH = Math.max(maxH, rect.h);
    const key = Math.floor(rect.x / cell) * 0x100000 + Math.floor(rect.y / cell);
    const list = grid.get(key);
    if (list) {
      list.push(rect);
    } else {
      grid.set(key, [rect]);
    }
  };
  for (const point of points) {
    take({ x: point.x - radius, y: point.y - radius, w: radius * 2, h: radius * 2 });
  }
  // the quadrant titles sit at the top of each quadrant
  chart.q.forEach((title, k) => {
    if (!title.text) {
      return;
    }
    const width = segsW(parseInline(title.text), fs, theme.mono, measure, 700);
    const cx = k === 0 || k === 3 ? plotSize * 0.75 : plotSize * 0.25;
    const cy = k < 2 ? fs * 1.1 : plotSize / 2 + fs * 1.1;
    take({ x: cx - width / 2, y: cy - fs * 0.6, w: width, h: fs * 1.2 });
  });
  /** overlap of `rect` with everything taken; stops once it reaches `limit` */
  const covered = (rect: Rect, limit: number) => {
    let sum = 0;
    const x1 = Math.floor((rect.x + rect.w) / cell);
    const y0 = Math.floor((rect.y - maxH) / cell);
    const y1 = Math.floor((rect.y + rect.h) / cell);
    for (let cx = Math.floor((rect.x - maxW) / cell); cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const list = grid.get(cx * 0x100000 + cy);
        if (!list) {
          continue;
        }
        for (const other of list) {
          const overlapW = Math.min(rect.x + rect.w, other.x + other.w) - Math.max(rect.x, other.x);
          if (overlapW <= 0) {
            continue;
          }
          const overlapH = Math.min(rect.y + rect.h, other.y + other.h) - Math.max(rect.y, other.y);
          if (overlapH <= 0) {
            continue;
          }
          sum += overlapW * overlapH;
          if (sum >= limit) {
            return sum;
          }
        }
      }
    }
    return sum;
  };
  const gap = radius + 4;
  const labels: Rect[] = chart.points.map(() => ({ x: 0, y: 0, w: 0, h: 0 }));
  const order = chart.points.map((_, i) => i).sort((a, b) => points[a].x - points[b].x || points[a].y - points[b].y);
  for (const i of chart.labels ? order : []) {
    const point = points[i];
    const w = segsW(parseInline(chart.points[i].name), labelFs, theme.mono, measure);
    const h = labelFs * 1.2;
    const candidates: Rect[] = [
      { x: point.x + gap, y: point.y - h / 2, w, h },
      { x: point.x - gap - w, y: point.y - h / 2, w, h },
      { x: point.x - w / 2, y: point.y - gap - h, w, h },
      { x: point.x - w / 2, y: point.y + gap, w, h },
      { x: point.x + gap * 0.7, y: point.y - gap * 0.7 - h, w, h },
      { x: point.x + gap * 0.7, y: point.y + gap * 0.7, w, h },
      { x: point.x - gap * 0.7 - w, y: point.y - gap * 0.7 - h, w, h },
      { x: point.x - gap * 0.7 - w, y: point.y + gap * 0.7, w, h },
    ];
    let best = candidates[0];
    let bestScore = Infinity;
    for (const candidate of candidates) {
      const out =
        Math.max(0, -candidate.x) +
        Math.max(0, candidate.x + candidate.w - plotSize) +
        Math.max(0, -candidate.y) +
        Math.max(0, candidate.y + candidate.h - plotSize);
      // a candidate is taken only when it beats the best by 0.01; stop counting once it cannot
      const limit = bestScore - 0.01 - out * h * 4;
      if (limit <= 0) {
        continue;
      }
      const score = covered(candidate, limit) + out * h * 4;
      if (score < bestScore - 0.01) {
        [best, bestScore] = [candidate, score];
      }
    }
    labels[i] = best;
    take(best);
  }
  return {
    fs,
    labelFs,
    plotSize,
    left,
    bottom,
    radius,
    points,
    labels,
    w: left + plotSize,
    h: plotSize + bottom,
  };
});

function renderQuadrant(chart: Quadrant, box: Box, ctx: PanelCtx): string {
  const theme = ctx.theme;
  const geom = geometry(chart, ctx);
  const { fs, plotSize } = geom;
  const px = box.x + geom.left;
  const py = box.y;
  const out: string[] = [];
  const ink = nodeInk(theme);
  const half = plotSize / 2;
  // quadrants: q1 top right, q2 top left, q3 bottom left, q4 bottom right
  const at = [
    [half, 0],
    [0, 0],
    [0, half],
    [half, half],
  ];
  chart.q.forEach((title, k) => {
    const tone = title.tone ?? Q_TONES[k];
    const fill = softFill(tone, theme);
    out.push(
      `<rect x="${f(px + at[k][0])}" y="${f(py + at[k][1])}" width="${f(half)}" height="${f(half)}" fill="${fill}"/>`,
    );
  });
  chart.q.forEach((title, k) => {
    if (!title.text) {
      return;
    }
    const tone = title.tone ?? Q_TONES[k];
    const color = inkColor(tone, theme, theme.node.sub);
    out.push(
      `<text x="${f(px + at[k][0] + half / 2)}" y="${f(py + at[k][1] + fs * 1.1)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs)}" font-weight="700" xml:space="preserve">${tspans(parseInline(title.text), { ...ink, text: color }, theme)}</text>`,
    );
  });
  out.push(
    `<rect x="${f(px)}" y="${f(py)}" width="${f(plotSize)}" height="${f(plotSize)}" fill="none" stroke="${theme.group.stroke}" stroke-width="1.5"/>`,
    `<path d="M${f(px + half)},${f(py)}V${f(py + plotSize)}M${f(px)},${f(py + half)}H${f(px + plotSize)}" stroke="${theme.group.stroke}" stroke-width="1"/>`,
  );
  const axisText = (x: number, y: number, text: string, rotate: boolean) =>
    text
      ? `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 0.85)}" fill="${theme.node.sub}"${rotate ? ` transform="rotate(-90 ${f(x)} ${f(y)})"` : ''}>${esc(text)}</text>`
      : '';
  const xAxisY = py + plotSize + geom.bottom / 2;
  out.push(axisText(px + half / 2, xAxisY, chart.x[0], false), axisText(px + half * 1.5, xAxisY, chart.x[1], false));
  const yAxisX = box.x + geom.left / 2;
  out.push(axisText(yAxisX, py + half * 1.5, chart.y[0], true), axisText(yAxisX, py + half / 2, chart.y[1], true));
  chart.points.forEach((point, i) => {
    const color = inkColor(point.tone, theme, theme.accent);
    const { x, y } = geom.points[i];
    const label = geom.labels[i];
    const stroke = paper(theme);
    if (!chart.labels) {
      out.push(
        `<circle cx="${f(px + x)}" cy="${f(py + y)}" r="${f(geom.radius)}" fill="${color}" stroke="${stroke}" stroke-width="1.5"><title>${esc(point.name)}</title></circle>`,
      );
      return;
    }
    out.push(
      `<circle cx="${f(px + x)}" cy="${f(py + y)}" r="${f(geom.radius)}" fill="${color}" stroke="${stroke}" stroke-width="1.5"/>`,
      `<text x="${f(px + label.x)}" y="${f(py + label.y + label.h / 2)}" dominant-baseline="central" font-size="${f(geom.labelFs)}" xml:space="preserve">${tspans(parseInline(point.name), ink, theme)}</text>`,
    );
  });
  return out.join('');
}

const QUADRANT_EXAMPLE = `quadrant prio "Priorities" {
  x-axis: Low effort, High effort
  y-axis: Low value, High value
  q1 [#10b981]: Quick wins
  q2: Big bets
  q3: Fill-ins
  q4 [#f43f5e]: Money pit
  Search [#14b8a6] at 0.25 0.8
  Billing at 0.7 0.65
  Exports at 0.3 0.3
}`;

/** quadrant numbers 1..4 in reading order: top left, top right, bottom left, bottom right */
const READING_ORDER = [2, 1, 3, 4];
const CORNERS = ['top right', 'top left', 'bottom left', 'bottom right'];

function quadrantText(chart: Quadrant, opts: { ascii: boolean }): string[] {
  const arrow = opts.ascii ? '->' : '→';
  const dash = opts.ascii ? '-' : '—';
  const axis = (names: [string, string]) =>
    names[0] || names[1] ? `${plainText(names[0])} ${arrow} ${plainText(names[1])}` : '';
  const quadrantOf = (point: Quadrant['points'][number]) =>
    point.y >= 0.5 ? (point.x >= 0.5 ? 0 : 1) : point.x >= 0.5 ? 3 : 2;
  const number = (value: number) => formatNumber(Math.round(value * chart.scale * 100) / 100);
  const out = [...(axis(chart.x) ? [`x: ${axis(chart.x)}`] : []), ...(axis(chart.y) ? [`y: ${axis(chart.y)}`] : [])];
  for (const quadrantNumber of READING_ORDER) {
    const index = quadrantNumber - 1;
    const name = plainText(chart.q[index].text);
    const points = chart.points.filter((candidate) => quadrantOf(candidate) === index);
    // a quadrant with no name and no points says nothing
    if (!name && !points.length) {
      continue;
    }
    out.push(`q${quadrantNumber} ${CORNERS[index]}${name ? ` ${dash} ${name}` : ''}`);
    for (const point of points) {
      out.push(`  ${plainText(point.name)} (${number(point.x)}, ${number(point.y)})`);
    }
  }
  return out;
}

export const quadrantKind: PanelKind<Quadrant> = {
  name: 'quadrant',
  title: 'Quadrant chart',
  description: 'Points placed on two axes, split into four labeled quadrants.',
  aliases: { quadrantChart: '' },
  guide:
    '`x-axis: Low, High`, `y-axis: Low, High`, `q1..q4 [color]: label` (q1 top right, counter-clockwise), points `Name [color] at x y` from 0 to 1.',
  layoutParts:
    'a point by its name (lower case, `-` for spaces), else `p<n>`, moves by `DX DY`; `size DX DY` grows the plot',
  syntax: 'quadrant id "Title" { x-axis: Low, High; q1: Quick wins; Search at 0.3 0.8 }',
  parse: parseQuadrant,
  example: QUADRANT_EXAMPLE,
  text: quadrantText,
  measure(chart, ctx) {
    const geom = geometry(chart, ctx);
    return { w: geom.w, h: geom.h };
  },
  render: renderQuadrant,
  options: { labels: ['show', 'hide'] },
  help: { labels: 'the point names beside the points; hidden, they show on hover' },
};

/** The editor's half of {@link quadrantKind}: drag handles and part edits. */
export const quadrantEditing: PanelEditing<Quadrant> = {
  parts: quadrantParts,
  editPart: editQuadrant,
  adds: 'point',
  handles(chart, box, ctx) {
    const geom = geometry(chart, ctx);
    const px = box.x + geom.left;
    return [
      ...chart.points.map((point, i): PanelHandle => ({
        part: point.id,
        x: px + geom.points[i].x,
        y: box.y + geom.points[i].y,
        title: `move ${point.name}`,
        editPosition: (body, offset) =>
          movePoint(
            body,
            chart,
            point,
            Math.min(1, Math.max(0, point.x + offset.x / geom.plotSize)),
            Math.min(1, Math.max(0, point.y - offset.y / geom.plotSize)),
          ),
      })),
      { part: 'size', x: px + geom.plotSize, y: box.y + geom.plotSize, title: 'resize' },
    ];
  },
};

export const quadrant: YuhwaPlugin = {
  name: 'quadrant',
  description: 'Adds the quadrant chart panel.',
  panels: [quadrantKind],
};
