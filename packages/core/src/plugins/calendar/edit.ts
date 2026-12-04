/** Calendar parts: one per entry line, with its date, value and colour. */
import type { PanelPart, PartChange, PartEdit } from '../../plugin.ts';
import { isoDay } from '../../plugin.ts';
import { formatNumber } from '../shared.ts';
import { type Calendar, DAY, type Entry, readEntry } from './parse.ts';

export function calendarParts(cal: Calendar): PanelPart[] {
  return cal.entries.map((e) => ({
    id: e.id,
    label: `${e.date}: ${formatNumber(e.value)}`,
    kind: e.from === e.to ? 'day' : 'range',
    tone: e.tone,
    fields: { date: 'text', value: 'number' },
    values: { date: e.date, value: String(e.value) },
    actions: ['up', 'down', 'remove'],
  }));
}

/** an entry line as the calendar writes it, keeping the indent it had */
const lineOf = (indent: string, date: string, value: string, tone?: string) =>
  `${indent}${date}${tone ? ` [${tone}]` : ''}: ${value}`;

/**
 * One edit to the calendar body:
 * - `set` an entry's `date` (a day or `a..b`), `value` or `color`; the new
 *   line is read back, and an edit it would not parse is refused;
 * - `up` / `down` swap it with the entry next to it, `remove` drops it;
 * - `add` appends the day after the last one, with a value of 1.
 */
export function editCalendar(body: string[], edit: PartEdit, cal: Calendar): PartChange | null {
  const next = [...body];
  if (edit.op === 'add') {
    const last = cal.entries.reduce<Entry | undefined>((a, e) => (!a || e.to > a.to ? e : a), undefined);
    const day = isoDay(last ? last.to + DAY : Math.floor(Date.now() / DAY) * DAY);
    const at = cal.entries.length ? Math.max(...cal.entries.map((e) => e.line)) + 1 : body.length;
    const indent = last ? body[last.line].match(/^\s*/)![0] : '';
    next.splice(at, 0, lineOf(indent, day, '1'));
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
  const old = readEntry(body[i]);
  if (!old.ok) {
    return null;
  }
  const v = edit.value?.trim() || null;
  let { date, tone } = old;
  let value = formatNumber(old.value);
  if (edit.key === 'date') {
    if (!v) {
      return null;
    }
    date = v.replace(/\s*\.\.\s*/, '..');
  } else if (edit.key === 'value') {
    if (!v) {
      return null;
    }
    value = v;
  } else if (edit.key === 'color') {
    tone = v ?? undefined;
  } else {
    return null;
  }
  const out = lineOf(body[i].match(/^\s*/)![0], date, value, tone);
  // read the line back: only an edit that parses to what was asked goes in
  const back = readEntry(out);
  if (
    !back.ok ||
    back.date !== date ||
    (edit.key === 'value' && back.value !== Number(v)) ||
    (edit.key === 'color' && back.tone !== tone)
  ) {
    return null;
  }
  if (out === body[i]) {
    return null;
  }
  next[i] = out;
  // the id follows the date; a repeat keeps its number among the same dates
  const same = cal.entries.filter((x, j) => j !== k && x.date === date && x.line < i).length;
  return { body: next, id: same ? `${date}#${same + 1}` : date };
}
