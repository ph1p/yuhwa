/** Quadrant edits: the parts an editor lists and the body changes it asks for. */
import type { PanelPart, PartChange, PartEdit } from '../../plugin.ts';
import { onlyColor, recolor, setLineProp, splitTrailingProps } from '../../plugin.ts';
import { HEAD_RE, movePoint, parseQuadrant, POINT_RE, Q_RE, type Point, type Quadrant } from './parse.ts';

const AXIS_FIELDS = {
  'x-left': ['x', 0],
  'x-right': ['x', 1],
  'y-bottom': ['y', 0],
  'y-top': ['y', 1],
} as const;

const padOf = (line: string) => line.match(/^\s*/)![0];

/** a copy of `body` with line `i` set */
const withLine = (body: string[], i: number, line: string) => body.map((l, k) => (k === i ? line : l));

/** a copy of `body` with `drop` lines at `i` replaced by `add` */
function spliced(body: string[], i: number, drop: number, ...add: string[]): string[] {
  const out = [...body];
  out.splice(i, drop, ...add);
  return out;
}

/** a value as shown in a field: three decimals at most */
const shown = (v: number) => `${Number(v.toFixed(3))}`;

/** a 0..1 value from a field, or NaN */
const unitOf = (v: string | null) => (v !== null && /^-?\d*\.?\d+$/.test(v.trim()) ? Number(v) : NaN);

/** the id of the point on body line `line` once `body` is read again */
const idAt = (body: string[], line: number) =>
  parseQuadrant(body, {}, () => {}).points.find((p) => p.line === line)?.id;

/** the chart's parts: the axes, the four quadrants, then the points */
export function quadrantParts(q: Quadrant): PanelPart[] {
  const values = Object.fromEntries(
    Object.entries(AXIS_FIELDS)
      .map(([key, [axis, side]]) => [key, q[axis][side]])
      .filter(([, v]) => v),
  );
  return [
    {
      id: 'axes',
      label: 'axes',
      kind: 'axes',
      color: false,
      fields: { 'x-left': 'text', 'x-right': 'text', 'y-bottom': 'text', 'y-top': 'text' },
      values,
    },
    ...q.q.map((t, k): PanelPart => ({
      id: `q${k + 1}`,
      label: t.text || `q${k + 1}`,
      kind: 'quadrant',
      tone: t.tone,
      fields: { text: 'text' },
      values: t.text ? { text: t.text } : {},
    })),
    ...q.points.map((p, k): PanelPart => ({
      id: p.id,
      label: p.name,
      kind: 'point',
      tone: p.tone,
      fields: { text: 'text', x: 'number', y: 'number' },
      values: { text: p.name, x: shown(p.x), y: shown(p.y) },
      actions: [...(k > 0 ? ['up' as const] : []), ...(k < q.points.length - 1 ? ['down' as const] : []), 'remove'],
    })),
  ];
}

/** colour a quadrant (adding its line when there is none) or a point */
const recolorPart = recolor<Quadrant>((body, id, tone, q) => {
  let i: number | undefined;
  const qm = id.match(/^q([1-4])$/);
  if (qm) {
    i = q.qLine[+qm[1] - 1];
    if (i === undefined) {
      // no line for that quadrant yet: add one
      return tone ? [...body, `q${qm[1]} [${tone}]:`] : null;
    }
  } else {
    i = q.points.find((p) => p.id === id)?.line;
  }
  if (i === undefined) {
    return null;
  }
  return withLine(body, i, setLineProp(body[i], HEAD_RE, 'color', tone, onlyColor));
});

/** set one end of an axis; the line goes when both ends are empty and comes when there is none */
function editAxes(body: string[], key: string, value: string, q: Quadrant): PartChange | null {
  const field = AXIS_FIELDS[key as keyof typeof AXIS_FIELDS];
  if (!field || /-+>/.test(value)) {
    return null;
  }
  const [axis, side] = field;
  const ends: [string, string] = [...q[axis]];
  ends[side] = value;
  const text = ends[1] ? `${ends[0]} -> ${ends[1]}`.trim() : ends[0];
  const i = q.axisLine[axis];
  if (i === undefined) {
    if (!text) {
      return null;
    }
    // the x axis goes first, the y axis after it
    const at = axis === 'y' && q.axisLine.x !== undefined ? q.axisLine.x + 1 : 0;
    return { body: spliced(body, at, 0, `${axis}-axis ${text}`), id: 'axes' };
  }
  if (!text) {
    return { body: spliced(body, i, 1), id: 'axes' };
  }
  const t = body[i].trim();
  const head = t.match(/^[xy]-axis(?:\s*:)?/i)![0];
  const out = `${padOf(body[i])}${head} ${text}`;
  return out === body[i] ? null : { body: withLine(body, i, out), id: 'axes' };
}

/** set a quadrant's label; clearing it drops a line that has nothing else */
function editQuadrantText(body: string[], k: number, value: string, q: Quadrant): PartChange | null {
  const id = `q${k + 1}`;
  const i = q.qLine[k];
  if (i === undefined) {
    if (!value) {
      return null;
    }
    const lines = [q.axisLine.x, q.axisLine.y, ...q.qLine].filter((n): n is number => n !== undefined);
    const at = lines.length ? Math.max(...lines) + 1 : 0;
    return { body: spliced(body, at, 0, `${id}: ${value}`), id };
  }
  const line = body[i];
  const t = line.trim();
  const [core] = splitTrailingProps(t, onlyColor);
  const tail = t.slice(core.length);
  const m = new RegExp(Q_RE.source, 'di').exec(core);
  if (!m?.indices?.[3]) {
    return null;
  }
  const [a, b] = m.indices[3];
  if (!value && !m[2] && !tail) {
    return { body: spliced(body, i, 1), id };
  }
  let head = core.slice(0, a);
  head = value ? head.replace(/:\s*$/, ': ') : head.trimEnd();
  const out = `${padOf(line)}${head}${value}${core.slice(b)}${tail}`;
  return out === line ? null : { body: withLine(body, i, out), id };
}

/** a fresh point name: `New point`, `New point 2`, … */
function freshName(q: Quadrant): string {
  const names = new Set(q.points.map((p) => p.name));
  let name = 'New point';
  for (let k = 2; names.has(name); k++) {
    name = `New point ${k}`;
  }
  return name;
}

/** rename a point, keeping its quotes, colour and values */
function renamePoint(body: string[], p: Point, value: string): PartChange | null {
  if (!value || /["[\]]/.test(value) || value === p.name) {
    return null;
  }
  const line = body[p.line];
  const t = line.trim();
  const [core] = splitTrailingProps(t, onlyColor);
  const tail = t.slice(core.length);
  const m = new RegExp(POINT_RE.source, 'd').exec(core);
  if (!m?.indices?.[1]) {
    return null;
  }
  const [a, b] = m.indices[1];
  // a bare name that reads as a quadrant or an axis line is quoted
  const quote = core[a] === '"' || /^(q[1-4]|[xy]-axis)\b/i.test(value) || value !== value.trim();
  const out = `${padOf(line)}${core.slice(0, a)}${quote ? `"${value}"` : value}${core.slice(b)}${tail}`;
  const next = withLine(body, p.line, out);
  return { body: next, id: idAt(next, p.line) };
}

/** an edit to a point: rename, place, move up or down, remove */
function editPoint(body: string[], edit: PartEdit, q: Quadrant, k: number): PartChange | null {
  const p = q.points[k];
  if (edit.op === 'remove') {
    return { body: spliced(body, p.line, 1) };
  }
  if (edit.op === 'up' || edit.op === 'down') {
    const o = q.points[edit.op === 'up' ? k - 1 : k + 1];
    if (!o) {
      return null;
    }
    const next = body.map((l, i) => (i === p.line ? body[o.line] : i === o.line ? body[p.line] : l));
    return { body: next, id: idAt(next, o.line) };
  }
  if (edit.op !== 'set') {
    return null;
  }
  const v = edit.value?.trim() ?? '';
  if (edit.key === 'text') {
    return renamePoint(body, p, v);
  }
  if (edit.key === 'x' || edit.key === 'y') {
    const n = unitOf(v);
    if (!(n >= 0 && n <= 1)) {
      return null;
    }
    const next = movePoint(body, q, p, edit.key === 'x' ? n : p.x, edit.key === 'y' ? n : p.y);
    return next && { body: next, id: p.id };
  }
  return null;
}

/**
 * One edit to the chart body:
 * - `axes`: the four axis ends (`x-axis left -> right`, `y-axis bottom -> top`);
 * - `q1`..`q4`: the label (the line comes and goes as needed) and colour;
 * - a point: its name, x and y (0 to 1, written on the panel's scale), colour,
 *   moving up or down among the points, removing it;
 * - `add` with no part: a new point in the middle.
 */
export function editQuadrant(body: string[], edit: PartEdit, q: Quadrant): PartChange | null {
  if (edit.op === 'add') {
    if (edit.id !== undefined) {
      return null;
    }
    const at = q.points.length ? Math.max(...q.points.map((p) => p.line)) + 1 : body.length;
    const mid = q.scale === 100 ? '50, 50' : '0.5, 0.5';
    const next = spliced(body, at, 0, `${freshName(q)}: ${mid}`);
    return { body: next, id: idAt(next, at) };
  }
  if (edit.op === 'set' && edit.key === 'color') {
    return recolorPart(body, edit, q);
  }
  if (edit.id === 'axes') {
    return edit.op === 'set' ? editAxes(body, edit.key, edit.value?.trim() ?? '', q) : null;
  }
  const qm = edit.id.match(/^q([1-4])$/);
  if (qm) {
    return edit.op === 'set' && edit.key === 'text'
      ? editQuadrantText(body, +qm[1] - 1, edit.value?.trim() ?? '', q)
      : null;
  }
  const k = q.points.findIndex((p) => p.id === edit.id);
  return k < 0 ? null : editPoint(body, edit, q, k);
}
