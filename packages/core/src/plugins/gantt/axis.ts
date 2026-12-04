/** The gantt time axis: date and length labels and tick steps. */
import { DAY, MAX_TICKS, MONTHS } from './parse.ts';

export const dateLabel = (t: number): string => {
  const d = new Date(t);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
};

export const lengthLabel = (ms: number): string => {
  const d = ms / DAY;
  if (d < 1) {
    return `${Math.round((ms / 3_600_000) * 10) / 10}h`;
  }
  return d >= 14 && d % 7 === 0 ? `${d / 7}w` : `${Math.round(d * 10) / 10}d`;
};

interface Tick {
  t: number;
  label: string;
}

/**
 * axis ticks at least `minGap` px apart: days, weeks, months, quarters or
 * years; `scale: quarter` and `scale: year` start at that step
 */
export function ticks(min: number, max: number, dayW: number, minGap: number, scale?: string): Tick[] {
  const out: Tick[] = [];
  const floor = scale === 'year' ? 12 : scale === 'quarter' ? 3 : 0;
  for (const step of floor ? [] : [1, 2, 7, 14]) {
    if (step * dayW < minGap) {
      continue;
    }
    let t = Math.ceil(min / DAY) * DAY;
    // weeks start on Monday
    if (step >= 7) {
      for (let k = 0; k < 7 && new Date(t).getUTCDay() !== 1; k++) {
        t += DAY;
      }
    }
    for (; t <= max && out.length < MAX_TICKS; t += step * DAY) {
      if (!Number.isFinite(new Date(t).getTime())) {
        break;
      }
      out.push({ t, label: dateLabel(t) });
    }
    return out;
  }
  for (const months of [1, 2, 3, 6, 12, 24, 60]) {
    if (months < floor || months * 30.4 * dayW < minGap) {
      continue;
    }
    const d0 = new Date(min);
    let y = d0.getUTCFullYear();
    let m = d0.getUTCMonth() + (d0.getUTCDate() > 1 || d0.getUTCHours() ? 1 : 0);
    m = Math.ceil(m / months) * months;
    let first = true;
    for (;;) {
      y += Math.floor(m / 12);
      m %= 12;
      const t = Date.UTC(y, m, 1);
      if (!Number.isFinite(t) || t > max || out.length >= MAX_TICKS) {
        break;
      }
      const name = floor === 3 && months % 3 === 0 ? `Q${m / 3 + 1}` : MONTHS[m];
      // the year goes on the first tick and on each January
      const label = months >= 12 ? `${y}` : m === 0 || first ? `${name} ${y}` : name;
      out.push({ t, label });
      first = false;
      m += months;
    }
    return out;
  }
  return out;
}
