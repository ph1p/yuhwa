/**
 * Gantt charts as a panel:
 *
 *   gantt plan "Q1 plan" {
 *     today: 2025-01-20
 *     --- Design ---
 *     research "User research": 5d from 2025-01-06
 *     wireframes [blue, done]: 4d after research
 *     review [milestone]: after wireframes
 *     --- Build ---
 *     api "Build API" [green, active]: 2w from 2025-01-15
 *     ui [crit]: 10d after wireframes, api
 *     launch [milestone]: 2025-02-14
 *   }
 *
 * A task is `id "Label"? [props]?: start, length`. The start is a date
 * (`2025-01-06`, `2025-01-06 14:00`), a month (`2025-03`), a quarter
 * (`2025-Q2`) or `after a b` (the latest end of those tasks); left out, the
 * task starts where the one above ends. The length is `3h`, `5d`, `2w`,
 * `3mo`, `2q`, `1y` or an end date. Props: a color, `done`, `active`, `crit`,
 * `milestone` (a diamond, no length), `progress: 60%` (fills that much of the
 * bar), `owner: ana` (a note after the bar) and `arrows: hide` (no `after`
 * arrows into the task). `a -> b` (or `a b -> c`) draws an arrow and leaves
 * the dates alone. `--- Section ---` (or
 * `section Name`) starts a group of rows; `--- Build [blue] ---` colors the
 * section and every task in it without a color of its own. Each section gets
 * a thin summary bar over its tasks when it has two or more.
 *
 * Header props: `today: <date>` (or `now`) draws a marker line,
 * `scale: day|week|month|quarter|year` sets the zoom, `bars: soft|solid|outline|thin`
 * the bar look, `labels: bar` puts task names on the bars instead of a
 * column, `notes: length|dates|none` what a bar says, `density:
 * compact|normal|loose` the row height, `arrows: elbow|curved|hide` the
 * dependency lines, `rows: plain` drops the row stripes, `grid: hide` the
 * tick lines, `summary: auto|show|hide` the section bars, `weekends: show` shades
 * Saturdays and Sundays. An `active` task stripes the work still open.
 *
 * Draggable parts (`layout { plan api by 20 }`): a task, by its id, adds room
 * above its row.
 */
import type { YuhwaPlugin } from '../plugin.ts';
import { ganttKind } from './gantt/kind.ts';
export { parseDate } from './gantt/parse.ts';
export { ganttKind } from './gantt/kind.ts';

export const gantt: YuhwaPlugin = {
  name: 'gantt',
  description: 'Adds the Gantt chart panel.',
  panels: [ganttKind],
};
