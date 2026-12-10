/**
 * Calendar body: one day (or a range of days) per line, with an event's text
 * (`type: month`) or a value (`type: heatmap`).
 */
import type { Props } from '../../plugin.ts';
import { isoDay, onlyColor, parseDate, splitTrailingProps, utcDate } from '../../plugin.ts';
import { isComment } from '../shared.ts';

export const DAY = 86_400_000;
/** the longest range a heatmap draws */
export const MAX_YEARS = 3;
/** the most months a month view draws */
export const MAX_MONTHS = 12;

export type CalendarType = 'month' | 'heatmap';

export interface Entry {
  /** part id: the date as written, `#2`, `#3` … on repeats */
  id: string;
  /** the date or `a..b` range as written */
  date: string;
  /** first and last day, UTC ms */
  from: number;
  to: number;
  /** what follows the colon */
  text: string;
  /** the text as a number; 0 when it is not one */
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
  type: CalendarType;
  entries: Entry[];
  /** first and last day drawn, UTC ms; NaN when there is nothing to draw */
  start: number;
  end: number;
  /** 1: weeks start on Monday, 0: on Sunday */
  weekStart: 0 | 1;
  /** months per row in the month view; 0 picks one */
  columns: number;
  legend: boolean;
  unit: string;
  tone?: string;
  /** the value of a full heatmap cell; 0 takes the largest one */
  max: number;
}

const DAY_RE = /^\d{4}-\d{1,2}-\d{1,2}$/;
/** `date` or `date..date`, an optional `[color]`, then `: text` */
const LINE_RE = /^([^\s[:]+?)(?:\s*\.\.\s*([^\s[:]+))?\s*(?:\[([^\]]*)\])?(?:\s*:\s*(.*))?$/;
const NUMBER_RE = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i;

/** UTC ms of a full `YYYY-MM-DD`, NaN otherwise */
export const dayOf = (s: string): number => (DAY_RE.test(s) ? parseDate(s) : NaN);

/** the first day of the week `t` falls in */
export const weekOf = (t: number, ws: number): number => t - ((new Date(t).getUTCDay() - ws + 7) % 7) * DAY;

/** the first day of `t`'s month, `add` months on */
export const monthOf = (t: number, add = 0): number => {
  const d = new Date(t);
  return utcDate(d.getUTCFullYear(), d.getUTCMonth() + add, 1);
};

/** the colour in a `[teal]` or `[color: teal]` group */
function colorIn(s: string): string | undefined {
  return splitTrailingProps(`x [${s}]`, onlyColor)[1].color;
}

/** the last day `[from, from + 3 years)` holds */
export const capOf = (from: number): number => {
  const d = new Date(from);
  return utcDate(d.getUTCFullYear() + MAX_YEARS, d.getUTCMonth(), d.getUTCDate()) - DAY;
};

export interface Read {
  date: string;
  from: number;
  to: number;
  text: string;
  tone?: string;
}

/** what one body line says, or the problem with it; a heatmap's text must be a number of 0 or more */
export function readEntry(line: string, type: CalendarType): (Read & { ok: true }) | { ok: false; error: string } {
  const [core, tail] = splitTrailingProps(line.trim(), onlyColor);
  const m = core.match(LINE_RE);
  // a day with no text is a bare date: a word with no colon is a mistake, not a date
  if (!m || (m[4] === undefined && !/^\d/.test(m[1]))) {
    const what = type === 'heatmap' ? 'value' : 'text';
    return { ok: false, error: `calendar: write "YYYY-MM-DD: ${what}", got "${line.trim()}"` };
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
  const text = (raw ?? '').trim();
  if (type === 'heatmap') {
    if (!NUMBER_RE.test(text)) {
      return { ok: false, error: `calendar: "${text}" is not a number` };
    }
    if (Number(text) < 0) {
      return { ok: false, error: `calendar: ${text} is below 0` };
    }
  }
  const tone = tail.color ?? (props ? colorIn(props) : undefined);
  return { ok: true, date: b === undefined ? a : `${a}..${b}`, from, to, text, tone };
}

/** summed values by day (UTC ms); the last colour written wins */
export function dayCells(entries: Entry[]): Map<number, Cell> {
  const days = new Map<number, Cell>();
  for (const e of entries) {
    for (let t = e.from; t <= e.to; t += DAY) {
      const c = days.get(t) ?? { value: 0 };
      c.value += e.value;
      c.part = e.id;
      if (e.tone) {
        c.tone = e.tone;
      }
      days.set(t, c);
    }
  }
  return days;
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
  return monthOf(t, /q/i.test(s) ? 3 : 1) - DAY;
}

/** the days a heatmap draws: `from`..`to`, else the data out to whole weeks (one day alone shows its month) */
function heatRange(lo: number, hi: number, start: number, end: number, ws: number): [number, number] {
  if (Number.isNaN(start) && !Number.isNaN(lo)) {
    start = lo === hi ? monthOf(lo) : weekOf(lo, ws);
  }
  if (Number.isNaN(end) && !Number.isNaN(hi)) {
    end = lo === hi ? monthOf(hi, 1) - DAY : weekOf(hi, ws) + 6 * DAY;
  }
  if (Number.isNaN(start) && !Number.isNaN(end)) {
    start = weekOf(end, ws);
  }
  if (Number.isNaN(end) && !Number.isNaN(start)) {
    end = weekOf(start, ws) + 6 * DAY;
  }
  return [start, end];
}

export function parseCalendar(body: string[], props: Props, warn: (i: number, msg: string) => void): Calendar {
  const type: CalendarType = /^(heat|contrib)/i.test(props.type ?? '') ? 'heatmap' : 'month';
  if (props.type !== undefined && !/^(month|heatmap|contributions)$/i.test(props.type.trim())) {
    warn(-1, `calendar: unknown type "${props.type}" (month, heatmap)`);
  }
  const entries: Entry[] = [];
  const seen = new Map<string, number>();
  let lo = NaN;
  let hi = NaN;
  body.forEach((line0, i) => {
    const line = line0.trim();
    if (!line || isComment(line)) {
      return;
    }
    const r = readEntry(line, type);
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
      text: r.text,
      value: Number(r.text) || 0,
      tone: r.tone,
      line: i,
    });
    lo = Number.isNaN(lo) || r.from < lo ? r.from : lo;
    hi = Number.isNaN(hi) || to > hi ? to : hi;
  });

  const weekStart = /^sun/i.test(props.week ?? '') ? 0 : 1;
  let start = bound(props.from, false);
  let end = bound(props.to, true);
  if (type === 'heatmap') {
    [start, end] = heatRange(lo, hi, start, end, weekStart);
  } else {
    // whole months, from the first event's to the last one's
    start = monthOf(Number.isNaN(start) ? lo : start);
    end = monthOf(Number.isNaN(end) ? (Number.isNaN(hi) ? start : hi) : end, 1) - DAY;
  }
  if (end < start) {
    warn(-1, `calendar: to (${isoDay(end)}) comes before from (${isoDay(start)})`);
    [start, end] = type === 'heatmap' ? [end, start] : [monthOf(end), monthOf(start, 1) - DAY];
  }
  if (type === 'heatmap' && end > capOf(start)) {
    warn(-1, `calendar: showing ${MAX_YEARS} years from ${isoDay(start)}; set from and to for a shorter range`);
    end = capOf(start);
  }
  if (type === 'month' && end >= monthOf(start, MAX_MONTHS)) {
    warn(-1, `calendar: showing ${MAX_MONTHS} months from ${isoDay(start)}; set from and to for a shorter range`);
    end = monthOf(start, MAX_MONTHS) - DAY;
  }
  if (entries.length && !entries.some((e) => e.to >= start && e.from <= end)) {
    warn(-1, `calendar: no day falls between ${isoDay(start)} and ${isoDay(end)}`);
  }
  const pinned = Number(props.max);
  return {
    type,
    entries,
    start,
    end,
    weekStart,
    columns: Math.max(0, Math.min(12, Math.round(Number(props.columns)) || 0)),
    legend: !/^(hide|false|off|no|none)$/i.test(props.legend ?? ''),
    unit: props.unit?.trim() ?? '',
    tone: props.color,
    max: props.max !== undefined && pinned > 0 ? pinned : 0,
  };
}
