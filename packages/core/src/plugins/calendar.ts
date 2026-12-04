/**
 * A contribution calendar (a GitHub-style heatmap) as a panel:
 *
 *   calendar commits "Commits" [from: 2026-01-01, to: 2026-06-30, unit: commits] {
 *     2026-01-03: 4
 *     2026-01-04 [red]: 7
 *     2026-02-10..2026-02-14: 2
 *   }
 *
 * Each line gives a day `YYYY-MM-DD` (or a range `a..b`, every day in it)
 * a value, with an optional `[color]`. A day written twice adds up. Weeks are
 * columns and weekdays rows; a value is shaded in five steps of the accent
 * (or the `color` header prop, or the day's own colour) up to the largest
 * value or `max`. `from` and `to` pin the range; else it runs from the first
 * to the last day, out to whole weeks (one day alone shows its month). A range
 * longer than a year breaks into one row per year. `week: sunday` starts the
 * weeks on Sunday, `legend: hide` drops the Less–More row, `unit` names what
 * is counted.
 *
 * Draggable part (`layout { commits:size 80 40 }`): `size DX DY` grows the cells.
 */
import type { PanelKind, YuhwaPlugin } from '../plugin.ts';
import { calendarParts, editCalendar } from './calendar/edit.ts';
import { type Calendar, parseCalendar } from './calendar/parse.ts';
import { calendarHandles, geometry, renderCalendar } from './calendar/render.ts';

export const calendarKind: PanelKind<Calendar> = {
  name: 'calendar',
  guide:
    'A contribution calendar (GitHub-style heatmap). Each line is `YYYY-MM-DD: value`, or `YYYY-MM-DD..YYYY-MM-DD: value` for every day of a range, with an optional `[color]` before the colon. A day written twice adds up. Weeks are columns, weekdays rows; values are shaded in five steps up to the largest one (or `max`). Without `from`/`to` the range runs from the first to the last day, out to whole weeks; one day alone shows its month. A range over a year breaks into one row per year; at most 3 years are drawn.',
  layoutParts: '`size DX DY` grows the cells',
  syntax: 'calendar id "Title" [unit: commits] { 2026-01-03: 4; 2026-01-04 [red]: 7; 2026-02-10..2026-02-14: 2 }',
  options: {
    from: 'date',
    to: 'date',
    week: ['monday', 'sunday'],
    legend: ['show', 'hide'],
    unit: 'text',
    color: 'color',
    max: 'number',
  },
  help: {
    from: 'the first day drawn (default: the first day written)',
    to: 'the last day drawn; a month or quarter means its last day',
    week: 'the day each week column starts on',
    legend: 'the Less–More row with the total',
    unit: 'what the values count, in the total and the tooltips',
    color: 'the colour the cells are shaded in (default: the accent)',
    max: 'the value of a full cell; larger ones are full too (default: the largest value)',
  },
  parse: parseCalendar,
  measure(cal, ctx) {
    const g = geometry(cal, ctx);
    return { w: g.W, h: g.H };
  },
  render: renderCalendar,
  parts: calendarParts,
  editPart: editCalendar,
  adds: 'day',
  handles: calendarHandles,
};

export const calendar: YuhwaPlugin = {
  name: 'calendar',
  panels: [calendarKind],
};
