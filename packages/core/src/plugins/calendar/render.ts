/**
 * Calendar geometry and drawing. `month`: one grid of days per month, events
 * as chips across the days they cover. `heatmap`: weeks as columns, weekdays
 * as rows, each day shaded by its value.
 */
import type { Box, PanelCtx, PanelHandle, Point } from '../../plugin.ts';
import { esc, f, inkColor, isoDay, perPass, utcDate } from '../../plugin.ts';
import { ellipsize, formatNumber, HEAT_STEPS, heatLevel, labeler, paper } from '../shared.ts';
import { type Calendar, type Cell, DAY, dayCells, type Entry, monthOf, weekOf } from './parse.ts';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_NAMES = [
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
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** the weekdays a heatmap labels on the left, by `getUTCDay` */
const HEAT_WEEKDAYS = [1, 3, 5];
const WEEK = 7 * DAY;
/** the opacity of an empty heatmap day */
const TRACK = 0.13;
/** event rows a month day shows; more become `+N` */
const MAX_LANES = 4;

/** a day's box, relative to the panel */
export interface DayBox {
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

export type Geometry = MonthGeometry | HeatGeometry;

/** the day at a point, else the nearest one */
export function dayAt(days: DayBox[], x: number, y: number): number | undefined {
  let best: DayBox | undefined;
  let bestD = Infinity;
  for (const d of days) {
    if (x >= d.x && x < d.x + d.w && y >= d.y && y < d.y + d.h) {
      return d.t;
    }
    const dd = (d.x + d.w / 2 - x) ** 2 + (d.y + d.h / 2 - y) ** 2;
    if (dd < bestD) {
      bestD = dd;
      best = d;
    }
  }
  return best?.t;
}

/** the months a month view draws, first days */
function monthsIn(cal: Calendar): number[] {
  const out: number[] = [];
  for (let m = monthOf(cal.start); m <= cal.end; m = monthOf(m, 1)) {
    out.push(m);
  }
  return out;
}

const rowsOf = (m: number, ws: number) => (weekOf(monthOf(m, 1) - DAY, ws) - weekOf(m, ws)) / WEEK + 1;

function monthLayout(cal: Calendar, entries: Entry[], ctx: PanelCtx): MonthGeometry {
  const { measure, theme } = ctx;
  const fs = ctx.fs * 0.85;
  const lfs = fs * 0.8;
  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const months = monthsIn(cal);
  const n = months.length;
  const cols = Math.min(n, cal.columns || (n <= 3 ? n : n === 4 ? 2 : 3));
  const cellW = Math.max(fs * 3, fs * 6.4 + size.x / (7 * cols));
  const titleH = fs * 2;
  const headH = lfs * 1.9;
  const numH = lfs * 1.7;
  const laneH = lfs * 1.6;
  const gap = fs * 1.6;
  const ws = cal.weekStart;

  // events cut into week rows, each on the first lane free from its first day
  const chipsOf: { entry: number; from: number; to: number; lane: number }[] = [];
  const marks = new Map<number, number>();
  const busy = new Map<number, number>();
  let lanes = 1;
  for (const m of months) {
    const mEnd = monthOf(m, 1) - DAY;
    for (let w = weekOf(m, ws); w <= mEnd; w += WEEK) {
      const lo = Math.max(w, m);
      const hi = Math.min(w + 6 * DAY, mEnd);
      const segs = entries
        .map((e, k) => ({ e, k }))
        .filter(({ e }) => e.text && e.from <= hi && e.to >= lo)
        .sort((a, b) => a.e.from - b.e.from || b.e.to - a.e.to);
      const ends: number[] = [];
      for (const { e, k } of segs) {
        const from = Math.max(e.from, lo);
        const to = Math.min(e.to, hi);
        let lane = ends.findIndex((end) => end < from);
        lane = lane < 0 ? ends.length : lane;
        ends[lane] = to;
        chipsOf.push({ entry: k, from, to, lane });
        lanes = Math.max(lanes, Math.min(lane + 1, MAX_LANES));
      }
    }
  }
  for (const [k, e] of entries.entries()) {
    if (!e.text) {
      for (let t = e.from; t <= e.to; t += DAY) {
        marks.set(t, k);
      }
    }
  }

  const rowsPerLine: number[] = [];
  for (let i = 0; i < n; i += cols) {
    rowsPerLine.push(Math.max(...months.slice(i, i + cols).map((m) => rowsOf(m, ws))));
  }
  const totalRows = rowsPerLine.reduce((a, b) => a + b, 0);
  const rowH = Math.max(numH + laneH * 0.6, numH + lanes * laneH + lfs * 0.4 + size.y / Math.max(1, totalRows));
  // more rows than fit: the last lane shows how many are hidden
  const fit = Math.max(1, Math.floor((rowH - numH - lfs * 0.4) / laneH));

  const tiles: Tile[] = [];
  const days: DayBox[] = [];
  const tileW = 7 * cellW;
  let y = 0;
  rowsPerLine.forEach((rows, line) => {
    months.slice(line * cols, line * cols + cols).forEach((m, c) => {
      const x = c * (tileW + gap);
      tiles.push({ t: m, x, y });
      const mEnd = monthOf(m, 1) - DAY;
      const w0 = weekOf(m, ws);
      for (let t = m; t <= mEnd; t += DAY) {
        days.push({
          t,
          x: x + ((new Date(t).getUTCDay() - ws + 7) % 7) * cellW,
          y: y + titleH + headH + Math.floor((t - w0) / WEEK) * rowH,
          w: cellW,
          h: rowH,
        });
      }
    });
    y += titleH + headH + rows * rowH + gap;
  });
  const byDay = new Map(days.map((d) => [d.t, d]));
  const chips: Chip[] = [];
  const more = new Map<number, number>();
  const pad = lfs * 0.2;
  for (const c of chipsOf) {
    const a = byDay.get(c.from)!;
    if (c.lane >= fit) {
      for (let t = c.from; t <= c.to; t += DAY) {
        more.set(t, (more.get(t) ?? 0) + 1);
      }
      continue;
    }
    chips.push({
      entry: c.entry,
      from: c.from,
      to: c.to,
      x: a.x + pad,
      y: a.y + numH + c.lane * laneH,
      w: ((c.to - c.from) / DAY + 1) * cellW - pad * 2,
      h: laneH - pad,
    });
  }
  const W = Math.max(Math.min(n, cols) * (tileW + gap) - gap, measure('No events yet', fs, 400, theme.mono));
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
  for (let y = new Date(start).getUTCFullYear(); ; y++) {
    const from = Math.max(start, utcDate(y, 0, 1));
    if (from > end) {
      break;
    }
    out.push({ from, to: Math.min(end, utcDate(y + 1, 0, 1) - DAY), year: y });
  }
  if (out.length > 1 && out[0].to - out[0].from < 6 * DAY) {
    out[1].from = out.shift()!.from;
  }
  const n = out.length;
  if (n > 1 && out[n - 1].to - out[n - 1].from < 6 * DAY) {
    out[n - 2].to = out.pop()!.to;
  }
  return out;
}

/** what a heatmap's legend row says on its left: the sum and its unit */
const totalText = (total: number, unit: string) =>
  `${formatNumber(total, { format: 'thousands' })} ${unit || 'in total'}`;

function heatLayout(cal: Calendar, entries: Entry[], ctx: PanelCtx): HeatGeometry {
  const { measure, theme } = ctx;
  const fs = ctx.fs * 0.85;
  const lfs = fs * 0.8;
  const textW = (s: string) => measure(s, lfs, 400, theme.mono);
  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const ws = cal.weekStart;
  const cells = dayCells(entries);
  let total = 0;
  let max = cal.max;
  for (const [t, c] of cells) {
    if (t >= cal.start && t <= cal.end) {
      total += c.value;
      max = cal.max || Math.max(max, c.value);
    }
  }
  const parts = split(cal.start, cal.end);
  const multi = parts.length > 1;
  const colsOf = (from: number, to: number) => Math.round((weekOf(to, ws) - weekOf(from, ws)) / WEEK) + 1;
  let maxCols = 0;
  for (const p of parts) {
    maxCols = Math.max(maxCols, colsOf(p.from, p.to));
  }
  const base = fs * 0.95;
  const cell = Math.max(base * 0.5, base + Math.max(size.x / maxCols, size.y / (7 * parts.length)));
  const step = cell * 1.22;
  const gap = step - cell;
  let left = 0;
  for (const wd of HEAT_WEEKDAYS) {
    left = Math.max(left, textW(DAY_NAMES[wd]));
  }
  left += lfs * 0.7;
  const monthH = lfs * 1.7;
  const yearH = multi ? fs * 1.6 : 0;
  const days: DayBox[] = [];
  let y = 0;
  const blocks: Block[] = parts.map((p) => {
    const col0 = weekOf(p.from, ws);
    const top = y + yearH;
    const gridY = top + monthH;
    // a month's name sits over the column of its first day; a name the next one would crowd is dropped
    const months: Block['months'] = [];
    for (let m = monthOf(p.from); m <= p.to; m = monthOf(m, 1)) {
      months.push({
        x: left + Math.floor((Math.max(m, p.from) - col0) / WEEK) * step,
        text: MONTHS[new Date(m).getUTCMonth()],
      });
    }
    const shown = months.filter((mo, k) => {
      const next = months[k + 1];
      return !next || next.x - mo.x >= textW(mo.text) + lfs * 0.5;
    });
    for (let t = p.from; t <= p.to; t += DAY) {
      const col = Math.floor((t - col0) / WEEK);
      const row = (new Date(t).getUTCDay() - ws + 7) % 7;
      days.push({ t, x: left + col * step, y: gridY + row * step, w: cell, h: cell });
    }
    y = gridY + 7 * step - gap + fs * 0.9;
    return { ...p, col0, top, gridY, months: shown };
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

/** where entry `k`'s move and end handles sit, relative to the panel; the anchor day is what a drag shifts from */
function anchors(g: Geometry, k: number): { move?: Point & { t: number }; end?: Point & { t: number } } {
  const e = g.entries[k];
  const day = (t: number) => g.days.find((d) => d.t === t);
  if (g.type === 'month' && e.text) {
    const segs = g.chips.filter((c) => c.entry === k);
    if (!segs.length) {
      return {};
    }
    const a = segs[0];
    const z = segs[segs.length - 1];
    return {
      move: { x: a.x, y: a.y + a.h / 2, t: a.from },
      end: { x: z.x + z.w, y: z.y + z.h / 2, t: z.to },
    };
  }
  const a = day(e.from) ?? g.days.find((d) => d.t >= e.from && d.t <= e.to);
  if (!a) {
    return {};
  }
  const z = e.to > e.from ? day(e.to) : undefined;
  return {
    move: { x: a.x + a.w / 2, y: a.y + a.h / 2, t: a.t },
    end: z && { x: z.x + z.w * 0.85, y: z.y + z.h * 0.85, t: z.t },
  };
}

/** entry `e` with its days moved by a drag of `what` from `anchor` to day `t` */
function moved(e: Entry, what: 'move' | 'end', anchor: number, t: number): { from: number; to: number } {
  if (what === 'end') {
    return { from: e.from, to: Math.max(e.from, e.to + (t - anchor)) };
  }
  return { from: e.from + (t - anchor), to: e.to + (t - anchor) };
}

const handleName = (what: 'move' | 'end', k: number) => `${what}-${k + 1}`;

/** the layout with no drag applied: where the handles sit */
const baseOf: (cal: Calendar, ctx: PanelCtx) => Geometry = perPass(function baseOf(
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
  cal.entries.forEach((e, k) => {
    for (const what of ['move', 'end'] as const) {
      const o = ctx.offsets[handleName(what, k)];
      const a = o && anchors(base, k)[what];
      const t = a && dayAt(base.days, a.x + o.x, a.y + o.y);
      if (a && t !== undefined) {
        shifted ??= [...cal.entries];
        shifted[k] = { ...shifted[k], ...moved(shifted[k], what, a.t, t) };
      }
    }
  });
  return shifted ? layoutOf(cal, shifted, ctx) : base;
});

/** the date as written for days `from`..`to` */
const dateText = (from: number, to: number) => (to > from ? `${isoDay(from)}..${isoDay(to)}` : isoDay(from));

/** the line with its date (or range) swapped for `date` */
export const withDate = (line: string, date: string): string =>
  line.replace(/^(\s*)[^\s[:]+?(?:\s*\.\.\s*[^\s[:]+)?(?=\s*[[:])/, (_, pad: string) => pad + date);

function renderMonth(cal: Calendar, G: MonthGeometry, ctx: PanelCtx): string[] {
  const T = ctx.theme;
  const { lfs, cellW } = G;
  const label = labeler(T, lfs);
  const sub = T.node.sub;
  const out: string[] = [];
  const ws = cal.weekStart;
  const line = T.node.stroke;
  for (const tile of G.tiles) {
    const d = new Date(tile.t);
    out.push(
      label(
        tile.x,
        tile.y + G.titleH * 0.42,
        `${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}`,
        'start',
        T.node.text,
        700,
        G.fs,
      ),
    );
    for (let c = 0; c < 7; c++) {
      out.push(
        label(tile.x + (c + 0.5) * cellW, tile.y + G.titleH + G.headH / 2, DAY_NAMES[(c + ws) % 7], 'middle', sub),
      );
    }
  }
  for (const day of G.days) {
    const wd = new Date(day.t).getUTCDay();
    const k = G.marks.get(day.t);
    const e = k === undefined ? undefined : G.entries[k];
    const tone = e && inkColor(e.tone ?? cal.tone, T, T.accent);
    const fill = tone ?? (wd === 0 || wd === 6 ? sub : paper(T));
    const opacity = tone ? 0.2 : wd === 0 || wd === 6 ? 0.07 : 1;
    const part = e ? ` data-part="${esc(e.id)}"` : '';
    const tip = e ? `<title>${esc(isoDay(day.t))}</title>` : '';
    out.push(
      `<rect x="${f(day.x)}" y="${f(day.y)}" width="${f(day.w)}" height="${f(day.h)}" fill="${fill}"${opacity < 1 ? ` fill-opacity="${opacity}"` : ''} stroke="${line}" stroke-opacity="0.35" stroke-width="0.6"${part}>${tip}</rect>`,
    );
    out.push(
      label(
        day.x + lfs * 0.45,
        day.y + G.numH / 2,
        String(new Date(day.t).getUTCDate()),
        'start',
        tone ?? sub,
        tone ? 700 : 400,
      ),
    );
    const hidden = G.more.get(day.t);
    if (hidden) {
      out.push(label(day.x + day.w - lfs * 0.4, day.y + G.numH / 2, `+${hidden}`, 'end', sub, 700));
    }
  }
  const textW = (s: string) => ctx.measure(s, lfs, 400, T.mono);
  for (const c of G.chips) {
    const e = G.entries[c.entry];
    const tone = inkColor(e.tone ?? cal.tone, T, T.accent);
    const room = c.w - lfs * 0.8;
    const text = textW(e.text) <= room ? e.text : ellipsize(e.text, (cut) => textW(cut) <= room);
    const span = e.to > e.from ? `${isoDay(e.from)} – ${isoDay(e.to)}` : isoDay(e.from);
    out.push(
      `<g data-part="${esc(e.id)}"><title>${esc(`${span}: ${e.text}`)}</title>`,
      `<rect x="${f(c.x)}" y="${f(c.y)}" width="${f(c.w)}" height="${f(c.h)}" rx="${f(lfs * 0.25)}" fill="${tone}" fill-opacity="0.2"/>`,
      // a bar marks where the event starts; a row it carries on into has none
      c.from === e.from
        ? `<rect x="${f(c.x)}" y="${f(c.y)}" width="${f(lfs * 0.22)}" height="${f(c.h)}" rx="${f(lfs * 0.1)}" fill="${tone}"/>`
        : '',
      text ? label(c.x + lfs * 0.5, c.y + c.h / 2, text, 'start', T.node.text) : '',
      '</g>',
    );
  }
  return out;
}

function renderHeat(cal: Calendar, G: HeatGeometry, ctx: PanelCtx): string[] {
  const T = ctx.theme;
  const { lfs, cell, step, left } = G;
  const label = labeler(T, lfs);
  const sub = T.node.sub;
  const out: string[] = [];
  const accent = inkColor(cal.tone, T, T.accent);
  const rx = f(cell * 0.22);
  const square = (x: number, y: number, fill: string, level: number, extra = '') =>
    `<rect x="${f(x)}" y="${f(y)}" width="${f(cell)}" height="${f(cell)}" rx="${rx}" fill="${fill}"${level && level < HEAT_STEPS.length ? ` fill-opacity="${HEAT_STEPS[level - 1]}"` : ''}${extra}`;
  const unit = cal.unit ? ` ${esc(cal.unit)}` : '';
  for (const b of G.blocks) {
    if (b.year !== undefined) {
      out.push(label(0, b.top - G.fs * 0.85, String(b.year), 'start', T.node.text, 700, G.fs));
    }
    for (const m of b.months) {
      out.push(label(m.x, b.top + lfs * 0.7, m.text, 'start', sub));
    }
    for (const wd of HEAT_WEEKDAYS) {
      const row = (wd - cal.weekStart + 7) % 7;
      out.push(label(0, b.gridY + row * step + cell / 2, DAY_NAMES[wd], 'start', sub));
    }
  }
  for (const day of G.days) {
    const c = G.cells.get(day.t);
    const level = c ? heatLevel(c.value, G.max) : 0;
    const fill = level ? inkColor(c!.tone ?? cal.tone, T, accent) : sub;
    const tip = `${isoDay(day.t)}: ${c ? esc(formatNumber(c.value)) : 0}${unit}`;
    // an empty day is a faint track
    const extra = (level ? '' : ` fill-opacity="${TRACK}"`) + (c?.part ? ` data-part="${esc(c.part)}"` : '');
    out.push(`${square(day.x, day.y, fill, level, extra)}><title>${tip}</title></rect>`);
  }
  if (G.legendY !== undefined) {
    const y = G.legendY;
    out.push(label(left, y, totalText(G.total, cal.unit), 'start', sub));
    let x = G.W - ctx.measure('More', lfs, 400, T.mono);
    out.push(label(x, y, 'More', 'start', sub));
    x -= lfs * 0.6 + step;
    for (let k = HEAT_STEPS.length; k >= 1; k--) {
      out.push(`${square(x + (step - cell), y - cell / 2, accent, k)}/>`);
      x -= step;
    }
    out.push(label(x + step - lfs * 0.6, y, 'Less', 'end', sub));
  }
  return out;
}

export function renderCalendar(cal: Calendar, box: Box, ctx: PanelCtx): string {
  const G = geometry(cal, ctx);
  const out: string[] = [`<g transform="translate(${f(box.x)},${f(box.y)})">`];
  if (!G.days.length) {
    const text = cal.type === 'heatmap' ? 'No days yet' : 'No events yet';
    out.push(labeler(ctx.theme, G.lfs)(G.W / 2, G.H / 2, text, 'middle', ctx.theme.node.sub));
  } else {
    out.push(...(G.type === 'month' ? renderMonth(cal, G, ctx) : renderHeat(cal, G, ctx)));
  }
  out.push('</g>');
  return out.join('');
}

/**
 * A move handle per entry (at the start of its chip, or on its day) and an end
 * handle for a range or event chip: dropping on a day rewrites the entry's date.
 */
export function calendarHandles(cal: Calendar, box: Box, ctx: PanelCtx): PanelHandle[] {
  const g = geometry(cal, ctx);
  const out: PanelHandle[] = [];
  // the handles sit where the entries are drawn without a drag, so they keep their anchor
  const base = baseOf(cal, ctx);
  cal.entries.forEach((e, k) => {
    const at = anchors(base, k);
    for (const what of ['move', 'end'] as const) {
      const a = at[what];
      if (!a) {
        continue;
      }
      out.push({
        part: handleName(what, k),
        x: box.x + a.x,
        y: box.y + a.y,
        title: what === 'move' ? `move ${e.date}` : `change the end of ${e.date}`,
        editPosition(body, o) {
          const t = dayAt(base.days, a.x + o.x, a.y + o.y);
          const line = body[e.line];
          if (t === undefined || line === undefined) {
            return null;
          }
          const m = moved(e, what, a.t, t);
          const next = withDate(line, dateText(m.from, m.to));
          if (next === line) {
            return null;
          }
          const out = [...body];
          out[e.line] = next;
          return out;
        },
      });
    }
  });
  out.push({ part: 'size', x: box.x + g.W, y: box.y + g.H, title: 'resize' });
  return out;
}
