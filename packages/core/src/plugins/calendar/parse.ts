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
export const dayOf = (text: string): number => (DAY_RE.test(text) ? parseDate(text) : NaN);

/** the first day of the week `day` falls in */
export const weekOf = (day: number, weekStart: number): number =>
  day - ((new Date(day).getUTCDay() - weekStart + 7) % 7) * DAY;

/** the first day of `day`'s month, `add` months on */
export const monthOf = (day: number, add = 0): number => {
  const date = new Date(day);
  return utcDate(date.getUTCFullYear(), date.getUTCMonth() + add, 1);
};

/** the color in a `[teal]` or `[color: teal]` group */
function colorIn(group: string): string | undefined {
  return splitTrailingProps(`x [${group}]`, onlyColor)[1].color;
}

/** the last day `[from, from + 3 years)` holds */
export const capOf = (from: number): number => {
  const date = new Date(from);
  return utcDate(date.getUTCFullYear() + MAX_YEARS, date.getUTCMonth(), date.getUTCDate()) - DAY;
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
  const match = core.match(LINE_RE);
  // a day with no text is a bare date: a word with no colon is a mistake, not a date
  if (!match || (match[4] === undefined && !/^\d/.test(match[1]))) {
    const what = type === 'heatmap' ? 'value' : 'text';
    return { ok: false, error: `calendar: write "YYYY-MM-DD: ${what}", got "${line.trim()}"` };
  }
  const [, first, last, props, raw] = match;
  const from = dayOf(first);
  const to = last === undefined ? from : dayOf(last);
  for (const [written, day] of [
    [first, from],
    [last, to],
  ] as const) {
    if (written !== undefined && Number.isNaN(day)) {
      return { ok: false, error: `calendar: "${written}" is not a date (write YYYY-MM-DD)` };
    }
  }
  if (to < from) {
    return { ok: false, error: `calendar: the range ${first}..${last} ends before it starts` };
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
  return { ok: true, date: last === undefined ? first : `${first}..${last}`, from, to, text, tone };
}

/** summed values by day (UTC ms); the last color written wins */
export function dayCells(entries: Entry[]): Map<number, Cell> {
  const days = new Map<number, Cell>();
  for (const entry of entries) {
    for (let day = entry.from; day <= entry.to; day += DAY) {
      const cell = days.get(day) ?? { value: 0 };
      cell.value += entry.value;
      cell.part = entry.id;
      if (entry.tone) {
        cell.tone = entry.tone;
      }
      days.set(day, cell);
    }
  }
  return days;
}

/** a header `from` / `to`: a day, a month or a quarter (`to` takes its last day), or `now` */
function bound(value: string | undefined, end: boolean): number {
  const text = value?.trim();
  if (!text) {
    return NaN;
  }
  if (text === 'now') {
    return Math.floor(Date.now() / DAY) * DAY;
  }
  const day = parseDate(text);
  if (!end || Number.isNaN(day) || DAY_RE.test(text)) {
    return day;
  }
  return monthOf(day, /q/i.test(text) ? 3 : 1) - DAY;
}

/** the days a heatmap draws: `from`..`to`, else the data out to whole weeks (one day alone shows its month) */
function heatRange(lo: number, hi: number, start: number, end: number, weekStart: number): [number, number] {
  if (Number.isNaN(start) && !Number.isNaN(lo)) {
    start = lo === hi ? monthOf(lo) : weekOf(lo, weekStart);
  }
  if (Number.isNaN(end) && !Number.isNaN(hi)) {
    end = lo === hi ? monthOf(hi, 1) - DAY : weekOf(hi, weekStart) + 6 * DAY;
  }
  if (Number.isNaN(start) && !Number.isNaN(end)) {
    start = weekOf(end, weekStart);
  }
  if (Number.isNaN(end) && !Number.isNaN(start)) {
    end = weekOf(start, weekStart) + 6 * DAY;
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
  body.forEach((rawLine, i) => {
    const line = rawLine.trim();
    if (!line || isComment(line)) {
      return;
    }
    const read = readEntry(line, type);
    if (!read.ok) {
      return warn(i, read.error);
    }
    let to = read.to;
    if (to > capOf(read.from)) {
      warn(i, `calendar: a range covers at most ${MAX_YEARS} years`);
      to = capOf(read.from);
    }
    const count = (seen.get(read.date) ?? 0) + 1;
    seen.set(read.date, count);
    const id = count > 1 ? `${read.date}#${count}` : read.date;
    entries.push({
      id,
      date: read.date,
      from: read.from,
      to,
      text: read.text,
      value: Number(read.text) || 0,
      tone: read.tone,
      line: i,
    });
    lo = Number.isNaN(lo) || read.from < lo ? read.from : lo;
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
  if (entries.length && !entries.some((entry) => entry.to >= start && entry.from <= end)) {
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
