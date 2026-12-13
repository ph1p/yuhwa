/** Quadrant edits: the parts an editor lists and the body changes it asks for. */
import type { PanelPart, PartChange, PartEdit } from '../../plugin.ts';
import { onlyColor, recolor, setLineProp, splitTrailingProps } from '../../plugin.ts';
import { HEAD_RE, movePoint, parseQuadrant, POINT_RE, Q_RE, type Point, type Quadrant } from './parse.ts';
import { moveActions, padOf, withIndices } from '../shared.ts';

const AXIS_FIELDS = {
  'x-left': ['x', 0],
  'x-right': ['x', 1],
  'y-bottom': ['y', 0],
  'y-top': ['y', 1],
} as const;

/** a copy of `body` with line `lineIndex` set */
const withLine = (body: string[], lineIndex: number, line: string) =>
  body.map((existing, k) => (k === lineIndex ? line : existing));

/** a copy of `body` with `drop` lines at `lineIndex` replaced by `add` */
function spliced(body: string[], lineIndex: number, drop: number, ...add: string[]) {
  const out = [...body];
  out.splice(lineIndex, drop, ...add);
  return out;
}

/** a value as shown in a field: three decimals at most */
const shown = (value: number) => `${Number(value.toFixed(3))}`;

/** a 0..1 value from a field, or NaN */
const unitOf = (text: string | null) => (text !== null && /^-?\d*\.?\d+$/.test(text.trim()) ? Number(text) : NaN);

/** the id of the point on body line `line` once `body` is read again */
const idAt = (body: string[], line: number) =>
  parseQuadrant(body, {}, () => {}).points.find((point) => point.line === line)?.id;

/** the chart's parts: the axes, the four quadrants, then the points */
export function quadrantParts(chart: Quadrant): PanelPart[] {
  const values = Object.fromEntries(
    Object.entries(AXIS_FIELDS)
      .map(([key, [axis, side]]) => [key, chart[axis][side]])
      .filter(([, value]) => value),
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
    ...chart.q.map((title, k): PanelPart => ({
      id: `q${k + 1}`,
      label: title.text || `q${k + 1}`,
      kind: 'quadrant',
      tone: title.tone,
      fields: { text: 'text' },
      values: title.text ? { text: title.text } : {},
    })),
    ...chart.points.map((point, k): PanelPart => ({
      id: point.id,
      label: point.name,
      kind: 'point',
      tone: point.tone,
      fields: { text: 'text', x: 'number', y: 'number' },
      values: { text: point.name, x: shown(point.x), y: shown(point.y) },
      actions: [...moveActions(k, chart.points.length), 'remove'],
    })),
  ];
}

/** color a quadrant (adding its line when there is none) or a point */
const recolorPart = recolor<Quadrant>((body, id, tone, chart) => {
  let lineIndex: number | undefined;
  const quadrantMatch = id.match(/^q([1-4])$/);
  if (quadrantMatch) {
    lineIndex = chart.qLine[+quadrantMatch[1] - 1];
    if (lineIndex === undefined) {
      // no line for that quadrant yet: add one
      return tone ? [...body, `q${quadrantMatch[1]} [${tone}]:`] : null;
    }
  } else {
    lineIndex = chart.points.find((point) => point.id === id)?.line;
  }
  if (lineIndex === undefined) {
    return null;
  }
  return withLine(body, lineIndex, setLineProp(body[lineIndex], HEAD_RE, 'color', tone, onlyColor));
});

/** set one end of an axis; the line goes when both ends are empty and comes when there is none */
function editAxes(body: string[], key: string, value: string, chart: Quadrant): PartChange | null {
  const field = AXIS_FIELDS[key as keyof typeof AXIS_FIELDS];
  if (!field || /,|-+>/.test(value)) {
    return null;
  }
  const [axis, side] = field;
  const ends: [string, string] = [...chart[axis]];
  ends[side] = value;
  const text = ends[1] ? `${ends[0]}, ${ends[1]}`.trim() : ends[0];
  const lineIndex = chart.axisLine[axis];
  if (lineIndex === undefined) {
    if (!text) {
      return null;
    }
    // the x axis goes first, the y axis after it
    const at = axis === 'y' && chart.axisLine.x !== undefined ? chart.axisLine.x + 1 : 0;
    return { body: spliced(body, at, 0, `${axis}-axis: ${text}`), id: 'axes' };
  }
  if (!text) {
    return { body: spliced(body, lineIndex, 1), id: 'axes' };
  }
  const trimmed = body[lineIndex].trim();
  const head = trimmed.match(/^[xy]-axis/i)![0];
  const out = `${padOf(body[lineIndex])}${head}: ${text}`;
  return out === body[lineIndex] ? null : { body: withLine(body, lineIndex, out), id: 'axes' };
}

/** set a quadrant's label; clearing it drops a line that has nothing else */
function editQuadrantText(body: string[], k: number, value: string, chart: Quadrant): PartChange | null {
  const id = `q${k + 1}`;
  const lineIndex = chart.qLine[k];
  if (lineIndex === undefined) {
    if (!value) {
      return null;
    }
    const lines = [chart.axisLine.x, chart.axisLine.y, ...chart.qLine].filter(
      (line): line is number => line !== undefined,
    );
    const at = lines.length ? Math.max(...lines) + 1 : 0;
    return { body: spliced(body, at, 0, `${id}: ${value}`), id };
  }
  const line = body[lineIndex];
  const trimmed = line.trim();
  const [core] = splitTrailingProps(trimmed, onlyColor);
  const tail = trimmed.slice(core.length);
  const match = withIndices(Q_RE).exec(core);
  if (!match?.indices?.[3]) {
    return null;
  }
  const [textStart, textEnd] = match.indices[3];
  if (!value && !match[2] && !tail) {
    return { body: spliced(body, lineIndex, 1), id };
  }
  let head = core.slice(0, textStart);
  head = value ? head.replace(/:\s*$/, ': ') : head.trimEnd();
  const out = `${padOf(line)}${head}${value}${core.slice(textEnd)}${tail}`;
  return out === line ? null : { body: withLine(body, lineIndex, out), id };
}

/** a fresh point name: `New point`, `New point 2`, … */
function freshName(chart: Quadrant) {
  const names = new Set(chart.points.map((point) => point.name));
  let name = 'New point';
  for (let k = 2; names.has(name); k++) {
    name = `New point ${k}`;
  }
  return name;
}

/** rename a point, keeping its quotes, color and values */
function renamePoint(body: string[], point: Point, value: string): PartChange | null {
  if (!value || /["[\]]/.test(value) || value === point.name) {
    return null;
  }
  const line = body[point.line];
  const trimmed = line.trim();
  const [core] = splitTrailingProps(trimmed, onlyColor);
  const tail = trimmed.slice(core.length);
  const match = withIndices(POINT_RE).exec(core);
  if (!match?.indices?.[1]) {
    return null;
  }
  const [nameStart, nameEnd] = match.indices[1];
  // a bare name that reads as a quadrant or an axis line is quoted
  const quote = core[nameStart] === '"' || /^(q[1-4]|[xy]-axis)\b/i.test(value) || value !== value.trim();
  const out = `${padOf(line)}${core.slice(0, nameStart)}${quote ? `"${value}"` : value}${core.slice(nameEnd)}${tail}`;
  const next = withLine(body, point.line, out);
  return { body: next, id: idAt(next, point.line) };
}

/** an edit to a point: rename, place, move up or down, remove */
function editPoint(body: string[], edit: PartEdit, chart: Quadrant, k: number): PartChange | null {
  const point = chart.points[k];
  if (edit.op === 'remove') {
    return { body: spliced(body, point.line, 1) };
  }
  if (edit.op === 'up' || edit.op === 'down') {
    const neighbor = chart.points[edit.op === 'up' ? k - 1 : k + 1];
    if (!neighbor) {
      return null;
    }
    const next = body.map((line, i) =>
      i === point.line ? body[neighbor.line] : i === neighbor.line ? body[point.line] : line,
    );
    return { body: next, id: idAt(next, neighbor.line) };
  }
  if (edit.op !== 'set') {
    return null;
  }
  const value = edit.value?.trim() ?? '';
  if (edit.key === 'text') {
    return renamePoint(body, point, value);
  }
  if (edit.key === 'x' || edit.key === 'y') {
    const unit = unitOf(value);
    if (!(unit >= 0 && unit <= 1)) {
      return null;
    }
    const next = movePoint(body, chart, point, edit.key === 'x' ? unit : point.x, edit.key === 'y' ? unit : point.y);
    return next && { body: next, id: point.id };
  }
  return null;
}

/**
 * One edit to the chart body:
 * - `axes`: the four axis ends (`x-axis: left, right`, `y-axis: bottom, top`);
 * - `q1`..`q4`: the label (the line comes and goes as needed) and color;
 * - a point: its name, x and y (0 to 1, written on the panel's scale), color,
 *   moving up or down among the points, removing it;
 * - `add` with no part: a new point in the middle.
 */
export function editQuadrant(body: string[], edit: PartEdit, chart: Quadrant): PartChange | null {
  if (edit.op === 'add') {
    if (edit.id !== undefined) {
      return null;
    }
    const at = chart.points.length ? Math.max(...chart.points.map((point) => point.line)) + 1 : body.length;
    const mid = chart.scale === 100 ? '50 50' : '0.5 0.5';
    const next = spliced(body, at, 0, `${freshName(chart)} at ${mid}`);
    return { body: next, id: idAt(next, at) };
  }
  if (edit.op === 'set' && edit.key === 'color') {
    return recolorPart(body, edit, chart);
  }
  if (edit.id === 'axes') {
    return edit.op === 'set' ? editAxes(body, edit.key, edit.value?.trim() ?? '', chart) : null;
  }
  const quadrantMatch = edit.id.match(/^q([1-4])$/);
  if (quadrantMatch) {
    return edit.op === 'set' && edit.key === 'text'
      ? editQuadrantText(body, +quadrantMatch[1] - 1, edit.value?.trim() ?? '', chart)
      : null;
  }
  const k = chart.points.findIndex((point) => point.id === edit.id);
  return k < 0 ? null : editPoint(body, edit, chart, k);
}
