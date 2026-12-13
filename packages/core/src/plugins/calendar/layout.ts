/** Calendar geometry: where each day, chip and heatmap cell sits. */
import type { Box, PanelCtx, Point } from '../../plugin.ts';
import { perPass, utcDate } from '../../plugin.ts';
import { formatNumber, HEAT_STEPS } from '../shared.ts';
import { type Calendar, type Cell, DAY, dayCells, type Entry, monthOf, weekOf } from './parse.ts';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTH_NAMES: string[] = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
export const DAY_NAMES: string[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** the weekdays a heatmap labels on the left, by `getUTCDay` */
export const HEAT_WEEKDAYS: number[] = [1, 3, 5];
const WEEK = 7 * DAY;
/** the opacity of an empty heatmap day */
export const TRACK = 0.13;
/** event rows a month day shows; more become `+N` */
const MAX_LANES = 4;

/** a day's box, relative to the panel */
interface DayBox {
  t: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** an event drawn in one week row */
interface Chip {
  entry: number;
  from: number;
  to: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Tile {
  /** first day of the month */
  t: number;
  x: number;
  y: number;
}

/** one row of heatmap weeks: a calendar year, or the whole range when it is a year or less */
interface Block {
  from: number;
  to: number;
  /** the first day of the first column */
  col0: number;
  /** labelled with its year when the range breaks into several */
  year?: number;
  /** top of the month labels, then of the grid */
  top: number;
  gridY: number;
  months: { x: number; text: string }[];
}

interface Base {
  fs: number;
  lfs: number;
  /** the entries as drawn: moved by a drag in progress */
  entries: Entry[];
  days: DayBox[];
  W: number;
  H: number;
}

export interface MonthGeometry extends Base {
  type: 'month';
  tiles: Tile[];
  cellW: number;
  titleH: number;
  headH: number;
  rowH: number;
  /** height of the day number strip atop each day */
  numH: number;
  chips: Chip[];
  /** events a day has no room for, by day */
  more: Map<number, number>;
  /** marked days (an entry without text): the entry index, by day */
  marks: Map<number, number>;
}

export interface HeatGeometry extends Base {
  type: 'heatmap';
  cell: number;
  step: number;
  left: number;
  blocks: Block[];
  cells: Map<number, Cell>;
  total: number;
  max: number;
  /** the legend row's centre line, when drawn */
  legendY?: number;
}

type Geometry = MonthGeometry | HeatGeometry;

/** the day at a point, else the nearest one */
export function dayAt(days: DayBox[], x: number, y: number): number | undefined {
  let best: DayBox | undefined;
  let bestDistance = Infinity;
  for (const day of days) {
    if (x >= day.x && x < day.x + day.w && y >= day.y && y < day.y + day.h) {
      return day.t;
    }
    const distance = (day.x + day.w / 2 - x) ** 2 + (day.y + day.h / 2 - y) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = day;
    }
  }
  return best?.t;
}

/** the months a month view draws, first days */
function monthsIn(cal: Calendar): number[] {
  const out: number[] = [];
  for (let month = monthOf(cal.start); month <= cal.end; month = monthOf(month, 1)) {
    out.push(month);
  }
  return out;
}

const rowsOf = (month: number, weekStart: number) =>
  (weekOf(monthOf(month, 1) - DAY, weekStart) - weekOf(month, weekStart)) / WEEK + 1;

function monthLayout(cal: Calendar, entries: Entry[], ctx: PanelCtx): MonthGeometry {
  const { measure, theme } = ctx;
  const fs = ctx.fs * 0.85;
  const lfs = fs * 0.8;
  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const months = monthsIn(cal);
  const count = months.length;
  const cols = Math.min(count, cal.columns || (count <= 3 ? count : count === 4 ? 2 : 3));
  const cellW = Math.max(fs * 3, fs * 6.4 + size.x / (7 * cols));
  const titleH = fs * 2;
  const headH = lfs * 1.9;
  const numH = lfs * 1.7;
  const laneH = lfs * 1.6;
  const gap = fs * 1.6;
  const weekStart = cal.weekStart;

  // events cut into week rows, each on the first lane free from its first day
  const chipsOf: { entry: number; from: number; to: number; lane: number }[] = [];
  const marks = new Map<number, number>();
  let lanes = 1;
  for (const month of months) {
    const monthEnd = monthOf(month, 1) - DAY;
    for (let week = weekOf(month, weekStart); week <= monthEnd; week += WEEK) {
      const lo = Math.max(week, month);
      const hi = Math.min(week + 6 * DAY, monthEnd);
      const segments = entries
        .map((entry, index) => ({ entry, index }))
        .filter(({ entry }) => entry.text && entry.from <= hi && entry.to >= lo)
        .sort((left, right) => left.entry.from - right.entry.from || right.entry.to - left.entry.to);
      const ends: number[] = [];
      for (const { entry, index } of segments) {
        const from = Math.max(entry.from, lo);
        const to = Math.min(entry.to, hi);
        let lane = ends.findIndex((end) => end < from);
        lane = lane < 0 ? ends.length : lane;
        ends[lane] = to;
        chipsOf.push({ entry: index, from, to, lane });
        lanes = Math.max(lanes, Math.min(lane + 1, MAX_LANES));
      }
    }
  }
  for (const [index, entry] of entries.entries()) {
    if (!entry.text) {
      for (let day = entry.from; day <= entry.to; day += DAY) {
        marks.set(day, index);
      }
    }
  }

  const rowsPerLine: number[] = [];
  for (let first = 0; first < count; first += cols) {
    rowsPerLine.push(Math.max(...months.slice(first, first + cols).map((month) => rowsOf(month, weekStart))));
  }
  const totalRows = rowsPerLine.reduce((sum, rows) => sum + rows, 0);
  const rowH = Math.max(numH + laneH * 0.6, numH + lanes * laneH + lfs * 0.4 + size.y / Math.max(1, totalRows));
  // more rows than fit: the last lane shows how many are hidden
  const fit = Math.max(1, Math.floor((rowH - numH - lfs * 0.4) / laneH));

  const tiles: Tile[] = [];
  const days: DayBox[] = [];
  const tileW = 7 * cellW;
  let y = 0;
  rowsPerLine.forEach((rows, line) => {
    months.slice(line * cols, line * cols + cols).forEach((month, column) => {
      const x = column * (tileW + gap);
      tiles.push({ t: month, x, y });
      const monthEnd = monthOf(month, 1) - DAY;
      const firstWeek = weekOf(month, weekStart);
      for (let day = month; day <= monthEnd; day += DAY) {
        days.push({
          t: day,
          x: x + ((new Date(day).getUTCDay() - weekStart + 7) % 7) * cellW,
          y: y + titleH + headH + Math.floor((day - firstWeek) / WEEK) * rowH,
          w: cellW,
          h: rowH,
        });
      }
    });
    y += titleH + headH + rows * rowH + gap;
  });
  const byDay = new Map(days.map((day) => [day.t, day]));
  const chips: Chip[] = [];
  const more = new Map<number, number>();
  const pad = lfs * 0.2;
  for (const chip of chipsOf) {
    const first = byDay.get(chip.from)!;
    if (chip.lane >= fit) {
      for (let day = chip.from; day <= chip.to; day += DAY) {
        more.set(day, (more.get(day) ?? 0) + 1);
      }
      continue;
    }
    chips.push({
      entry: chip.entry,
      from: chip.from,
      to: chip.to,
      x: first.x + pad,
      y: first.y + numH + chip.lane * laneH,
      w: ((chip.to - chip.from) / DAY + 1) * cellW - pad * 2,
      h: laneH - pad,
    });
  }
  const W = Math.max(Math.min(count, cols) * (tileW + gap) - gap, measure('No events yet', fs, 400, theme.mono));
  return {
    type: 'month',
    fs,
    lfs,
    entries,
    days,
    W,
    H: y - gap,
    tiles,
    cellW,
    titleH,
    headH,
    rowH,
    numH,
    chips,
    more,
    marks,
  };
}

/** the range cut at year starts when it is longer than a year; a stub of under a week joins its neighbour */
function split(start: number, end: number): { from: number; to: number; year?: number }[] {
  if (end - start < 371 * DAY) {
    return [{ from: start, to: end }];
  }
  const out: { from: number; to: number; year?: number }[] = [];
  for (let year = new Date(start).getUTCFullYear(); ; year++) {
    const from = Math.max(start, utcDate(year, 0, 1));
    if (from > end) {
      break;
    }
    out.push({ from, to: Math.min(end, utcDate(year + 1, 0, 1) - DAY), year });
  }
  if (out.length > 1 && out[0].to - out[0].from < 6 * DAY) {
    out[1].from = out.shift()!.from;
  }
  const count = out.length;
  if (count > 1 && out[count - 1].to - out[count - 1].from < 6 * DAY) {
    out[count - 2].to = out.pop()!.to;
  }
  return out;
}

/** what a heatmap's legend row says on its left: the sum and its unit */
export const totalText = (total: number, unit: string) =>
  `${formatNumber(total, { format: 'thousands' })} ${unit || 'in total'}`;

function heatLayout(cal: Calendar, entries: Entry[], ctx: PanelCtx): HeatGeometry {
  const { measure, theme } = ctx;
  const fs = ctx.fs * 0.85;
  const lfs = fs * 0.8;
  const textW = (text: string) => measure(text, lfs, 400, theme.mono);
  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const weekStart = cal.weekStart;
  const cells = dayCells(entries);
  let total = 0;
  let max = cal.max;
  for (const [day, dayCell] of cells) {
    if (day >= cal.start && day <= cal.end) {
      total += dayCell.value;
      max = cal.max || Math.max(max, dayCell.value);
    }
  }
  const parts = split(cal.start, cal.end);
  const multi = parts.length > 1;
  const colsOf = (from: number, to: number) => Math.round((weekOf(to, weekStart) - weekOf(from, weekStart)) / WEEK) + 1;
  let maxCols = 0;
  for (const part of parts) {
    maxCols = Math.max(maxCols, colsOf(part.from, part.to));
  }
  const base = fs * 0.95;
  const cell = Math.max(base * 0.5, base + Math.max(size.x / maxCols, size.y / (7 * parts.length)));
  const step = cell * 1.22;
  const gap = step - cell;
  let left = 0;
  for (const weekday of HEAT_WEEKDAYS) {
    left = Math.max(left, textW(DAY_NAMES[weekday]));
  }
  left += lfs * 0.7;
  const monthH = lfs * 1.7;
  const yearH = multi ? fs * 1.6 : 0;
  const days: DayBox[] = [];
  let y = 0;
  const blocks: Block[] = parts.map((part) => {
    const col0 = weekOf(part.from, weekStart);
    const top = y + yearH;
    const gridY = top + monthH;
    // a month's name sits over the column of its first day; a name the next one would crowd is dropped
    const months: Block['months'] = [];
    for (let month = monthOf(part.from); month <= part.to; month = monthOf(month, 1)) {
      months.push({
        x: left + Math.floor((Math.max(month, part.from) - col0) / WEEK) * step,
        text: MONTHS[new Date(month).getUTCMonth()],
      });
    }
    const shown = months.filter((month, index) => {
      const next = months[index + 1];
      return !next || next.x - month.x >= textW(month.text) + lfs * 0.5;
    });
    for (let day = part.from; day <= part.to; day += DAY) {
      const col = Math.floor((day - col0) / WEEK);
      const row = (new Date(day).getUTCDay() - weekStart + 7) % 7;
      days.push({ t: day, x: left + col * step, y: gridY + row * step, w: cell, h: cell });
    }
    y = gridY + 7 * step - gap + fs * 0.9;
    return { ...part, col0, top, gridY, months: shown };
  });
  let H = y - fs * 0.9;
  let W = left + maxCols * step - gap;
  let legendY: number | undefined;
  if (cal.legend) {
    legendY = H + fs * 0.6 + lfs * 0.7;
    H = legendY + lfs * 0.7;
    const legendW = textW('Less') + textW('More') + HEAT_STEPS.length * step + lfs * 1.2;
    W = Math.max(W, left + legendW + textW(totalText(total, cal.unit)) + lfs * 2);
  }
  return { type: 'heatmap', fs, lfs, entries, days, W, H, cell, step, left, blocks, cells, total, max, legendY };
}

const layoutOf = (cal: Calendar, entries: Entry[], ctx: PanelCtx): Geometry =>
  cal.type === 'heatmap' ? heatLayout(cal, entries, ctx) : monthLayout(cal, entries, ctx);

/** where entry `index`'s move and end handles sit, relative to the panel; the anchor day is what a drag shifts from */
export function anchors(geo: Geometry, index: number): { move?: Point & { t: number }; end?: Point & { t: number } } {
  const entry = geo.entries[index];
  const dayBox = (day: number) => geo.days.find((box) => box.t === day);
  if (geo.type === 'month' && entry.text) {
    const segments = geo.chips.filter((chip) => chip.entry === index);
    if (!segments.length) {
      return {};
    }
    const first = segments[0];
    const last = segments[segments.length - 1];
    return {
      move: { x: first.x, y: first.y + first.h / 2, t: first.from },
      end: { x: last.x + last.w, y: last.y + last.h / 2, t: last.to },
    };
  }
  const first = dayBox(entry.from) ?? geo.days.find((box) => box.t >= entry.from && box.t <= entry.to);
  if (!first) {
    return {};
  }
  const last = entry.to > entry.from ? dayBox(entry.to) : undefined;
  return {
    move: { x: first.x + first.w / 2, y: first.y + first.h / 2, t: first.t },
    end: last && { x: last.x + last.w * 0.85, y: last.y + last.h * 0.85, t: last.t },
  };
}

/**
 * where each entry is drawn, `shift`ed onto the page: its chips, else its
 * days. One pass over the chips and a binary search into the days, so a
 * heatmap of a year of entries stays cheap.
 */
export function entryAreas(geo: Geometry, shift: Point): Box[][] {
  const place = ({ x, y, w, h }: Box): Box => ({ x: x + shift.x, y: y + shift.y, w, h });
  const chips = geo.entries.map((): Box[] => []);
  for (const chip of geo.type === 'month' ? geo.chips : []) {
    chips[chip.entry]?.push(place(chip));
  }
  const days = [...geo.days].sort((left, right) => left.t - right.t);
  return geo.entries.map((entry, index) => {
    if (geo.type === 'month' && entry.text) {
      return chips[index];
    }
    let low = 0;
    let high = days.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (days[middle].t < entry.from) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    const out: Box[] = [];
    for (let at = low; at < days.length && days[at].t <= entry.to; at++) {
      out.push(place(days[at]));
    }
    return out;
  });
}

/** `entry` with its days moved by a drag of `what` from `anchor` to `day` */
export function moved(entry: Entry, what: 'move' | 'end', anchor: number, day: number): { from: number; to: number } {
  if (what === 'end') {
    return { from: entry.from, to: Math.max(entry.from, entry.to + (day - anchor)) };
  }
  return { from: entry.from + (day - anchor), to: entry.to + (day - anchor) };
}

export const handleName = (what: 'move' | 'end', index: number) => `${what}-${index + 1}`;

/** the layout with no drag applied: where the handles sit */
export const baseOf: (cal: Calendar, ctx: PanelCtx) => Geometry = perPass(function baseOf(
  cal: Calendar,
  ctx: PanelCtx,
): Geometry {
  if (!Number.isNaN(cal.start)) {
    return layoutOf(cal, cal.entries, ctx);
  }
  const fs = ctx.fs * 0.85;
  const W = ctx.measure('No events yet', fs * 0.8, 400, ctx.theme.mono) + fs * 2;
  const empty = { fs, lfs: fs * 0.8, entries: [], days: [], W, H: fs * 2.4 };
  return cal.type === 'heatmap'
    ? { ...empty, type: 'heatmap', cell: 0, step: 0, left: 0, blocks: [], cells: new Map(), total: 0, max: 0 }
    : {
        ...empty,
        type: 'month',
        tiles: [],
        cellW: 0,
        titleH: 0,
        headH: 0,
        rowH: 0,
        numH: 0,
        chips: [],
        more: new Map(),
        marks: new Map(),
      };
});

/** the layout with the drags in `ctx.offsets` applied */
export const geometry: (cal: Calendar, ctx: PanelCtx) => Geometry = perPass(function geometry(
  cal: Calendar,
  ctx: PanelCtx,
): Geometry {
  const base = baseOf(cal, ctx);
  let shifted: Entry[] | undefined;
  cal.entries.forEach((_, index) => {
    for (const what of ['move', 'end'] as const) {
      const offset = ctx.offsets[handleName(what, index)];
      const anchor = offset && anchors(base, index)[what];
      const day = anchor && dayAt(base.days, anchor.x + offset.x, anchor.y + offset.y);
      if (anchor && day !== undefined) {
        shifted ??= [...cal.entries];
        shifted[index] = { ...shifted[index], ...moved(shifted[index], what, anchor.t, day) };
      }
    }
  });
  return shifted ? layoutOf(cal, shifted, ctx) : base;
});
