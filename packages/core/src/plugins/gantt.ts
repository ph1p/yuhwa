/**
 * Gantt charts as a panel:
 *
 *   gantt plan "Q1 plan" [today: 2025-01-20] {
 *     --- Design ---
 *     research "User research": 2025-01-06, 5d
 *     wireframes [blue, done]: after research, 4d
 *     review [milestone]: after wireframes
 *     --- Build ---
 *     api "Build API" [green, active]: 2025-01-15, 2w
 *     ui [crit]: after wireframes api, 10d
 *     launch [milestone]: 2025-02-14
 *   }
 *
 * A task is `id "Label"? [props]?: start, length`. The start is a date
 * (`2025-01-06`, `2025-01-06 14:00`) or `after a b` (the latest end of those
 * tasks); left out, the task starts where the one above ends. The length is
 * `3h`, `5d`, `2w` or an end date. Props: a color, `done`, `active`, `crit`,
 * `milestone` (a diamond, no length), `progress: 60%` (fills that much of the
 * bar) and `owner: ana` (a note after the bar). `--- Section ---` (or
 * `section Name`) starts a group of rows; `--- Build [blue] ---` colours the
 * section and every task in it without a colour of its own. Each section gets
 * a thin summary bar over its tasks.
 *
 * Header props: `today: <date>` (or `now`) draws a marker line,
 * `scale: day|week|month` sets the zoom, `bars: soft|solid|outline|thin`
 * the bar look, `labels: bar` puts task names on the bars instead of a
 * column, `notes: length|dates|none` what a bar says, `density:
 * compact|normal|loose` the row height, `arrows: elbow|curved|hide` the
 * dependency lines, `rows: plain` drops the row stripes, `grid: none` the
 * tick lines, `summary: hide` the section bars, `weekends: show` shades
 * Saturdays and Sundays. An `active` task stripes the work still open.
 *
 * Draggable parts (`layout { plan:api 20 }`): a task, by its id, adds room
 * above its row.
 */
import type { YuhwaPlugin } from '../plugin.ts';
import { ganttKind } from './gantt/kind.ts';
export { parseDate } from './gantt/parse.ts';
export { ganttKind } from './gantt/kind.ts';

export const gantt: YuhwaPlugin = {
  name: 'gantt',
  panels: [ganttKind],
};
