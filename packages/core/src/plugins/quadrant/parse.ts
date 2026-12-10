/** Quadrant body: axis lines, quadrant labels and points. */
import type { Props } from '../../plugin.ts';
import { onlyColor, parseProps, splitTrailingProps, unquote } from '../../plugin.ts';
import { slug } from '../shared.ts';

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
export const POINT_RE: RegExp =
  /^(.+?)(?:\s*\[([^\]]*)\])?\s+at\s+(-?\d*\.?\d+)\s*%?(?:\s*,\s*|\s+)(-?\d*\.?\d+)\s*%?$/;
export const HEAD_RE: RegExp = /^(\s*(?:q[1-4]|.+?))(?:\s*\[([^\]]*)\])?(\s*:.*|\s+at\s+-?[\d.].*)$/i;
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
  body.forEach((line0, i) => {
    const line = line0.trim();
    if (!line) {
      return;
    }
    const ax = line.match(AXIS_RE);
    if (ax) {
      const [lo, hi = ''] = ax[2].split(/\s*(?:,|-+>)\s*/);
      const axis = ax[1].toLowerCase() as 'x' | 'y';
      out[axis] = [lo.trim(), hi.trim()];
      out.axisLine[axis] = i;
      return;
    }
    const [core, tail] = splitTrailingProps(line, onlyColor);
    const q = core.match(Q_RE);
    if (q) {
      out.q[+q[1] - 1] = { text: q[3].trim(), tone: tail.color ?? parseProps(q[2]).color };
      out.qLine[+q[1] - 1] = i;
      return;
    }
    const m = core.match(POINT_RE);
    if (!m) {
      return warn(i, `quadrant: cannot read "${line}" (expected "Name at x y", "q1: label" or "x-axis: low, high")`);
    }
    raw.push({
      name: unquote(m[1]),
      tone: tail.color ?? parseProps(m[2]).color,
      x: +m[3],
      y: +m[4],
      line: i,
    });
  });
  const scale = raw.some((p) => p.x > 1 || p.y > 1) ? 100 : 1;
  out.scale = scale;
  const seen = new Set<string>();
  raw.forEach((p, k) => {
    let x = p.x / scale;
    let y = p.y / scale;
    if (x < 0 || x > 1 || y < 0 || y > 1) {
      warn(p.line, `quadrant: "${p.name}" is outside the chart (values go from 0 to ${scale})`);
      x = Math.min(1, Math.max(0, x));
      y = Math.min(1, Math.max(0, y));
    }
    let id = slug(p.name);
    if (!id || seen.has(id) || /^(p\d+|size|axes|q[1-4])$/.test(id)) {
      id = `p${k + 1}`;
    }
    seen.add(id);
    out.points.push({ name: p.name, id, x, y, tone: p.tone, line: p.line });
  });
  return out;
}

/** replace just the numeric tokens, keeping labels, colour, spacing and percent signs */
export function movePoint(body: string[], q: Quadrant, point: Point, x: number, y: number): string[] | null {
  const out = [...body];
  const round = (v: number) => Number(v.toFixed(5));
  // when the last value above 1 disappears, the parser reads the whole panel on a 0–1 scale
  const normalize =
    q.scale === 100 &&
    round(x * 100) <= 1 &&
    round(y * 100) <= 1 &&
    q.points.every((p) => p === point || (p.x <= 0.01 && p.y <= 0.01));
  for (const p of q.points) {
    if (p !== point && !normalize) {
      continue;
    }
    const line = body[p.line];
    const [core] = splitTrailingProps(line, onlyColor);
    const match = new RegExp(POINT_RE, 'd').exec(core.trimEnd());
    if (!match?.indices?.[3] || !match.indices[4]) {
      return null;
    }
    const [a, b] = match.indices[3];
    const [c, d] = match.indices[4];
    const scale = normalize ? 1 : q.scale;
    const nx = round((p === point ? x : p.x) * scale);
    const ny = round((p === point ? y : p.y) * scale);
    out[p.line] = line.slice(0, a) + nx + line.slice(b, c) + ny + line.slice(d);
  }
  return out;
}
