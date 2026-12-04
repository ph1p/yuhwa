/** Calendar geometry and drawing: weeks as columns, weekdays as rows. */
import type { Box, PanelCtx, PanelHandle } from '../../plugin.ts';
import { esc, f, inkColor, isoDay, perPass, utcDate } from '../../plugin.ts';
import { formatNumber, HEAT_STEPS, heatLevel, labeler } from '../shared.ts';
import { type Calendar, DAY } from './parse.ts';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** the weekdays labelled on the left, by `getUTCDay` */
const WEEKDAYS: [number, string][] = [
  [1, 'Mon'],
  [3, 'Wed'],
  [5, 'Fri'],
];
const WEEK = 7 * DAY;
/** the opacity of an empty day */
const TRACK = 0.13;

/** one row of weeks: a calendar year, or the whole range when it is a year or less */
interface Block {
  from: number;
  to: number;
  /** the first day of the first column */
  col0: number;
  cols: number;
  /** labelled with its year when the range breaks into several */
  year?: number;
  /** top of the month labels, then of the grid */
  top: number;
  gridY: number;
  months: { x: number; text: string }[];
}

export interface Geometry {
  fs: number;
  lfs: number;
  cell: number;
  step: number;
  left: number;
  blocks: Block[];
  /** the legend row's centre line, when drawn */
  legendY?: number;
  W: number;
  H: number;
}

/** the first day of the week `t` falls in */
export const weekOf = (t: number, ws: number): number => t - ((new Date(t).getUTCDay() - ws + 7) % 7) * DAY;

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

export const geometry: (cal: Calendar, ctx: PanelCtx) => Geometry = perPass(function geometry(
  cal: Calendar,
  ctx: PanelCtx,
): Geometry {
  const { measure, theme } = ctx;
  const fs = ctx.fs * 0.85;
  const lfs = fs * 0.8;
  const textW = (s: string, size = lfs, weight = 400) => measure(s, size, weight, theme.mono);
  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  if (Number.isNaN(cal.start)) {
    const W = textW('No days yet') + fs * 2;
    return { fs, lfs, cell: 0, step: 0, left: 0, blocks: [], W, H: fs * 2.4 };
  }
  const parts = split(cal.start, cal.end);
  const multi = parts.length > 1;
  const cols = (from: number, to: number) => (weekOf(to, cal.weekStart) - weekOf(from, cal.weekStart)) / WEEK + 1;
  const maxCols = Math.max(...parts.map((p) => Math.round(cols(p.from, p.to))));
  const base = fs * 0.95;
  const grow = Math.max(size.x / maxCols, size.y / (7 * parts.length));
  const cell = Math.max(base * 0.5, base + grow);
  const step = cell * 1.22;
  const gap = step - cell;
  const left = Math.max(...WEEKDAYS.map(([, s]) => textW(s))) + lfs * 0.7;
  const monthH = lfs * 1.7;
  const yearH = multi ? fs * 1.6 : 0;
  let y = 0;
  const blocks: Block[] = parts.map((p) => {
    const col0 = weekOf(p.from, cal.weekStart);
    const top = y + yearH;
    const gridY = top + monthH;
    // a month's name sits over the column of its first day; a name the next one would crowd is dropped
    const months: Block['months'] = [];
    const d = new Date(p.from);
    for (let m = utcDate(d.getUTCFullYear(), d.getUTCMonth(), 1); m <= p.to;) {
      const first = Math.max(m, p.from);
      const md = new Date(m);
      months.push({
        x: left + Math.floor((first - col0) / WEEK) * step,
        text: MONTHS[md.getUTCMonth()],
      });
      m = utcDate(md.getUTCFullYear(), md.getUTCMonth() + 1, 1);
    }
    const shown = months.filter((mo, k) => {
      const next = months[k + 1];
      return !next || next.x - mo.x >= textW(mo.text) + lfs * 0.5;
    });
    y = gridY + 7 * step - gap + fs * 0.9;
    return { ...p, col0, cols: Math.round(cols(p.from, p.to)), top, gridY, months: shown, year: p.year };
  });
  let H = y - fs * 0.9;
  let W = left + maxCols * step - gap;
  let legendY: number | undefined;
  if (cal.legend) {
    legendY = H + fs * 0.6 + lfs * 0.7;
    H = legendY + lfs * 0.7;
    const legendW = textW('Less') + textW('More') + HEAT_STEPS.length * step + lfs * 1.2;
    W = Math.max(W, left + legendW + textW(totalText(cal)) + lfs * 2);
  }
  return { fs, lfs, cell, step, left, blocks, legendY, W, H };
});

/** what the legend row says on its left: the sum and its unit */
const totalText = (cal: Calendar) => `${formatNumber(cal.total, { format: 'thousands' })} ${cal.unit || 'in total'}`;

export function renderCalendar(cal: Calendar, box: Box, ctx: PanelCtx): string {
  const T = ctx.theme;
  const G = geometry(cal, ctx);
  const { lfs, cell, step, left } = G;
  const label = labeler(T, lfs);
  const sub = T.node.sub;
  const out: string[] = [`<g transform="translate(${f(box.x)},${f(box.y)})">`];
  if (!G.blocks.length) {
    out.push(label(G.W / 2, G.H / 2, 'No days yet', 'middle', sub), '</g>');
    return out.join('');
  }
  const accent = inkColor(cal.tone, T, T.accent);
  const rx = f(cell * 0.22);
  const box0 = (x: number, y: number, fill: string, level: number, extra = '') =>
    `<rect x="${f(x)}" y="${f(y)}" width="${f(cell)}" height="${f(cell)}" rx="${rx}" fill="${fill}"${level && level < HEAT_STEPS.length ? ` fill-opacity="${HEAT_STEPS[level - 1]}"` : ''}${extra}`;
  const unit = cal.unit ? ` ${esc(cal.unit)}` : '';
  for (const b of G.blocks) {
    if (b.year !== undefined) {
      out.push(label(0, b.top - G.fs * 0.85, String(b.year), 'start', T.node.text, 700, G.fs));
    }
    for (const m of b.months) {
      out.push(label(m.x, b.top + lfs * 0.7, m.text, 'start', sub));
    }
    for (const [wd, s] of WEEKDAYS) {
      const row = (wd - cal.weekStart + 7) % 7;
      out.push(label(0, b.gridY + row * step + cell / 2, s, 'start', sub));
    }
    for (let t = b.from; t <= b.to; t += DAY) {
      const c = cal.days.get(t);
      const col = Math.floor((t - b.col0) / WEEK);
      const row = (new Date(t).getUTCDay() - cal.weekStart + 7) % 7;
      const level = c ? heatLevel(c.value, cal.max) : 0;
      const fill = level ? inkColor(c!.tone ?? cal.tone, T, accent) : T.node.sub;
      const tip = `${isoDay(t)}: ${c ? esc(formatNumber(c.value)) : 0}${unit}`;
      // an empty day is a faint track
      const extra = (level ? '' : ` fill-opacity="${TRACK}"`) + (c?.part ? ` data-part="${esc(c.part)}"` : '');
      out.push(`${box0(left + col * step, b.gridY + row * step, fill, level, extra)}><title>${tip}</title></rect>`);
    }
  }
  if (G.legendY !== undefined) {
    const y = G.legendY;
    out.push(label(left, y, totalText(cal), 'start', sub));
    let x = G.W - ctx.measure('More', lfs, 400, T.mono);
    out.push(label(x, y, 'More', 'start', sub));
    x -= lfs * 0.6 + step;
    for (let k = HEAT_STEPS.length; k >= 1; k--) {
      out.push(`${box0(x + (step - cell), y - cell / 2, accent, k)}/>`);
      x -= step;
    }
    out.push(label(x + step - lfs * 0.6, y, 'Less', 'end', sub));
  }
  out.push('</g>');
  return out.join('');
}

export function calendarHandles(cal: Calendar, box: Box, ctx: PanelCtx): PanelHandle[] {
  const g = geometry(cal, ctx);
  return [{ part: 'size', x: box.x + g.W, y: box.y + g.H, title: 'resize' }];
}
