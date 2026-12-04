/** Calendar body: one day (or a range of days) and its value per line. */
import type { Props } from '../../plugin.ts';
import { isoDay, onlyColor, parseDate, splitTrailingProps, utcDate } from '../../plugin.ts';

export const DAY = 86_400_000;
/** the longest range a calendar draws */
export const MAX_YEARS = 3;

export interface Entry {
  /** part id: the date as written, `#2`, `#3` … on repeats */
  id: string;
  /** the date or `a..b` range as written */
  date: string;
  /** first and last day, UTC ms */
  from: number;
  to: number;
  value: number;
  tone?: string;
  line: number;
}

export interface Cell {
  value: number;
  tone?: string;
  /** the last entry that covers the day */
  part?: string;
}

export interface Calendar {
  entries: Entry[];
  /** summed values by day (UTC ms) */
  days: Map<number, Cell>;
  /** first and last day drawn, UTC ms; NaN when there is nothing to draw */
  start: number;
  end: number;
  /** 1: weeks start on Monday, 0: on Sunday */
  weekStart: 0 | 1;
  legend: boolean;
  unit: string;
  tone?: string;
  /** the value of a full cell */
  max: number;
  total: number;
}

const DAY_RE = /^\d{4}-\d{1,2}-\d{1,2}$/;
/** `date` or `date..date`, an optional `[color]`, then `: value` */
const LINE_RE = /^([^\s[:]+?)(?:\s*\.\.\s*([^\s[:]+))?\s*(?:\[([^\]]*)\])?\s*:\s*(.*)$/;
const NUMBER_RE = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i;

/** UTC ms of a full `YYYY-MM-DD`, NaN otherwise */
export const dayOf = (s: string): number => (DAY_RE.test(s) ? parseDate(s) : NaN);

/** the colour in a `[teal]` or `[color: teal]` group */
function colorIn(s: string): string | undefined {
  return splitTrailingProps(`x [${s}]`, onlyColor)[1].color;
}

/** the last day `[from, from + 3 years)` holds */
export const capOf = (from: number): number => {
  const d = new Date(from);
  return utcDate(d.getUTCFullYear() + MAX_YEARS, d.getUTCMonth(), d.getUTCDate()) - DAY;
};

/** what one body line says, or the problem with it */
export function readEntry(
  line: string,
): { ok: true; date: string; from: number; to: number; value: number; tone?: string } | { ok: false; error: string } {
  const [core, tail] = splitTrailingProps(line.trim(), onlyColor);
  const m = core.match(LINE_RE);
  if (!m) {
    return { ok: false, error: `calendar: write "YYYY-MM-DD: value", got "${line.trim()}"` };
  }
  const [, a, b, props, raw] = m;
  const from = dayOf(a);
  const to = b === undefined ? from : dayOf(b);
  for (const [s, t] of [
    [a, from],
    [b, to],
  ] as const) {
    if (s !== undefined && Number.isNaN(t)) {
      return { ok: false, error: `calendar: "${s}" is not a date (write YYYY-MM-DD)` };
    }
  }
  if (to < from) {
    return { ok: false, error: `calendar: the range ${a}..${b} ends before it starts` };
  }
  const v = raw.trim();
  if (!NUMBER_RE.test(v)) {
    return { ok: false, error: `calendar: "${v}" is not a number` };
  }
  const value = Number(v);
  if (value < 0) {
    return { ok: false, error: `calendar: ${v} is below 0` };
  }
  const tone = tail.color ?? (props ? colorIn(props) : undefined);
  return { ok: true, date: b === undefined ? a : `${a}..${b}`, from, to, value, tone };
}

/** a header `from` / `to`: a day, a month or a quarter (`to` takes its last day), or `now` */
function bound(v: string | undefined, end: boolean): number {
  const s = v?.trim();
  if (!s) {
    return NaN;
  }
  if (s === 'now') {
    return Math.floor(Date.now() / DAY) * DAY;
  }
  const t = parseDate(s);
  if (!end || Number.isNaN(t) || DAY_RE.test(s)) {
    return t;
  }
  const d = new Date(t);
  const months = /q/i.test(s) ? 3 : 1;
  return utcDate(d.getUTCFullYear(), d.getUTCMonth() + months, 1) - DAY;
}

export function parseCalendar(body: string[], props: Props, warn: (i: number, msg: string) => void): Calendar {
  const entries: Entry[] = [];
  const days = new Map<number, Cell>();
  const seen = new Map<string, number>();
  body.forEach((line0, i) => {
    const line = line0.trim();
    if (!line || /^(%%|#)/.test(line)) {
      return;
    }
    const r = readEntry(line);
    if (!r.ok) {
      return warn(i, r.error);
    }
    let to = r.to;
    if (to > capOf(r.from)) {
      warn(i, `calendar: a range covers at most ${MAX_YEARS} years`);
      to = capOf(r.from);
    }
    const n = (seen.get(r.date) ?? 0) + 1;
    seen.set(r.date, n);
    const id = n > 1 ? `${r.date}#${n}` : r.date;
    entries.push({
      id,
      date: r.date,
      from: r.from,
      to,
      value: r.value,
      tone: r.tone,
      line: i,
    });
    // repeated days add up; the last colour written wins
    for (let t = r.from; t <= to; t += DAY) {
      const c = days.get(t) ?? { value: 0 };
      c.value += r.value;
      c.part = id;
      if (r.tone) {
        c.tone = r.tone;
      }
      days.set(t, c);
    }
  });

  const weekStart = /^sun/i.test(props.week ?? '') ? 0 : 1;
  const weekOf = (t: number) => t - ((new Date(t).getUTCDay() - weekStart + 7) % 7) * DAY;
  let start = bound(props.from, false);
  let end = bound(props.to, true);
  const keys = [...days.keys()];
  let lo = NaN;
  let hi = NaN;
  for (const t of keys) {
    lo = Number.isNaN(lo) || t < lo ? t : lo;
    hi = Number.isNaN(hi) || t > hi ? t : hi;
  }
  if (Number.isNaN(start) && !Number.isNaN(lo)) {
    // one day alone shows its month; else the data, out to whole weeks
    const d = new Date(lo);
    start = lo === hi ? utcDate(d.getUTCFullYear(), d.getUTCMonth(), 1) : weekOf(lo);
  }
  if (Number.isNaN(end) && !Number.isNaN(hi)) {
    const d = new Date(hi);
    end = lo === hi ? utcDate(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) - DAY : weekOf(hi) + 6 * DAY;
  }
  if (Number.isNaN(start) && !Number.isNaN(end)) {
    start = weekOf(end);
  }
  if (Number.isNaN(end) && !Number.isNaN(start)) {
    end = weekOf(start) + 6 * DAY;
  }
  if (end < start) {
    warn(-1, `calendar: to (${isoDay(end)}) comes before from (${isoDay(start)})`);
    [start, end] = [end, start];
  }
  if (end > capOf(start)) {
    warn(-1, `calendar: showing ${MAX_YEARS} years from ${isoDay(start)}; set from and to for a shorter range`);
    end = capOf(start);
  }
  if (keys.length && !keys.some((t) => t >= start && t <= end)) {
    warn(-1, `calendar: no day falls between ${isoDay(start)} and ${isoDay(end)}`);
  }

  let total = 0;
  let top = 0;
  for (const [t, c] of days) {
    if (t >= start && t <= end) {
      total += c.value;
      top = Math.max(top, c.value);
    }
  }
  const pinned = Number(props.max);
  return {
    entries,
    days,
    start,
    end,
    weekStart,
    legend: !/^(hide|false|off|no|none)$/i.test(props.legend ?? ''),
    unit: props.unit?.trim() ?? '',
    tone: props.color,
    max: props.max !== undefined && pinned > 0 ? pinned : top,
    total,
  };
}
