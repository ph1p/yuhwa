/**
 * A calendar as a panel: month grids with events, or a contribution heatmap.
 *
 *   calendar team "Team" {
 *     from: 2026-03
 *     2026-03-02: Sprint review
 *     2026-03-09..2026-03-13 [green]: Offsite
 *     2026-03-20 [red]:
 *   }
 *
 *   calendar commits "Commits" {
 *     type: heatmap
 *     unit: commits
 *     2026-01-03: 4
 *     2026-02-10..2026-02-14: 2
 *   }
 *
 * Each line gives a day `YYYY-MM-DD` (or a range `a..b`) with an optional
 * `[color]`, then a colon and the event's text. A bare day with no colon is marked:
 * its square takes the color. The month view (the default) draws one grid
 * per month, from the first event's month to the last one's (at most 12);
 * events are chips across the days they cover, stacked when they overlap.
 * `columns` sets the months per row.
 *
 * `type: heatmap` reads the text as a number instead and draws a GitHub-style
 * contribution calendar: weeks as columns, weekdays as rows, shaded in five
 * steps up to the largest value or `max`. A day written twice adds up; a range
 * longer than a year breaks into one row per year. `legend: hide` drops the
 * Less–More row, `unit` names what is counted.
 *
 * Both: `from` and `to` pin the range, `week: sunday` starts weeks on Sunday,
 * `color` is the color events (or cells) take by default.
 *
 * Draggable parts: `move-N` moves the Nth entry to the day it is dropped on,
 * `end-N` moves its last day; both rewrite the date. `size DX DY` grows the
 * days.
 */
import type { PanelKind, YuhwaPlugin } from '../plugin.ts';
import { calendarParts, editCalendar } from './calendar/edit.ts';
import { type Calendar, parseCalendar } from './calendar/parse.ts';
import { calendarHandles, geometry, renderCalendar } from './calendar/render.ts';

/** header props only the heatmap reads */
const HEAT_ONLY = new Set(['legend', 'unit', 'max']);

export const calendarKind: PanelKind<Calendar> = {
  name: 'calendar',
  guide:
    'A calendar. Each line is `YYYY-MM-DD: text`, or `YYYY-MM-DD..YYYY-MM-DD: text` for a range, with an optional `[color]` before the colon; a bare date with no text (`2026-03-20 [red]`) is marked in its color. The default month view draws a grid per month (at most 12) with events as chips; `columns` sets months per row. `type: heatmap` makes it a GitHub-style contribution calendar: the text is a number, a day written twice adds up, values are shaded in five steps up to the largest (or `max`), and at most 3 years are drawn. `from`/`to` pin the range.',
  layoutParts: '`move-N` / `end-N` move the Nth entry or its last day to another day; `size DX DY` grows the days',
  syntax: 'calendar id "Title" { 2026-03-02: Review; 2026-03-09..2026-03-13 [green]: Offsite; 2026-03-20 [red]: }',
  options: {
    type: ['month', 'heatmap'],
    from: 'date',
    to: 'date',
    week: ['monday', 'sunday'],
    columns: 'number',
    color: 'color',
    legend: ['show', 'hide'],
    unit: 'text',
    max: 'number',
  },
  help: {
    type: 'month: grids of days with events (default); heatmap: a contribution calendar of values',
    from: 'the first day drawn (default: the first day written)',
    to: 'the last day drawn; a month or quarter means its last day',
    week: 'the day each week starts on',
    columns: 'months per row in the month view (default: up to 3)',
    color: 'the color events or cells take (default: the accent)',
    legend: 'heatmap: the Less–More row with the total',
    unit: 'heatmap: what the values count, in the total and the tooltips',
    max: 'heatmap: the value of a full cell; larger ones are full too (default: the largest value)',
  },
  applies(cal, key) {
    if (HEAT_ONLY.has(key) && cal.type !== 'heatmap') {
      return 'type: heatmap';
    }
    return key === 'columns' && cal.type !== 'month' ? 'type: month' : undefined;
  },
  parse: parseCalendar,
  measure(cal, ctx) {
    const geo = geometry(cal, ctx);
    return { w: geo.W, h: geo.H };
  },
  render: renderCalendar,
  parts: calendarParts,
  editPart: editCalendar,
  adds: 'event',
  handles: calendarHandles,
};

export const calendar: YuhwaPlugin = {
  name: 'calendar',
  panels: [calendarKind],
};
