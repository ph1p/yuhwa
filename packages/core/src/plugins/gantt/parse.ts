/** The gantt body: dates, lengths, sections and tasks, read into a schedule. */
import type { Props } from '../../plugin.ts';
import { parseDate, parseProps, splitTrailingProps, unescape, utcDate } from '../../plugin.ts';
import { isComment } from '../shared.ts';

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
  /** colour of each section, by index */
  sectionTones: (string | undefined)[];
  /** body line of each section header */
  sectionLines: number[];
  links: Link[];
  min: number;
  max: number;
}

const TASK_RE = /^([\w.-]+)(?:\s+"((?:[^"\\]|\\.)*)")?(?:\s*\[([^\]]*)\])?\s*:\s*(.*)$/;
export const HEAD_RE: RegExp = /^(\s*[\w.-]+(?:\s+"(?:[^"\\]|\\.)*")?)(?:\s*\[([^\]]*)\])?(\s*:.*)$/;
const SECTION_RE = /^(?:-{3,}\s*(.*?)\s*-{3,}|section\s+(.+))$/;
/** `a -> b`, `a -> b -> c`, `a b -> c`: arrows only */
const LINK_RE = /^[\w.-]+(?:\s+[\w.-]+)*(?:\s*->\s*[\w.-]+(?:\s+[\w.-]+)*)+$/;

export { parseDate };

/** a length: `3h`, `5d`, `2w` in ms, or `3mo`, `2q`, `1y` in calendar months; null when not one */
export function parseSpan(raw: string): { ms: number } | { months: number } | null {
  const m = raw.trim().match(/^(\d+(?:\.\d+)?)\s*(h|d|w|mo|q|y)$/i);
  if (!m) {
    return null;
  }
  const unit = m[2].toLowerCase();
  const ms = { h: 3_600_000, d: DAY, w: 7 * DAY }[unit];
  return ms ? { ms: +m[1] * ms } : { months: +m[1] * { mo: 1, q: 3, y: 12 }[unit]! };
}

/** `start` plus `months` calendar months; a fraction adds days */
function addMonths(start: number, months: number): number {
  const d = new Date(start);
  const whole = Math.floor(months);
  const t = utcDate(d.getUTCFullYear(), d.getUTCMonth() + whole, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes());
  return t + (months - whole) * 30.44 * DAY;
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
export const todayOf = (v: string | undefined): number =>
  v === 'now' ? Math.floor(Date.now() / DAY) * DAY : parseDate(v ?? '');

export function parseGantt(body: string[], props: Props, warn: (i: number, msg: string) => void): Gantt {
  const tasks: Task[] = [];
  const specs: Spec[] = [];
  const sections: string[] = [];
  const sectionTones: (string | undefined)[] = [];
  const sectionLines: number[] = [];
  const links: Link[] = [];
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return;
    }
    const sec = line.match(SECTION_RE);
    if (sec) {
      const name = (sec[1] ?? sec[2]).trim();
      const pm = name.match(/^(.*?)\s*\[([^\]]*)\]$/);
      sections.push(pm ? pm[1] : name);
      sectionTones.push(pm ? parseProps(pm[2]).color : undefined);
      sectionLines.push(i);
      return;
    }
    if (LINK_RE.test(line)) {
      const hops = line.split('->').map((x) => x.trim().split(/\s+/));
      for (let k = 1; k < hops.length; k++) {
        for (const from of hops[k - 1]) {
          for (const to of hops[k]) {
            links.push({ from, to, line: i });
          }
        }
      }
      return;
    }
    const [core, tail] = splitTrailingProps(line);
    const m = core.match(TASK_RE);
    if (!m) {
      return warn(i, `gantt: cannot read "${line}" (expected "id: 5d from 2025-01-06", "a -> b" or "--- Section ---")`);
    }
    const [, id, label, rawProps, rest] = m;
    if (tasks.some((t) => t.id === id)) {
      warn(i, `gantt: task "${id}" is defined twice`);
    }
    const p = { ...parseProps(rawProps), ...tail };
    const milestone = p.milestone === 'true';
    const spec: Spec = { line: i, date: NaN, after: [], span: null, endDate: NaN };
    const { start: first, length: second } = splitSchedule(rest);
    if (/^after\s/i.test(first)) {
      spec.after = afterIds(first);
    } else if (first) {
      spec.date = parseDate(first);
      if (Number.isNaN(spec.date)) {
        warn(
          i,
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
            i,
            first
              ? `gantt: "${second}" is not an end date (YYYY-MM-DD)`
              : `gantt: "${second}" is not a date (YYYY-MM-DD)`,
          );
        }
      }
    } else if (!milestone && first) {
      warn(i, `gantt: task "${id}" needs a length, e.g. "${formatSchedule(first, '3d')}"`);
    }
    const progress = p.progress === undefined ? NaN : parseFloat(p.progress) / (p.progress.endsWith('%') ? 100 : 1);
    if (p.progress !== undefined && !(progress >= 0 && progress <= 1)) {
      warn(i, `gantt: progress "${p.progress}" must be 0% to 100%`);
    }
    tasks.push({
      id,
      label: label === undefined ? id : unescape(label),
      tone: p.color,
      progress: Math.min(1, Math.max(0, progress)),
      owner: p.owner,
      done: p.done === 'true',
      active: p.active === 'true',
      crit: p.crit === 'true',
      milestone,
      start: NaN,
      end: NaN,
      after: spec.after,
      noArrows: p.arrows === 'hide',
      span: spec.span && 'months' in spec.span ? second.replace(/\s+/g, '') : undefined,
      line: i,
      schedule: { start: first, length: second },
      section: sections.length - 1,
    });
    specs.push(spec);
  });

  // resolve starts: `after` chains may point down the list, so walk them
  const byId = new Map(tasks.map((t, i) => [t.id, i]));
  const state: number[] = tasks.map(() => 0); // 0 new, 1 visiting, 2 done
  const known = specs.map((s) => s.date).filter((x) => !Number.isNaN(x));
  const fallback = known.length ? known.reduce((a, b) => Math.min(a, b)) : Date.UTC(2025, 0, 1);
  // what a task waits for: its `after` ids, or the task above when it has no date
  const depsOf = (i: number): (string | number)[] => {
    const s = specs[i];
    if (s.after.length) {
      return s.after;
    }
    return Number.isNaN(s.date) && i > 0 ? [i - 1] : [];
  };
  const finish = (i: number, ends: number[]): number => {
    const t = tasks[i];
    const s = specs[i];
    let start = s.date;
    if (s.after.length) {
      start = ends.length ? ends.reduce((a, b) => Math.max(a, b)) : fallback;
    } else if (Number.isNaN(start)) {
      if (i > 0) {
        start = ends[0];
      } else {
        warn(s.line, `gantt: the first task needs a start date`);
        start = fallback;
      }
    }
    t.start = start;
    t.end = t.milestone
      ? start
      : s.span && 'ms' in s.span
        ? start + s.span.ms
        : s.span
          ? addMonths(start, s.span.months)
          : !Number.isNaN(s.endDate)
            ? Math.max(start, s.endDate)
            : start + DAY;
    if (!(Math.abs(t.end) <= MAX_TIME)) {
      warn(s.line, `gantt: task "${t.id}" ends past the last date a chart can show`);
      t.end = start;
    }
    state[i] = 2;
    return t.end;
  };
  // an explicit stack, not recursion: a long `after` chain must not overflow
  interface Frame {
    i: number;
    deps: (string | number)[];
    k: number;
    ends: number[];
  }
  const resolve = (root: number) => {
    if (state[root] !== 0) {
      return;
    }
    state[root] = 1;
    const stack: Frame[] = [{ i: root, deps: depsOf(root), k: 0, ends: [] }];
    while (stack.length) {
      const fr = stack[stack.length - 1];
      if (fr.k < fr.deps.length) {
        const d = fr.deps[fr.k++];
        const j = typeof d === 'number' ? d : byId.get(d);
        if (j === undefined) {
          warn(specs[fr.i].line, `gantt: "after ${d}": no task "${d}"`);
        } else if (state[j] === 2) {
          fr.ends.push(tasks[j].end);
        } else if (state[j] === 1) {
          warn(specs[j].line, `gantt: "${tasks[j].id}" depends on itself through "after"`);
          fr.ends.push(fallback);
        } else {
          state[j] = 1;
          stack.push({ i: j, deps: depsOf(j), k: 0, ends: [] });
        }
        continue;
      }
      stack.pop();
      const end = finish(fr.i, fr.ends);
      if (stack.length) {
        stack[stack.length - 1].ends.push(end);
      }
    }
  };
  tasks.forEach((_, i) => resolve(i));
  links.forEach((l) => {
    for (const id of [l.from, l.to]) {
      if (!byId.has(id)) {
        warn(l.line, `gantt: "${l.from} -> ${l.to}": no task "${id}"`);
      }
    }
  });
  let min = tasks.length ? Infinity : 0;
  let max = tasks.length ? -Infinity : 0;
  for (const t of tasks) {
    min = Math.min(min, t.start);
    max = Math.max(max, t.end);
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
