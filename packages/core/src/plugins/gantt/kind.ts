/** The gantt panel kind: guide, parse, render and draggable parts. */
import type { PanelKind, PanelPart, PartChange, PartEdit } from '../../plugin.ts';
import { isoDay, parseProps, quote, serializeProps, setLineProp, splitTrailingProps } from '../../plugin.ts';
import { lengthLabel } from './axis.ts';
import { formatSchedule, type Gantt, HEAD_RE, parseDate, parseGantt, parseSpan, type Task, todayOf } from './parse.ts';
import { ganttHandles, measureGantt, renderGantt } from './render.ts';

export const ganttKind: PanelKind<Gantt> = {
  name: 'gantt',
  aliases: { roadmap: '' },
  guide:
    '`id "Label" [color, done, active, crit, milestone, progress: 60%, owner: ana, arrows: hide]: 5d from 2025-01-06`. The length (3h, 5d, 2w, 3mo, 2q, 1y) comes first, then `from DATE` (2025-01-06, 2025-03, 2025-Q2) or `after a, b`; a bare length follows the task above; `2025-01-06 to 2025-01-20` gives an end date; a milestone has no length. `a -> b` draws an arrow without moving dates. `--- Section [color] ---` groups rows.',
  layoutParts: 'a task id adds room above its row',
  syntax: 'gantt id "Title" [today: 2025-01-20] { api "Build API": 2w from 2025-01-06 }',
  options: {
    today: 'date',
    scale: ['day', 'week', 'month', 'quarter', 'year'],
    bars: ['soft', 'solid', 'outline', 'thin'],
    labels: ['left', 'bar'],
    notes: ['length', 'dates', 'none'],
    density: ['compact', 'normal', 'loose'],
    rows: ['striped', 'plain'],
    grid: ['show', 'none'],
    summary: ['auto', 'show', 'hide'],
    weekends: ['hide', 'show'],
    arrows: ['elbow', 'curved', 'hide'],
  },
  help: {
    today: 'a date or now: a dashed marker line with a tag',
    scale: 'the zoom: day, week, month, quarter or year (default: fits the range)',
    bars: 'the bar look',
    labels: 'task names in a column on the left, or on the bars',
    notes: 'what a bar says: its length, its dates or nothing',
    density: 'row height',
    rows: 'zebra stripes behind the rows',
    grid: 'the vertical tick lines',
    summary: 'the bar over each section: auto shows it for sections with two or more tasks',
    weekends: 'shade Saturdays and Sundays',
    arrows: 'the dependency lines; hide keeps only `a -> b` links',
  },
  parse: parseGantt,
  measure: measureGantt,
  render: renderGantt,
  parts: ganttParts,
  editPart: editGantt,
  adds: 'task',
  handles: ganttHandles,
};

const FLAGS = ['done', 'active', 'crit', 'milestone'] as const;

/** a section's part id: a space never occurs in a task id, so the two cannot clash */
const sectionId = (k: number) => `section ${k + 1}`;

/** the group a task's row sits under in an editor: its section, or `tasks` above the first */
const groupOf = (g: Gantt, k: number) => (k < 0 ? 'tasks' : g.sections[k] || `section ${k + 1}`);

/** what a task's length field shows: the length as written, or one that reads back the same */
function lengthOf(t: Task): string {
  if (t.span) {
    return t.span;
  }
  const { start, length } = t.schedule;
  return start && parseSpan(length) ? length : lengthLabel(t.end - t.start);
}

/** each section with its tasks under it: label, dates, flags and moves */
function ganttParts(g: Gantt): PanelPart[] {
  const out: PanelPart[] = [];
  let sec = -1;
  const sectionPart = (k: number): PanelPart => ({
    id: sectionId(k),
    label: `section: ${g.sections[k] || '(untitled)'}`,
    kind: groupOf(g, k),
    tone: g.sectionTones[k],
    fields: { text: 'text' },
    values: { text: g.sections[k] },
    actions: ['remove', 'add'],
    adds: 'task',
  });
  for (const t of g.tasks) {
    // sections with no tasks come before the task that follows them
    while (sec < t.section) {
      out.push(sectionPart(++sec));
    }
    out.push({
      id: t.id,
      label: `${t.milestone ? '◆ ' : ''}${t.label === t.id ? t.id : `${t.id}: ${t.label}`}`,
      kind: groupOf(g, t.section),
      tone: t.tone,
      fields: {
        text: 'text',
        start: 'date',
        after: 'text',
        ...(t.milestone ? {} : { end: 'date' as const, length: 'text' as const }),
        ...Object.fromEntries(FLAGS.map((k) => [k, 'flag' as const])),
        progress: 'text',
        owner: 'text',
        arrows: ['', 'hide'],
      },
      values: {
        text: t.label,
        start: isoDay(t.start),
        after: t.after.join(' '),
        ...(t.milestone ? {} : { end: isoDay(t.end), length: lengthOf(t) }),
        ...Object.fromEntries(FLAGS.filter((k) => t[k]).map((k) => [k, 'true'])),
        ...(Number.isNaN(t.progress) ? {} : { progress: `${Math.round(t.progress * 100)}%` }),
        ...(t.owner ? { owner: t.owner } : {}),
        ...(t.noArrows ? { arrows: 'hide' } : {}),
      },
      actions: ['up', 'down', 'remove'],
    });
  }
  while (sec < g.sections.length - 1) {
    out.push(sectionPart(++sec));
  }
  return out;
}

/** a task line with its label set, or its id alone when the label is empty or the id */
function withLabel(line: string, id: string, v: string | null): string | null {
  const [core] = splitTrailingProps(line);
  const m = core.match(HEAD_RE);
  if (!m) {
    return null;
  }
  const pad = m[1].match(/^\s*/)![0];
  return pad + id + (v && v !== id ? ` ${quote(v)}` : '') + line.slice(m[1].length);
}

/** a task line with the schedule after its colon replaced */
function withSchedule(line: string, start: string, length: string): string | null {
  const [core] = splitTrailingProps(line);
  const m = core.match(HEAD_RE);
  if (!m) {
    return null;
  }
  const colon = m[3].indexOf(':');
  const rest = `${m[3].slice(0, colon + 1)} ${formatSchedule(start, length)}`.trimEnd();
  // the last group runs to the end of the line, so the head is what comes before it
  return core.slice(0, core.length - m[3].length) + rest + line.slice(core.length);
}

/** a section header with its name or colour set, written in the form it has */
function withSection(line: string, key: string, v: string | null): string | null {
  const m = line.match(/^(\s*-{3,}\s*)(.*?)(\s*-{3,}\s*)$/) ?? line.match(/^(\s*section\s+)(.+?)()$/);
  if (!m) {
    return null;
  }
  const pm = m[2].match(/^(.*?)\s*\[([^\]]*)\]$/);
  let name = pm ? pm[1] : m[2];
  const props = parseProps(pm?.[2]);
  if (key === 'text') {
    name = v ?? '';
  } else if (key === 'color') {
    if (v) {
      props.color = v;
    } else {
      delete props.color;
    }
  } else {
    return null;
  }
  const p = serializeProps(props);
  const inner = [name, p && `[${p}]`].filter(Boolean).join(' ');
  // `section` needs a name; the dashed form can stand alone
  return inner || m[3] ? m[1] + inner + m[3] : null;
}

/** an id no task has yet: `task1`, `task2`, … */
function freshId(g: Gantt): string {
  const ids = new Set(g.tasks.map((t) => t.id));
  let n = g.tasks.length + 1;
  while (ids.has(`task${n}`)) {
    n++;
  }
  return `task${n}`;
}

/**
 * One edit to the gantt body:
 * - `set` on a task: its colour, label, start, `after` ids, end, length or a
 *   prop. Start, after, end and length keep the rest of `start, length`;
 *   setting the end of a task that follows the one above writes its start
 *   too, as a lone date would read as the start.
 * - `set` on a section: its name or colour.
 * - `up` / `down` move a task past the task or section line next to it, so it
 *   can leave its section; `remove` drops a task line, or a section's header
 *   (its tasks join the section above).
 * - `add` appends a task to a section, or after the last task.
 */
function editGantt(body: string[], edit: PartEdit, g: Gantt): PartChange | null {
  const sec =
    edit.op === 'add' && edit.id === undefined ? -1 : g.sections.findIndex((_, k) => sectionId(k) === edit.id);
  const task = g.tasks.find((t) => t.id === edit.id);
  const next = [...body];
  if (edit.op === 'add') {
    if (edit.id !== undefined && sec < 0) {
      return null;
    }
    // after the last task of the section, or of the chart; right under an empty section's header
    const inSec = g.tasks.filter((t) => sec < 0 || t.section === sec);
    const at = inSec.length ? inSec[inSec.length - 1].line + 1 : sec >= 0 ? g.sectionLines[sec] + 1 : body.length;
    const id = freshId(g);
    // a task with no start follows the one above; the very first needs a date
    const first = !g.tasks.some((t) => t.line < at);
    next.splice(at, 0, `${id} "New task": ${first ? `${isoDay(todayOf('now'))}, ` : ''}3d`);
    return { body: next, id };
  }
  if (sec >= 0) {
    const i = g.sectionLines[sec];
    if (edit.op === 'remove') {
      next.splice(i, 1);
      return { body: next };
    }
    if (edit.op !== 'set') {
      return null;
    }
    const out = withSection(body[i], edit.key, edit.value?.trim() || null);
    if (out === null || out === body[i]) {
      return null;
    }
    next[i] = out;
    return { body: next, id: edit.id };
  }
  if (!task) {
    return null;
  }
  const i = task.line;
  const line = body[i];
  if (edit.op === 'remove') {
    next.splice(i, 1);
    return { body: next };
  }
  if (edit.op !== 'set') {
    // the nearest task or section line: blank lines, comments and links stay put
    const stops = [...g.tasks.map((t) => t.line), ...g.sectionLines];
    const j =
      edit.op === 'up'
        ? Math.max(-1, ...stops.filter((x) => x < i))
        : Math.min(Infinity, ...stops.filter((x) => x > i));
    if (j < 0 || j === Infinity) {
      return null;
    }
    next.splice(i, 1);
    next.splice(j, 0, line);
    return { body: next, id: task.id };
  }
  const v = edit.value?.trim() || null;
  let { start, length } = task.schedule;
  let out: string | null;
  switch (edit.key) {
    case 'text':
      out = withLabel(line, task.id, v);
      break;
    case 'start':
      if (v && Number.isNaN(parseDate(v))) {
        return null;
      }
      out = withSchedule(line, v ?? '', length);
      break;
    case 'after': {
      if (v && !/^[\w.-]+(?:[\s,]+[\w.-]+)*$/.test(v)) {
        return null;
      }
      // clearing it pins the task where it is now
      out = withSchedule(line, v ? `after ${v.split(/[\s,]+/).join(', ')}` : isoDay(task.start), length);
      break;
    }
    case 'end':
    case 'length':
      if (v && (edit.key === 'end' ? Number.isNaN(parseDate(v)) : !parseSpan(v))) {
        return null;
      }
      length = v ?? '';
      if (edit.key === 'end') {
        start ||= v ? isoDay(task.start) : '';
      }
      out = withSchedule(line, start, length);
      break;
    default:
      out = setLineProp(line, HEAD_RE, edit.key, v);
  }
  if (out === null || out === line) {
    return null;
  }
  next[i] = out;
  return { body: next, id: task.id };
}
