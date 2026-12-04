/** Calendar parts: one per entry line, with its date, text (or value) and colour. */
import type { PanelPart, PartChange, PartEdit } from '../../plugin.ts';
import { isoDay } from '../../plugin.ts';
import { formatNumber, moveActions, padOf } from '../shared.ts';
import { type Calendar, DAY, type Entry, readEntry } from './parse.ts';

/** what an entry's text is called: an event's text, or a heatmap value */
const fieldOf = (cal: Calendar) => (cal.type === 'heatmap' ? 'value' : 'text');

export function calendarParts(cal: Calendar): PanelPart[] {
  const key = fieldOf(cal);
  return cal.entries.map((e, k) => {
    const text = cal.type === 'heatmap' ? formatNumber(e.value) : e.text;
    return {
      id: e.id,
      label: text ? `${e.date}: ${text}` : e.date,
      kind: e.from === e.to ? 'day' : 'range',
      tone: e.tone,
      fields: { date: 'text', [key]: cal.type === 'heatmap' ? 'number' : 'text' },
      values: { date: e.date, [key]: text },
      actions: [...moveActions(k, cal.entries.length), 'remove'],
    };
  });
}

/** an entry line as the calendar writes it, keeping the indent it had */
const lineOf = (indent: string, date: string, text: string, tone?: string) =>
  `${indent}${date}${tone ? ` [${tone}]` : ''}:${text ? ` ${text}` : ''}`;

/**
 * One edit to the calendar body:
 * - `set` an entry's `date` (a day or `a..b`), `text` / `value` or `color`;
 *   the new line is read back, and an edit it would not parse is refused;
 * - `up` / `down` swap it with the entry next to it, `remove` drops it;
 * - `add` appends the day after the last one: a new event, or a value of 1.
 */
export function editCalendar(body: string[], edit: PartEdit, cal: Calendar): PartChange | null {
  const next = [...body];
  if (edit.op === 'add') {
    let last: Entry | undefined;
    let at = cal.entries.length ? 0 : body.length;
    for (const e of cal.entries) {
      last = !last || e.to > last.to ? e : last;
      at = Math.max(at, e.line + 1);
    }
    const day = isoDay(last ? last.to + DAY : Math.floor(Date.now() / DAY) * DAY);
    const text = cal.type === 'heatmap' ? '1' : 'New event';
    next.splice(at, 0, lineOf(last ? padOf(body[last.line]) : '', day, text));
    return { body: next, id: cal.entries.some((e) => e.date === day) ? undefined : day };
  }
  const k = cal.entries.findIndex((e) => e.id === edit.id);
  if (k < 0) {
    return null;
  }
  const e = cal.entries[k];
  const i = e.line;
  if (edit.op === 'remove') {
    next.splice(i, 1);
    return { body: next };
  }
  if (edit.op === 'up' || edit.op === 'down') {
    const o = cal.entries[edit.op === 'up' ? k - 1 : k + 1];
    if (!o) {
      return null;
    }
    [next[i], next[o.line]] = [next[o.line], next[i]];
    return { body: next, id: e.id };
  }
  if (edit.op !== 'set') {
    return null;
  }
  const old = readEntry(body[i], cal.type);
  if (!old.ok) {
    return null;
  }
  const v = edit.value?.trim() || null;
  let { date, text, tone } = old;
  if (edit.key === 'date') {
    if (!v) {
      return null;
    }
    date = v.replace(/\s*\.\.\s*/, '..');
  } else if (edit.key === fieldOf(cal)) {
    // an event may lose its text (a marked day); a value may not
    if (!v && cal.type === 'heatmap') {
      return null;
    }
    text = v ?? '';
  } else if (edit.key === 'color') {
    tone = v ?? undefined;
  } else {
    return null;
  }
  const out = lineOf(padOf(body[i]), date, text, tone);
  // read the line back: only an edit that parses to what was asked goes in
  const back = readEntry(out, cal.type);
  if (!back.ok || back.date !== date || back.text !== text || back.tone !== tone || out === body[i]) {
    return null;
  }
  next[i] = out;
  // the id follows the date; a repeat keeps its number among the same dates
  const same = cal.entries.filter((x, j) => j !== k && x.date === date && x.line < i).length;
  return { body: next, id: same ? `${date}#${same + 1}` : date };
}
