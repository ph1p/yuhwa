/** Quadrant body: axis lines, quadrant labels and points. */
import type { Props } from '../../plugin.ts';
import { onlyColor, parseProps, splitTrailingProps, unquote, words } from '../../plugin.ts';
import { partId, withIndices } from '../shared.ts';

export interface Point {
  name: string;
  id: string;
  x: number;
  y: number;
  tone?: string;
  line: number;
}

export interface Quadrant {
  x: [string, string];
  y: [string, string];
  q: { text: string; tone?: string }[];
  points: Point[];
  scale: number;
  /** body line of each axis line, when there is one */
  axisLine: { x?: number; y?: number };
  /** body line of each quadrant's line, when there is one */
  qLine: (number | undefined)[];
  /** `labels: hide` drops the point labels */
  labels: boolean;
}

export const AXIS_RE: RegExp = /^([xy])-axis\s*:?\s*(.*)$/i;
export const Q_RE: RegExp = /^q([1-4])(?:\s*\[([^\]]*)\])?\s*:\s*(.*)$/i;
export const POINT_RE: RegExp = new RegExp(
  String.raw`^(\s*${words()})(?:\s*\[([^\]]*)\])?\s+at\s+(-?(?:\d*\.)?\d+)(?:\s*%)?(?:\s*,\s*|\s+)(-?(?:\d*\.)?\d+)\s*%?$`,
);
export const HEAD_RE: RegExp = new RegExp(
  String.raw`^(\s*(?:q[1-4]|${words()}))(?:\s*\[([^\]]*)\])?(\s*:.*|\s+at\s+-?[\d.].*)$`,
  'i',
);
export const Q_TONES: string[] = ['teal', 'blue', 'slate', 'amber'];

export function parseQuadrant(body: string[], props: Props, warn: (i: number, msg: string) => void): Quadrant {
  const out: Quadrant = {
    x: ['', ''],
    y: ['', ''],
    q: [{ text: '' }, { text: '' }, { text: '' }, { text: '' }],
    points: [],
    scale: 1,
    axisLine: {},
    qLine: [],
    labels: !/^(hide|none|false|off)$/i.test(props.labels ?? ''),
  };
  const raw: { name: string; x: number; y: number; tone?: string; line: number }[] = [];
  body.forEach((rawLine, i) => {
    const line = rawLine.trim();
    if (!line) {
      return;
    }
    const axisMatch = line.match(AXIS_RE);
    if (axisMatch) {
      const [low, high = '', ...extra] = axisMatch[2].split(/,|-+>/).map((end) => end.trim());
      const axis = axisMatch[1].toLowerCase() as 'x' | 'y';
      if (extra.length) {
        warn(i, `quadrant: ${axis}-axis takes two labels, low and high ("${extra.join(', ')}" is ignored)`);
      }
      out[axis] = [low.trim(), high.trim()];
      out.axisLine[axis] = i;
      return;
    }
    const [core, tail] = splitTrailingProps(line, onlyColor);
    const quadrantMatch = core.match(Q_RE);
    if (quadrantMatch) {
      out.q[+quadrantMatch[1] - 1] = {
        text: quadrantMatch[3].trim(),
        tone: tail.color ?? parseProps(quadrantMatch[2]).color,
      };
      out.qLine[+quadrantMatch[1] - 1] = i;
      return;
    }
    const pointMatch = core.match(POINT_RE);
    if (!pointMatch) {
      return warn(i, `quadrant: cannot read "${line}" (expected "Name at x y", "q1: label" or "x-axis: low, high")`);
    }
    raw.push({
      name: unquote(pointMatch[1]),
      tone: tail.color ?? parseProps(pointMatch[2]).color,
      x: +pointMatch[3],
      y: +pointMatch[4],
      line: i,
    });
  });
  const scale = raw.some((point) => point.x > 1 || point.y > 1) ? 100 : 1;
  out.scale = scale;
  const seen = new Set<string>();
  raw.forEach((point, k) => {
    let x = point.x / scale;
    let y = point.y / scale;
    if (x < 0 || x > 1 || y < 0 || y > 1) {
      warn(point.line, `quadrant: "${point.name}" is outside the chart (values go from 0 to ${scale})`);
      x = Math.min(1, Math.max(0, x));
      y = Math.min(1, Math.max(0, y));
    }
    const id = partId(point.name, seen, `p${k + 1}`, /^(p\d+|size|axes|q[1-4])$/);
    out.points.push({ name: point.name, id, x, y, tone: point.tone, line: point.line });
  });
  return out;
}

/** replace just the numeric tokens, keeping labels, color, spacing and percent signs */
export function movePoint(body: string[], chart: Quadrant, point: Point, x: number, y: number): string[] | null {
  const out = [...body];
  const round = (value: number) => Number(value.toFixed(5));
  // when the last value above 1 disappears, the parser reads the whole panel on a 0–1 scale
  const normalize =
    chart.scale === 100 &&
    round(x * 100) <= 1 &&
    round(y * 100) <= 1 &&
    chart.points.every((other) => other === point || (other.x <= 0.01 && other.y <= 0.01));
  for (const other of chart.points) {
    if (other !== point && !normalize) {
      continue;
    }
    const line = body[other.line];
    const [core] = splitTrailingProps(line, onlyColor);
    const match = withIndices(POINT_RE).exec(core.trimEnd());
    if (!match?.indices?.[3] || !match.indices[4]) {
      return null;
    }
    const [xStart, xEnd] = match.indices[3];
    const [yStart, yEnd] = match.indices[4];
    const scale = normalize ? 1 : chart.scale;
    const newX = round((other === point ? x : other.x) * scale);
    const newY = round((other === point ? y : other.y) * scale);
    out[other.line] = line.slice(0, xStart) + newX + line.slice(xEnd, yStart) + newY + line.slice(yEnd);
  }
  return out;
}
