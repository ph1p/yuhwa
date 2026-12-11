/** Dates as panels write them: days, months, quarters, read as UTC. */

/** UTC ms of a calendar date; setUTCFullYear, not Date.UTC, which maps years 0-99 to 1900-1999 */
export function utcDate(year: number, month: number, day: number, hours = 0, minutes = 0): number {
  const back = new Date(0);
  back.setUTCFullYear(year, month, day);
  back.setUTCHours(hours, minutes, 0, 0);
  return back.getTime();
}

/**
 * UTC ms of `2025-01-06`, `2025-01-06 14:00`, a month `2025-03` (its first
 * day) or a quarter `2025-Q2` / `2025 Q2` (its first day), NaN when invalid
 */
export function parseDate(raw: string): number {
  const text = raw.trim();
  const quarter = text.match(/^(\d{4})[- ]?[Qq]([1-4])$/);
  if (quarter) {
    return utcDate(+quarter[1], (+quarter[2] - 1) * 3, 1);
  }
  // a month is its first day
  const match = text.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?)?$/);
  if (!match) {
    return NaN;
  }
  const [, year, month, day = '1', hours = '0', minutes = '0'] = match;
  const back = new Date(utcDate(+year, +month - 1, +day, +hours, +minutes));
  return back.getUTCFullYear() === +year && back.getUTCMonth() === +month - 1 && back.getUTCDate() === +day
    ? back.getTime()
    : NaN;
}

/** `YYYY-MM-DD` of a UTC time, '' when it has none */
export const isoDay = (time: number): string =>
  Number.isFinite(time) ? new Date(time).toISOString().slice(0, 10) : '';
