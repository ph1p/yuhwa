/** Mermaid gantt to a yuhwa gantt panel. */
import { ACC_RE, type Converter, type Ctx, type Line, oneLine, panel, panelId, q, toId } from '../util.ts';
import { formatSchedule } from '../../../plugins/gantt/parse.ts';
import { readStatements, SECTION_RE, type TitleState } from './common.ts';

// ---------------------------------------------------------------- gantt

const TAGS = new Set(['done', 'active', 'crit', 'milestone']);
const GANTT_SKIP =
  /^(axisFormat|tickInterval|excludes|includes|weekday|weekend|todayMarker|inclusiveEndDates|topAxis|displayMode|click)\b/;
const GANTT_TASK_RE = /^([^:]+?)\s*:\s*(.*)$/;
const GANTT_LENGTH_RE = /^(\d+(?:\.\d+)?)(ms|s|m|h|d|w)$/;

interface GanttTask {
  l: Line;
  label: string;
  items: string[];
}

/**
 * Pass 1: every task line with its comma-separated fields, plus the ids
 * Mermaid gives, so generated ones do not collide.
 */
function ganttTasks(lines: Line[]): { tasks: GanttTask[]; taken: Set<string> } {
  const taken = new Set<string>();
  const tasks: GanttTask[] = [];
  for (const l of lines) {
    const m = l.text.match(GANTT_TASK_RE);
    if (!m || /^(title|dateFormat|section)\b/.test(l.text) || GANTT_SKIP.test(l.text) || ACC_RE.test(l.text)) {
      continue;
    }
    const items = m[2]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    tasks.push({ l, label: m[1], items });
    const fields = items.filter((i) => !TAGS.has(i));
    if (fields.length === 3) {
      taken.add(toId(fields[0]));
    }
  }
  return { tasks, taken };
}

/** `t1`, `t2`, … skipping ids already taken */
function idGenerator(taken: Set<string>): () => string {
  let n = 0;
  return () => {
    let id: string;
    do {
      id = `t${++n}`;
    } while (taken.has(id));
    return id;
  };
}

/** a task length; minutes and seconds round up to 1h */
function ganttLength(s: string, ctx: Ctx, line: number): string {
  const m = s.match(GANTT_LENGTH_RE);
  if (!m || ['h', 'd', 'w'].includes(m[2])) {
    return s;
  }
  ctx.warnOnce('mins', line, 'minute and second lengths are rounded up to 1h');
  return '1h';
}

/** a task start, with `after a b` ids mapped to their yuhwa ids */
function ganttStart(s: string, idMap: Map<string, string>): string {
  return s.replace(
    /^after\s+(.*)$/,
    (_, ids: string) =>
      'after ' +
      ids
        .split(/\s+/)
        .map((x) => idMap.get(x) ?? toId(x))
        .join(', '),
  );
}

export const gantt: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const { tasks, taken } = ganttTasks(lines);
  const nextId = idGenerator(taken);
  const idMap = new Map<string, string>();
  const body: string[] = [];
  let taskIndex = 0;
  let first = true;

  /** `id, start, end`, `start, end` or `end` (tags removed) */
  const taskFields = (fields: string[]): { id: string; from?: string; to?: string } => {
    if (fields.length >= 3) {
      return { id: toId(fields[0]), from: fields[1], to: fields[2] };
    }
    if (fields.length === 2) {
      return { id: nextId(), from: fields[0], to: fields[1] };
    }
    return { id: nextId(), to: fields[0] };
  };

  /** a task line as `id "label" [tags]: 5d from 2025-01-06` */
  const readTask = (l: Line, task: GanttTask): void => {
    const tags = task.items.filter((i) => TAGS.has(i));
    const fields = task.items.filter((i) => !TAGS.has(i));
    const { id, from, to: end } = taskFields(fields);
    if (fields.length >= 3) {
      idMap.set(fields[0], id);
    }
    if (fields.length > 3) {
      ctx.warn(l.line, `extra task fields "${fields.slice(3).join(', ')}" are skipped`);
    }
    if (first && !from) {
      ctx.warn(l.line, 'the first task has no start date');
    }
    first = false;
    let to = end;
    if (to?.startsWith('until ')) {
      ctx.warnOnce('until', l.line, '"until" ends become a 1d length');
      to = '1d';
    }
    if (to) {
      to = ganttLength(to, ctx, l.line);
    }
    const start = from ? ganttStart(from, idMap) : '';
    const value = formatSchedule(start, tags.includes('milestone') ? '' : (to ?? ''));
    const head = [id, q(oneLine(task.label)), tags.length ? `[${tags.join(', ')}]` : ''].filter(Boolean).join(' ');
    body.push(value ? `${head}: ${value}` : head);
  };

  readStatements(lines, ctx, state, (l) => {
    const t = l.text;
    const dateFormat = t.match(/^dateFormat\s+(.*)$/);
    if (dateFormat) {
      if (!/^YYYY-MM-DD( HH:mm)?$/.test(dateFormat[1].trim())) {
        ctx.warn(l.line, `dateFormat "${dateFormat[1].trim()}" is kept as written; yuhwa reads YYYY-MM-DD dates`);
      }
      return true;
    }
    if (GANTT_SKIP.test(t)) {
      const keyword = t.split(/\s+/)[0];
      ctx.warnOnce(keyword, l.line, `"${keyword}" is not supported and was skipped`);
      return true;
    }
    const section = t.match(SECTION_RE);
    if (section) {
      body.push(`--- ${oneLine(section[1])} ---`);
      return true;
    }
    const task = tasks[taskIndex];
    if (!task || task.l !== l) {
      return false;
    }
    taskIndex++;
    readTask(l, task);
    return true;
  });
  return panel('gantt', panelId(state.title, 'plan'), state.title, [], body);
};
