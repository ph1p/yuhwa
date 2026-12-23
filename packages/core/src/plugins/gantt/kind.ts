/** The gantt panel kind: guide, parse, render and draggable parts. */
import type { PanelEditing, PanelKind, PanelPart, PartChange, PartEdit } from '../../plugin.ts';
import { isoDay, parseProps, plainText, quote, serializeProps, setLineProp, splitTrailingProps } from '../../plugin.ts';
import { lengthLabel } from './axis.ts';
import {
  formatSchedule,
  type Gantt,
  HEAD_RE,
  parseDate,
  parseGantt,
  parseSpan,
  SECTION_NAME_RE,
  type Task,
  todayOf,
} from './parse.ts';
import { ganttHandles, measureGantt, renderGantt } from './render.ts';
import { padOf, sectionParts } from '../shared.ts';

const GANTT_EXAMPLE = `gantt plan "Q1 plan" {
  today: 2025-01-20
  --- Design ---
  research "User research": 5d from 2025-01-06
  wireframes [blue, done]: 4d after research
  review [milestone]: after wireframes
  --- Build ---
  api "Build API" [green, active, progress: 40%]: 2w from 2025-01-15
  ui [crit, owner: ana]: 10d after wireframes, api
  launch [milestone]: 2025-02-14
}`;

const TEXT_BAR_WIDTH = 30;

function ganttText(gantt: Gantt, opts: { ascii: boolean }): string[] {
  const [filled, open, diamond] = opts.ascii ? ['#', '=', '*'] : ['█', '░', '◆'];
  const span = gantt.max - gantt.min;
  const column = (time: number) => (span > 0 ? Math.round(((time - gantt.min) / span) * (TEXT_BAR_WIDTH - 1)) : 0);
  const names = gantt.tasks.map((task) => plainText(task.label));
  const nameWidth = Math.max(0, ...names.map((name) => name.length));
  const dates = gantt.tasks.map((task) =>
    task.milestone ? isoDay(task.start) : `${isoDay(task.start)} .. ${isoDay(task.end)}`,
  );
  const dateWidth = Math.max(0, ...dates.map((date) => date.length));
  const rows: string[] = [];
  let section = -1;
  const sectionRow = (index: number) => rows.push(plainText(gantt.sections[index] || '(untitled)'));
  gantt.tasks.forEach((task, index) => {
    while (section < task.section) {
      sectionRow(++section);
    }
    const first = column(task.start);
    const bar = Array<string>(TEXT_BAR_WIDTH).fill(' ');
    if (task.milestone) {
      bar[first] = diamond;
    } else {
      const last = Math.max(first, column(task.end) - 1);
      const doneUntil = task.done
        ? last + 1
        : Number.isNaN(task.progress)
          ? first
          : first + Math.round(task.progress * (last - first + 1));
      for (let at = first; at <= last; at++) {
        bar[at] = at < doneUntil ? filled : open;
      }
    }
    const notes = [
      task.done && 'done',
      task.active && 'active',
      task.crit && 'crit',
      !task.done && !Number.isNaN(task.progress) && `${Math.round(task.progress * 100)}%`,
      task.after.length > 0 && `after ${task.after.join(', ')}`,
      task.owner && `@${task.owner}`,
    ].filter(Boolean);
    const indent = task.section < 0 ? '' : '  ';
    const head = `${indent}${names[index].padEnd(nameWidth)}  ${dates[index].padEnd(dateWidth)}  ${bar.join('')}`;
    rows.push((notes.length ? `${head}  ${notes.join(' ')}` : head).trimEnd());
  });
  while (section < gantt.sections.length - 1) {
    sectionRow(++section);
  }
  for (const link of gantt.links) {
    rows.push(`${link.from} -> ${link.to}`);
  }
  return rows;
}

export const ganttKind: PanelKind<Gantt> = {
  name: 'gantt',
  title: 'Gantt chart',
  description: 'Tasks as bars on a time axis, with dependencies and milestones.',
  aliases: { roadmap: '' },
  guide:
    '`id "Label" [color, done, active, crit, milestone, progress: 60%, owner: ana, arrows: hide]: 5d from 2025-01-06`. The length (3h, 5d, 2w, 3mo, 2q, 1y) comes first, then `from DATE` (2025-01-06, 2025-03, 2025-Q2) or `after a, b`; a bare length follows the task above; `2025-01-06 to 2025-01-20` gives an end date; a milestone has no length. `a -> b` draws an arrow without moving dates. `--- Section [color] ---` groups rows.',
  layoutParts: 'a task id adds room above its row',
  syntax: 'gantt id "Title" { today: 2025-01-20; api "Build API": 2w from 2025-01-06 }',
  options: {
    today: 'date',
    scale: ['day', 'week', 'month', 'quarter', 'year'],
    bars: ['soft', 'solid', 'outline', 'thin'],
    labels: ['left', 'bar'],
    notes: ['length', 'dates', 'none'],
    density: ['compact', 'normal', 'loose'],
    rows: ['striped', 'plain'],
    grid: ['show', 'hide'],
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
    weekends:
      'show shades Saturdays and Sundays behind the bars; hide (the default) leaves them plain. The days stay on the axis either way',
    arrows: 'the dependency lines; hide keeps only `a -> b` links',
  },
  example: GANTT_EXAMPLE,
  text: ganttText,
  parse: parseGantt,
  measure: measureGantt,
  render: renderGantt,
};

/** The editor's half of {@link ganttKind}: drag handles and part edits. */
export const ganttEditing: PanelEditing<Gantt> = {
  parts: ganttParts,
  editPart: editGantt,
  adds: 'task',
  handles: ganttHandles,
};

const FLAGS = ['done', 'active', 'crit', 'milestone'] as const;

/** a section's part id: a space never occurs in a task id, so the two cannot clash */
const sectionId = (index: number) => `section ${index + 1}`;

/** the group a task's row sits under in an editor: its section, or `tasks` above the first */
const groupOf = (gantt: Gantt, index: number) =>
  index < 0 ? 'tasks' : gantt.sections[index] || `section ${index + 1}`;

/** what a task's length field shows: the length as written, or one that reads back the same */
function lengthOf(task: Task): string {
  if (task.span) {
    return task.span;
  }
  const { start, length } = task.schedule;
  return start && parseSpan(length) ? length : lengthLabel(task.end - task.start);
}

/** each section with its tasks under it: label, dates, flags and moves */
function ganttParts(gantt: Gantt): PanelPart[] {
  const out: PanelPart[] = [];
  let sectionIndex = -1;
  const sectionPart = (index: number): PanelPart => ({
    id: sectionId(index),
    label: `section: ${gantt.sections[index] || '(untitled)'}`,
    kind: groupOf(gantt, index),
    tone: gantt.sectionTones[index],
    fields: { text: 'text' },
    values: { text: gantt.sections[index] },
    actions: ['remove', 'add'],
    adds: 'task',
  });
  for (const task of gantt.tasks) {
    // sections with no tasks come before the task that follows them
    while (sectionIndex < task.section) {
      out.push(sectionPart(++sectionIndex));
    }
    out.push({
      id: task.id,
      label: `${task.milestone ? '◆ ' : ''}${task.label === task.id ? task.id : `${task.id}: ${task.label}`}`,
      kind: groupOf(gantt, task.section),
      tone: task.tone,
      fields: {
        text: 'text',
        start: 'date',
        after: 'text',
        ...(task.milestone ? {} : { end: 'date' as const, length: 'text' as const }),
        ...Object.fromEntries(FLAGS.map((flag) => [flag, 'flag' as const])),
        progress: 'text',
        owner: 'text',
        arrows: ['', 'hide'],
      },
      values: {
        text: task.label,
        start: isoDay(task.start),
        after: task.after.join(' '),
        ...(task.milestone ? {} : { end: isoDay(task.end), length: lengthOf(task) }),
        ...Object.fromEntries(FLAGS.filter((flag) => task[flag]).map((flag) => [flag, 'true'])),
        ...(Number.isNaN(task.progress) ? {} : { progress: `${Math.round(task.progress * 100)}%` }),
        ...(task.owner ? { owner: task.owner } : {}),
        ...(task.noArrows ? { arrows: 'hide' } : {}),
      },
      actions: ['up', 'down', 'remove'],
    });
  }
  while (sectionIndex < gantt.sections.length - 1) {
    out.push(sectionPart(++sectionIndex));
  }
  return out;
}

/** a task line with its label set, or its id alone when the label is empty or the id */
function withLabel(line: string, id: string, value: string | null): string | null {
  const [core] = splitTrailingProps(line);
  const match = core.match(HEAD_RE);
  if (!match) {
    return null;
  }
  const pad = padOf(match[1]);
  return pad + id + (value && value !== id ? ` ${quote(value)}` : '') + line.slice(match[1].length);
}

/** a task line with the schedule after its colon replaced */
function withSchedule(line: string, start: string, length: string): string | null {
  const [core] = splitTrailingProps(line);
  const match = core.match(HEAD_RE);
  if (!match) {
    return null;
  }
  const colon = match[3].indexOf(':');
  const rest = `${match[3].slice(0, colon + 1)} ${formatSchedule(start, length)}`.trimEnd();
  // the last group runs to the end of the line, so the head is what comes before it
  return core.slice(0, core.length - match[3].length) + rest + line.slice(core.length);
}

/** a section header with its name or color set, written in the form it has */
function withSection(line: string, key: string, value: string | null): string | null {
  const keyword = line.match(/^(\s*section\s+)(.+)$/);
  const section = sectionParts(line) ?? (keyword && { open: keyword[1], name: keyword[2], close: '' });
  if (!section) {
    return null;
  }
  const propsMatch = section.name.match(SECTION_NAME_RE);
  let name = propsMatch ? propsMatch[1] : section.name;
  const props = parseProps(propsMatch?.[2]);
  if (key === 'text') {
    name = value ?? '';
  } else if (key === 'color') {
    if (value) {
      props.color = value;
    } else {
      delete props.color;
    }
  } else {
    return null;
  }
  const serialized = serializeProps(props);
  const inner = [name, serialized && `[${serialized}]`].filter(Boolean).join(' ');
  // `section` needs a name; the dashed form can stand alone
  return inner || section.close ? section.open + inner + section.close : null;
}

/** an id no task has yet: `task1`, `task2`, … */
function freshId(gantt: Gantt): string {
  const ids = new Set(gantt.tasks.map((task) => task.id));
  let index = gantt.tasks.length + 1;
  while (ids.has(`task${index}`)) {
    index++;
  }
  return `task${index}`;
}

/**
 * One edit to the gantt body:
 * - `set` on a task: its color, label, start, `after` ids, end, length or a
 *   prop. Start, after, end and length keep the rest of `start, length`;
 *   setting the end of a task that follows the one above writes its start
 *   too, as a lone date would read as the start.
 * - `set` on a section: its name or color.
 * - `up` / `down` move a task past the task or section line next to it, so it
 *   can leave its section; `remove` drops a task line, or a section's header
 *   (its tasks join the section above).
 * - `add` appends a task to a section, or after the last task.
 */
function editGantt(body: string[], edit: PartEdit, gantt: Gantt): PartChange | null {
  const sectionIndex =
    edit.op === 'add' && edit.id === undefined
      ? -1
      : gantt.sections.findIndex((_, index) => sectionId(index) === edit.id);
  const task = gantt.tasks.find((entry) => entry.id === edit.id);
  const next = [...body];
  if (edit.op === 'add') {
    if (edit.id !== undefined && sectionIndex < 0) {
      return null;
    }
    // after the last task of the section, or of the chart; right under an empty section's header
    const sectionTasks = gantt.tasks.filter((entry) => sectionIndex < 0 || entry.section === sectionIndex);
    const at = sectionTasks.length
      ? sectionTasks[sectionTasks.length - 1].line + 1
      : sectionIndex >= 0
        ? gantt.sectionLines[sectionIndex] + 1
        : body.length;
    const id = freshId(gantt);
    // a task with no start follows the one above; the very first needs a date
    const first = !gantt.tasks.some((entry) => entry.line < at);
    next.splice(at, 0, `${id} "New task": ${first ? `${isoDay(todayOf('now'))}, ` : ''}3d`);
    return { body: next, id };
  }
  if (sectionIndex >= 0) {
    const lineIndex = gantt.sectionLines[sectionIndex];
    if (edit.op === 'remove') {
      next.splice(lineIndex, 1);
      return { body: next };
    }
    if (edit.op !== 'set') {
      return null;
    }
    const out = withSection(body[lineIndex], edit.key, edit.value?.trim() || null);
    if (out === null || out === body[lineIndex]) {
      return null;
    }
    next[lineIndex] = out;
    return { body: next, id: edit.id };
  }
  if (!task) {
    return null;
  }
  const lineIndex = task.line;
  const line = body[lineIndex];
  if (edit.op === 'remove') {
    next.splice(lineIndex, 1);
    return { body: next };
  }
  if (edit.op !== 'set') {
    // the nearest task or section line: blank lines, comments and links stay put
    const stops = [...gantt.tasks.map((entry) => entry.line), ...gantt.sectionLines];
    const target =
      edit.op === 'up'
        ? Math.max(-1, ...stops.filter((stop) => stop < lineIndex))
        : Math.min(Infinity, ...stops.filter((stop) => stop > lineIndex));
    if (target < 0 || target === Infinity) {
      return null;
    }
    next.splice(lineIndex, 1);
    next.splice(target, 0, line);
    return { body: next, id: task.id };
  }
  const value = edit.value?.trim() || null;
  let { start, length } = task.schedule;
  let out: string | null;
  switch (edit.key) {
    case 'text':
      out = withLabel(line, task.id, value);
      break;
    case 'start':
      if (value && Number.isNaN(parseDate(value))) {
        return null;
      }
      out = withSchedule(line, value ?? '', length);
      break;
    case 'after': {
      if (value && !/^[\w.-]+(?:[\s,]+[\w.-]+)*$/.test(value)) {
        return null;
      }
      // clearing it pins the task where it is now
      out = withSchedule(line, value ? `after ${value.split(/[\s,]+/).join(', ')}` : isoDay(task.start), length);
      break;
    }
    case 'end':
    case 'length':
      if (value && (edit.key === 'end' ? Number.isNaN(parseDate(value)) : !parseSpan(value))) {
        return null;
      }
      length = value ?? '';
      if (edit.key === 'end') {
        start ||= value ? isoDay(task.start) : '';
      }
      out = withSchedule(line, start, length);
      break;
    default:
      out = setLineProp(line, HEAD_RE, edit.key, value);
  }
  if (out === null || out === line) {
    return null;
  }
  next[lineIndex] = out;
  return { body: next, id: task.id };
}
