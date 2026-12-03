/** The gantt body: dates, lengths, sections and tasks, read into a schedule. */
import type { Props } from '../../plugin.ts';
import { parseProps, splitTrailingProps } from '../../plugin.ts';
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
  section: number;
}

export interface Gantt {
  tasks: Task[];
  sections: string[];
  /** colour of each section, by index */
  sectionTones: (string | undefined)[];
  min: number;
  max: number;
}

const TASK_RE = /^([\w.-]+)(?:\s+"((?:[^"\\]|\\.)*)")?(?:\s*\[([^\]]*)\])?\s*:\s*(.*)$/;
export const HEAD_RE: RegExp = /^(\s*[\w.-]+(?:\s+"(?:[^"\\]|\\.)*")?)(?:\s*\[([^\]]*)\])?(\s*:.*)$/;
const SECTION_RE = /^(?:-{3,}\s*(.*?)\s*-{3,}|section\s+(.+))$/;

/** UTC ms of `2025-01-06` or `2025-01-06 14:00`, NaN when invalid */
export function parseDate(s: string): number {
  const m = s.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?$/);
  if (!m) {
    return NaN;
  }
  const [y, mo, d, h = '0', mi = '0'] = m.slice(1);
  // setUTCFullYear, not Date.UTC: that one maps years 0-99 to 1900-1999
  const back = new Date(0);
  back.setUTCFullYear(+y, +mo - 1, +d);
  back.setUTCHours(+h, +mi, 0, 0);
  return back.getUTCFullYear() === +y && back.getUTCMonth() === +mo - 1 && back.getUTCDate() === +d
    ? back.getTime()
    : NaN;
}

/** ms of `3h`, `5d`, `2w`, NaN when not a length */
function parseLength(s: string): number {
  const m = s.trim().match(/^(\d+(?:\.\d+)?)\s*(h|d|w)$/i);
  if (!m) {
    return NaN;
  }
  return +m[1] * { h: 3_600_000, d: DAY, w: 7 * DAY }[m[2].toLowerCase() as 'h' | 'd' | 'w'];
}

interface Spec {
  line: number;
  date: number;
  after: string[];
  len: number;
  endDate: number;
}

export function parseGantt(body: string[], _props: Props, warn: (i: number, msg: string) => void): Gantt {
  const tasks: Task[] = [];
  const specs: Spec[] = [];
  const sections: string[] = [];
  const sectionTones: (string | undefined)[] = [];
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
      return;
    }
    const [core, tail] = splitTrailingProps(line);
    const m = core.match(TASK_RE);
    if (!m) {
      return warn(i, `gantt: cannot read "${line}" (expected "id: 2025-01-06, 5d" or "--- Section ---")`);
    }
    const [, id, label, rawProps, rest] = m;
    if (tasks.some((t) => t.id === id)) {
      warn(i, `gantt: task "${id}" is defined twice`);
    }
    const p = { ...parseProps(rawProps), ...tail };
    const milestone = p.milestone === 'true';
    const spec: Spec = { line: i, date: NaN, after: [], len: NaN, endDate: NaN };
    const parts = rest
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    let k = 0;
    const first = parts[0] ?? '';
    const date = parseDate(first);
    if (/^after\s/i.test(first)) {
      spec.after = first.slice(6).trim().split(/\s+/);
      k = 1;
    } else if (!Number.isNaN(date)) {
      spec.date = date;
      k = 1;
    } else if (first && Number.isNaN(parseLength(first))) {
      warn(i, `gantt: "${first}" is not a date (YYYY-MM-DD), "after id" or a length`);
    }
    const second = parts[k];
    if (second !== undefined) {
      spec.len = parseLength(second);
      if (Number.isNaN(spec.len)) {
        spec.endDate = parseDate(second);
        if (Number.isNaN(spec.endDate)) {
          warn(i, `gantt: "${second}" is not a length (3h, 5d, 2w) or an end date`);
        }
      }
    } else if (!milestone && first) {
      warn(i, `gantt: task "${id}" needs a length, e.g. "${first}, 3d"`);
    }
    const progress = p.progress === undefined ? NaN : parseFloat(p.progress) / (p.progress.endsWith('%') ? 100 : 1);
    if (p.progress !== undefined && !(progress >= 0 && progress <= 1)) {
      warn(i, `gantt: progress "${p.progress}" must be 0% to 100%`);
    }
    tasks.push({
      id,
      label: label?.replace(/\\(.)/g, '$1') ?? id,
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
      : !Number.isNaN(s.len)
        ? start + s.len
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
  let min = tasks.length ? Infinity : 0;
  let max = tasks.length ? -Infinity : 0;
  for (const t of tasks) {
    min = Math.min(min, t.start);
    max = Math.max(max, t.end);
  }
  return { tasks, sections, sectionTones, min, max };
}

/** body index of each task line, in task order */
export function taskLines(body: string[]): number[] {
  const out: number[] = [];
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (line && !isComment(line) && !SECTION_RE.test(line) && TASK_RE.test(splitTrailingProps(line)[0])) {
      out.push(i);
    }
  });
  return out;
}
