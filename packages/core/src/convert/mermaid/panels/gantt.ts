/** Mermaid gantt to a yuhwa gantt panel. */
import { ACC_RE, type Converter, type Ctx, type Line, oneLine, panel, panelId, q, toId } from '../util.ts';
import { formatSchedule } from '../../../plugins/gantt/parse.ts';
import { readStatements, SECTION_RE, type TitleState } from './common.ts';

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
  for (const statement of lines) {
    const match = statement.text.match(GANTT_TASK_RE);
    if (
      !match ||
      /^(title|dateFormat|section)\b/.test(statement.text) ||
      GANTT_SKIP.test(statement.text) ||
      ACC_RE.test(statement.text)
    ) {
      continue;
    }
    const items = match[2]
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    tasks.push({ l: statement, label: match[1], items });
    const fields = items.filter((item) => !TAGS.has(item));
    if (fields.length === 3) {
      taken.add(toId(fields[0]));
    }
  }
  return { tasks, taken };
}

/** `t1`, `t2`, … skipping ids already taken */
function idGenerator(taken: Set<string>): () => string {
  let count = 0;
  return () => {
    let id: string;
    do {
      id = `t${++count}`;
    } while (taken.has(id));
    return id;
  };
}

/** a task length; minutes and seconds round up to 1h */
function ganttLength(length: string, ctx: Ctx, line: number): string {
  const match = length.match(GANTT_LENGTH_RE);
  if (!match || ['h', 'd', 'w'].includes(match[2])) {
    return length;
  }
  ctx.warnOnce('mins', line, 'minute and second lengths are rounded up to 1h');
  return '1h';
}

/** a task start, with `after a b` ids mapped to their yuhwa ids */
function ganttStart(start: string, idMap: Map<string, string>): string {
  return start.replace(
    /^after\s+(.*)$/,
    (_, ids: string) =>
      'after ' +
      ids
        .split(/\s+/)
        .map((id) => idMap.get(id) ?? toId(id))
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
  const readTask = (statement: Line, task: GanttTask) => {
    const tags = task.items.filter((item) => TAGS.has(item));
    const fields = task.items.filter((item) => !TAGS.has(item));
    const { id, from, to: end } = taskFields(fields);
    if (fields.length >= 3) {
      idMap.set(fields[0], id);
    }
    if (fields.length > 3) {
      ctx.warn(statement.line, `extra task fields "${fields.slice(3).join(', ')}" are skipped`);
    }
    if (first && !from) {
      ctx.warn(statement.line, 'the first task has no start date');
    }
    first = false;
    let to = end;
    if (to?.startsWith('until ')) {
      ctx.warnOnce('until', statement.line, '"until" ends become a 1d length');
      to = '1d';
    }
    if (to) {
      to = ganttLength(to, ctx, statement.line);
    }
    const start = from ? ganttStart(from, idMap) : '';
    const value = formatSchedule(start, tags.includes('milestone') ? '' : (to ?? ''));
    const head = [id, q(oneLine(task.label)), tags.length ? `[${tags.join(', ')}]` : ''].filter(Boolean).join(' ');
    body.push(value ? `${head}: ${value}` : head);
  };

  readStatements(lines, ctx, state, (statement) => {
    const text = statement.text;
    const dateFormat = text.match(/^dateFormat\s+(.*)$/);
    if (dateFormat) {
      if (!/^YYYY-MM-DD( HH:mm)?$/.test(dateFormat[1].trim())) {
        ctx.warn(
          statement.line,
          `dateFormat "${dateFormat[1].trim()}" is kept as written; yuhwa reads YYYY-MM-DD dates`,
        );
      }
      return true;
    }
    if (GANTT_SKIP.test(text)) {
      const keyword = text.split(/\s+/)[0];
      ctx.warnOnce(keyword, statement.line, `"${keyword}" is not supported and was skipped`);
      return true;
    }
    const section = text.match(SECTION_RE);
    if (section) {
      body.push(`--- ${oneLine(section[1])} ---`);
      return true;
    }
    const task = tasks[taskIndex];
    if (!task || task.l !== statement) {
      return false;
    }
    taskIndex++;
    readTask(statement, task);
    return true;
  });
  return panel('gantt', panelId(state.title, 'plan'), state.title, [], body);
};
