/** Dates as panels write them: days, months, quarters, read as UTC. */

/** UTC ms of a calendar date; setUTCFullYear, not Date.UTC, which maps years 0-99 to 1900-1999 */
export function utcDate(y: number, mo: number, d: number, h = 0, mi = 0): number {
  const back = new Date(0);
  back.setUTCFullYear(y, mo, d);
  back.setUTCHours(h, mi, 0, 0);
  return back.getTime();
}

/**
 * UTC ms of `2025-01-06`, `2025-01-06 14:00`, a month `2025-03` (its first
 * day) or a quarter `2025-Q2` / `2025 Q2` (its first day), NaN when invalid
 */
export function parseDate(raw: string): number {
  const s = raw.trim();
  const q = s.match(/^(\d{4})[- ]?[Qq]([1-4])$/);
  if (q) {
    return utcDate(+q[1], (+q[2] - 1) * 3, 1);
  }
  // a month is its first day
  const m = s.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?)?$/);
  if (!m) {
    return NaN;
  }
  const [, y, mon, d = '1', h = '0', mi = '0'] = m;
  const back = new Date(utcDate(+y, +mon - 1, +d, +h, +mi));
  return back.getUTCFullYear() === +y && back.getUTCMonth() === +mon - 1 && back.getUTCDate() === +d
    ? back.getTime()
    : NaN;
}

/** `YYYY-MM-DD` of a UTC time, '' when it has none */
export const isoDay = (t: number): string => (Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : '');
