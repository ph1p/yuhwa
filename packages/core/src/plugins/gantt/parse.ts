/** The gantt body: dates, lengths, sections and tasks, read into a schedule. */
import type { Props } from '../../plugin.ts';
import { parseDate, parseProps, splitTrailingProps, unescape, utcDate, words } from '../../plugin.ts';
import { isComment, sectionParts } from '../shared.ts';

export const DAY = 86_400_000;
/** the largest |ms| a JS Date can hold */
const MAX_TIME = 8.64e15;
/** at most this many axis ticks, however wide the chart */
export const MAX_TICKS = 2000;
/** the widest plot, in font sizes: about 12000px at the default size */
export const MAX_PLOT = 1000;
/** weekends are shaded only over spans up to this many days */
export const MAX_WEEKEND_DAYS = 3660;
export const MONTHS: string[] = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface Task {
  id: string;
  label: string;
  tone?: string;
  done: boolean;
  active: boolean;
  crit: boolean;
  milestone: boolean;
  /** 0..1, NaN when not given */
  progress: number;
  owner?: string;
  start: number;
  end: number;
  after: string[];
  /** `arrows: hide` on the task: no dependency arrows into it */
  noArrows: boolean;
  /** the length as written, when given in months, quarters or years (`2q`) */
  span?: string;
  section: number;
  /** its body line */
  line: number;
  /** the start and the length (or end date) after the colon, as written */
  schedule: { start: string; length: string };
}

/** an arrow drawn by an `a -> b` line: no effect on the dates */
export interface Link {
  from: string;
  to: string;
  /** its body line */
  line: number;
}

export interface Gantt {
  tasks: Task[];
  sections: string[];
  /** color of each section, by index */
  sectionTones: (string | undefined)[];
  /** body line of each section header */
  sectionLines: number[];
  links: Link[];
  min: number;
  max: number;
}

const TASK_RE = /^([\w.-]+)(?:\s+"((?:[^"\\]|\\.)*)")?(?:\s*\[([^\]]*)\])?\s*:\s*(.*)$/;
export const HEAD_RE: RegExp = /^(\s*[\w.-]+(?:\s+"(?:[^"\\]|\\.)*")?)(?:\s*\[([^\]]*)\])?(\s*:.*)$/;
/** a section's name and its `[props]` */
export const SECTION_NAME_RE: RegExp = new RegExp(String.raw`^(|${words()})\s*\[([^\]]*)\]$`);
const SECTION_RE = /^section\s+(.+)$/;
/** `a -> b`, `a -> b -> c`, `a b -> c`: arrows only */
const LINK_RE = /^[\w.-]+(?:\s+[\w.-]+)*(?:\s*->\s*[\w.-]+(?:\s+[\w.-]+)*)+$/;

export { parseDate };

/** a length: `3h`, `5d`, `2w` in ms, or `3mo`, `2q`, `1y` in calendar months; null when not one */
export function parseSpan(raw: string): { ms: number } | { months: number } | null {
  const match = raw.trim().match(/^(\d+(?:\.\d+)?)\s*(h|d|w|mo|q|y)$/i);
  if (!match) {
    return null;
  }
  const unit = match[2].toLowerCase();
  const ms = { h: 3_600_000, d: DAY, w: 7 * DAY }[unit];
  return ms ? { ms: +match[1] * ms } : { months: +match[1] * { mo: 1, q: 3, y: 12 }[unit]! };
}

/** `start` plus `months` calendar months; a fraction adds days */
function addMonths(start: number, months: number): number {
  const date = new Date(start);
  const whole = Math.floor(months);
  const time = utcDate(
    date.getUTCFullYear(),
    date.getUTCMonth() + whole,
    date.getUTCDate(),
    date.getUTCHours(),
    date.getUTCMinutes(),
  );
  return time + (months - whole) * 30.44 * DAY;
}

interface Spec {
  line: number;
  date: number;
  after: string[];
  span: ReturnType<typeof parseSpan>;
  endDate: number;
}

/** a length token at the front: `5d`, `2w`, `3mo` */
const LENGTH_HEAD = /^(\d+(?:\.\d+)?\s*(?:h|d|w|mo|q|y))(?=\s|$)\s*(.*)$/i;

/**
 * The schedule after a task's colon, as written: `5d from 2025-01-06`,
 * `4d after a, b`, `2025-01-06 to 2025-01-20`, `after a` or a bare `5d`.
 * `start` is a date, `after a, b` or '' (it follows the task above);
 * `length` is a length or an end date.
 */
export function splitSchedule(rest: string): { start: string; length: string } {
  let text = rest.trim();
  let length = '';
  const to = text.match(/^(.*?)(?:^|\s)to\s+(\d.*)$/i);
  if (to) {
    text = to[1].trim();
    length = to[2];
  }
  const head = length ? null : text.match(LENGTH_HEAD);
  if (head) {
    length = head[1].replace(/\s+/g, '');
    text = head[2];
  }
  return { start: text.replace(/^from\s+/i, '').trim(), length };
}

/** the text after a task's colon for a start and a length (or end date) */
export function formatSchedule(start: string, length: string): string {
  const span = parseSpan(length) ? length : '';
  const end = span ? '' : length;
  const after = /^after\s/i.test(start);
  return [span, start && span && !after ? `from ${start}` : start, end && `to ${end}`].filter(Boolean).join(' ');
}

/** the ids of `after a, b` */
export const afterIds = (start: string): string[] =>
  start
    .slice(6)
    .split(/[\s,]+/)
    .filter(Boolean);

/** the day a `today:` value marks: `now` is the current day; NaN when none */
export const todayOf = (value: string | undefined): number =>
  value === 'now' ? Math.floor(Date.now() / DAY) * DAY : parseDate(value ?? '');

export function parseGantt(body: string[], props: Props, warn: (i: number, msg: string) => void): Gantt {
  const tasks: Task[] = [];
  const specs: Spec[] = [];
  const sections: string[] = [];
  const sectionTones: (string | undefined)[] = [];
  const sectionLines: number[] = [];
  const links: Link[] = [];
  body.forEach((raw, lineIndex) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return;
    }
    const name = sectionParts(line)?.name ?? line.match(SECTION_RE)?.[1].trim();
    if (name !== undefined) {
      const propsMatch = name.match(SECTION_NAME_RE);
      sections.push(propsMatch ? propsMatch[1] : name);
      sectionTones.push(propsMatch ? parseProps(propsMatch[2]).color : undefined);
      sectionLines.push(lineIndex);
      return;
    }
    if (LINK_RE.test(line)) {
      const hops = line.split('->').map((hop) => hop.trim().split(/\s+/));
      for (let hop = 1; hop < hops.length; hop++) {
        for (const from of hops[hop - 1]) {
          for (const to of hops[hop]) {
            links.push({ from, to, line: lineIndex });
          }
        }
      }
      return;
    }
    const [core, tail] = splitTrailingProps(line);
    const match = core.match(TASK_RE);
    if (!match) {
      return warn(
        lineIndex,
        `gantt: cannot read "${line}" (expected "id: 5d from 2025-01-06", "a -> b" or "--- Section ---")`,
      );
    }
    const [, id, label, rawProps, rest] = match;
    if (tasks.some((task) => task.id === id)) {
      warn(lineIndex, `gantt: task "${id}" is defined twice`);
    }
    const taskProps = { ...parseProps(rawProps), ...tail };
    const milestone = taskProps.milestone === 'true';
    const spec: Spec = { line: lineIndex, date: NaN, after: [], span: null, endDate: NaN };
    const { start: first, length: second } = splitSchedule(rest);
    if (/^after\s/i.test(first)) {
      spec.after = afterIds(first);
    } else if (first) {
      spec.date = parseDate(first);
      if (Number.isNaN(spec.date)) {
        warn(
          lineIndex,
          `gantt: cannot read "${rest.trim()}": write a length (3h, 5d, 2w, 3mo, 2q, 1y), then "from DATE" or "after a, b"`,
        );
      }
    }
    if (second) {
      spec.span = parseSpan(second);
      if (!spec.span) {
        spec.endDate = parseDate(second);
        if (Number.isNaN(spec.endDate)) {
          warn(
            lineIndex,
            first
              ? `gantt: "${second}" is not an end date (YYYY-MM-DD)`
              : `gantt: "${second}" is not a date (YYYY-MM-DD)`,
          );
        }
      }
    } else if (!milestone && first) {
      warn(lineIndex, `gantt: task "${id}" needs a length, e.g. "${formatSchedule(first, '3d')}"`);
    }
    const progress =
      taskProps.progress === undefined
        ? NaN
        : parseFloat(taskProps.progress) / (taskProps.progress.endsWith('%') ? 100 : 1);
    if (taskProps.progress !== undefined && !(progress >= 0 && progress <= 1)) {
      warn(lineIndex, `gantt: progress "${taskProps.progress}" must be 0% to 100%`);
    }
    tasks.push({
      id,
      label: label === undefined ? id : unescape(label),
      tone: taskProps.color,
      progress: Math.min(1, Math.max(0, progress)),
      owner: taskProps.owner,
      done: taskProps.done === 'true',
      active: taskProps.active === 'true',
      crit: taskProps.crit === 'true',
      milestone,
      start: NaN,
      end: NaN,
      after: spec.after,
      noArrows: taskProps.arrows === 'hide',
      span: spec.span && 'months' in spec.span ? second.replace(/\s+/g, '') : undefined,
      line: lineIndex,
      schedule: { start: first, length: second },
      section: sections.length - 1,
    });
    specs.push(spec);
  });

  // resolve starts: `after` chains may point down the list, so walk them
  const byId = new Map(tasks.map((task, index) => [task.id, index]));
  const state = tasks.map(() => 0); // 0 new, 1 visiting, 2 done
  const known = specs.map((spec) => spec.date).filter((date) => !Number.isNaN(date));
  const fallback = known.length ? known.reduce((earliest, date) => Math.min(earliest, date)) : Date.UTC(2025, 0, 1);
  // what a task waits for: its `after` ids, or the task above when it has no date
  const depsOf = (taskIndex: number): (string | number)[] => {
    const spec = specs[taskIndex];
    if (spec.after.length) {
      return spec.after;
    }
    return Number.isNaN(spec.date) && taskIndex > 0 ? [taskIndex - 1] : [];
  };
  const finish = (taskIndex: number, ends: number[]): number => {
    const task = tasks[taskIndex];
    const spec = specs[taskIndex];
    let start = spec.date;
    if (spec.after.length) {
      start = ends.length ? ends.reduce((latest, end) => Math.max(latest, end)) : fallback;
    } else if (Number.isNaN(start)) {
      if (taskIndex > 0) {
        start = ends[0];
      } else {
        warn(spec.line, `gantt: the first task needs a start date`);
        start = fallback;
      }
    }
    task.start = start;
    task.end = task.milestone
      ? start
      : spec.span && 'ms' in spec.span
        ? start + spec.span.ms
        : spec.span
          ? addMonths(start, spec.span.months)
          : !Number.isNaN(spec.endDate)
            ? Math.max(start, spec.endDate)
            : start + DAY;
    if (!(Math.abs(task.end) <= MAX_TIME)) {
      warn(spec.line, `gantt: task "${task.id}" ends past the last date a chart can show`);
      task.end = start;
    }
    state[taskIndex] = 2;
    return task.end;
  };
  // an explicit stack, not recursion: a long `after` chain must not overflow
  interface Frame {
    task: number;
    deps: (string | number)[];
    /** the next dep to resolve */
    next: number;
    ends: number[];
  }
  const resolve = (root: number) => {
    if (state[root] !== 0) {
      return;
    }
    state[root] = 1;
    const stack: Frame[] = [{ task: root, deps: depsOf(root), next: 0, ends: [] }];
    while (stack.length) {
      const frame = stack[stack.length - 1];
      if (frame.next < frame.deps.length) {
        const dep = frame.deps[frame.next++];
        const depIndex = typeof dep === 'number' ? dep : byId.get(dep);
        if (depIndex === undefined) {
          warn(specs[frame.task].line, `gantt: "after ${dep}": no task "${dep}"`);
        } else if (state[depIndex] === 2) {
          frame.ends.push(tasks[depIndex].end);
        } else if (state[depIndex] === 1) {
          warn(specs[depIndex].line, `gantt: "${tasks[depIndex].id}" depends on itself through "after"`);
          frame.ends.push(fallback);
        } else {
          state[depIndex] = 1;
          stack.push({ task: depIndex, deps: depsOf(depIndex), next: 0, ends: [] });
        }
        continue;
      }
      stack.pop();
      const end = finish(frame.task, frame.ends);
      if (stack.length) {
        stack[stack.length - 1].ends.push(end);
      }
    }
  };
  tasks.forEach((_task, index) => resolve(index));
  links.forEach((link) => {
    for (const id of [link.from, link.to]) {
      if (!byId.has(id)) {
        warn(link.line, `gantt: "${link.from} -> ${link.to}": no task "${id}"`);
      }
    }
  });
  let min = tasks.length ? Infinity : 0;
  let max = tasks.length ? -Infinity : 0;
  for (const task of tasks) {
    min = Math.min(min, task.start);
    max = Math.max(max, task.end);
  }
  const today = todayOf(props.today);
  // the marker only shows inside the chart's dates: say so, or it seems to do nothing
  if (tasks.length && (today < min || today > max)) {
    warn(
      -1,
      `gantt: today (${new Date(today).toISOString().slice(0, 10)}) is outside the chart's dates, so no marker shows`,
    );
  }
  return { tasks, sections, sectionTones, sectionLines, links, min, max };
}
