/** Calendar parts: one per entry line, with its date, text (or value) and color. */
import type { PanelPart, PartChange, PartEdit } from '../../plugin.ts';
import { isoDay } from '../../plugin.ts';
import { formatNumber, moveActions, padOf } from '../shared.ts';
import { type Calendar, DAY, type Entry, readEntry } from './parse.ts';

/** what an entry's text is called: an event's text, or a heatmap value */
const fieldOf = (cal: Calendar) => (cal.type === 'heatmap' ? 'value' : 'text');

export function calendarParts(cal: Calendar): PanelPart[] {
  const key = fieldOf(cal);
  return cal.entries.map((entry, index) => {
    const text = cal.type === 'heatmap' ? formatNumber(entry.value) : entry.text;
    return {
      id: entry.id,
      label: text ? `${entry.date}: ${text}` : entry.date,
      kind: entry.from === entry.to ? 'day' : 'range',
      tone: entry.tone,
      fields: { date: 'text', [key]: cal.type === 'heatmap' ? 'number' : 'text' },
      values: { date: entry.date, [key]: text },
      actions: [...moveActions(index, cal.entries.length), 'remove'],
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
    for (const entry of cal.entries) {
      last = !last || entry.to > last.to ? entry : last;
      at = Math.max(at, entry.line + 1);
    }
    const day = isoDay(last ? last.to + DAY : Math.floor(Date.now() / DAY) * DAY);
    const text = cal.type === 'heatmap' ? '1' : 'New event';
    next.splice(at, 0, lineOf(last ? padOf(body[last.line]) : '', day, text));
    return { body: next, id: cal.entries.some((entry) => entry.date === day) ? undefined : day };
  }
  const index = cal.entries.findIndex((entry) => entry.id === edit.id);
  if (index < 0) {
    return null;
  }
  const entry = cal.entries[index];
  const lineAt = entry.line;
  if (edit.op === 'remove') {
    next.splice(lineAt, 1);
    return { body: next };
  }
  if (edit.op === 'up' || edit.op === 'down') {
    const neighbor = cal.entries[edit.op === 'up' ? index - 1 : index + 1];
    if (!neighbor) {
      return null;
    }
    [next[lineAt], next[neighbor.line]] = [next[neighbor.line], next[lineAt]];
    return { body: next, id: entry.id };
  }
  if (edit.op !== 'set') {
    return null;
  }
  const old = readEntry(body[lineAt], cal.type);
  if (!old.ok) {
    return null;
  }
  const value = edit.value?.trim() || null;
  let { date, text, tone } = old;
  if (edit.key === 'date') {
    if (!value) {
      return null;
    }
    date = value.replace(/\s*\.\.\s*/, '..');
  } else if (edit.key === fieldOf(cal)) {
    // an event may lose its text (a marked day); a value may not
    if (!value && cal.type === 'heatmap') {
      return null;
    }
    text = value ?? '';
  } else if (edit.key === 'color') {
    tone = value ?? undefined;
  } else {
    return null;
  }
  const out = lineOf(padOf(body[lineAt]), date, text, tone);
  // read the line back: only an edit that parses to what was asked goes in
  const back = readEntry(out, cal.type);
  if (!back.ok || back.date !== date || back.text !== text || back.tone !== tone || out === body[lineAt]) {
    return null;
  }
  next[lineAt] = out;
  // the id follows the date; a repeat keeps its number among the same dates
  const same = cal.entries.filter((other, j) => j !== index && other.date === date && other.line < lineAt).length;
  return { body: next, id: same ? `${date}#${same + 1}` : date };
}
