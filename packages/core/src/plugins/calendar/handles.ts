import type { Box, PanelCtx, PanelHandle } from '../../plugin.ts';
import { isoDay } from '../../plugin.ts';
import type { Calendar } from './parse.ts';
import { anchors, baseOf, dayAt, entryAreas, geometry, handleName, moved } from './layout.ts';

/** the date as written for days `from`..`to` */
const dateText = (from: number, to: number) => (to > from ? `${isoDay(from)}..${isoDay(to)}` : isoDay(from));

/** the line with its date (or range) swapped for `date`; a bare day may have nothing after it */
const withDate = (line: string, date: string): string =>
  line.replace(/^(\s*)[^\s[:]+?(?:\s*\.\.\s*[^\s[:]+)?(?=\s*(?:[[:]|$))/, (_, pad: string) => pad + date);
/**
 * A move handle per entry (at the start of its chip, or on its day) and an end
 * handle for a range or event chip: dropping on a day rewrites the entry's date.
 */
export function calendarHandles(cal: Calendar, box: Box, ctx: PanelCtx): PanelHandle[] {
  const geo = geometry(cal, ctx);
  const out: PanelHandle[] = [];
  // the handles sit where the entries are drawn without a drag, so they keep their anchor
  const base = baseOf(cal, ctx);
  const areas = entryAreas(base, box);
  cal.entries.forEach((entry, index) => {
    const at = anchors(base, index);
    for (const what of ['move', 'end'] as const) {
      const anchor = at[what];
      if (!anchor) {
        continue;
      }
      out.push({
        part: handleName(what, index),
        x: box.x + anchor.x,
        y: box.y + anchor.y,
        title: what === 'move' ? `move ${entry.date}` : `change the end of ${entry.date}`,
        // the entry's chips or filled days are the grip that moves it
        ...(what === 'move' && { areas: areas[index] }),
        editPosition(body, offset) {
          const day = dayAt(base.days, anchor.x + offset.x, anchor.y + offset.y);
          const line = body[entry.line];
          if (day === undefined || line === undefined) {
            return null;
          }
          const span = moved(entry, what, anchor.t, day);
          const next = withDate(line, dateText(span.from, span.to));
          if (next === line) {
            return null;
          }
          const lines = [...body];
          lines[entry.line] = next;
          return lines;
        },
      });
    }
  });
  out.push({ part: 'size', x: box.x + geo.W, y: box.y + geo.H, title: 'resize' });
  return out;
}
