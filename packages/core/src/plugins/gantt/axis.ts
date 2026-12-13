/** The gantt time axis: date and length labels and tick steps. */
import { DAY, MAX_TICKS, MONTHS } from './parse.ts';

export const dateLabel = (time: number): string => {
  const date = new Date(time);
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
};

export const lengthLabel = (ms: number): string => {
  const days = ms / DAY;
  if (days < 1) {
    return `${Math.round((ms / 3_600_000) * 10) / 10}h`;
  }
  return days >= 14 && days % 7 === 0 ? `${days / 7}w` : `${Math.round(days * 10) / 10}d`;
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
    let time = Math.ceil(min / DAY) * DAY;
    // weeks start on Monday
    if (step >= 7) {
      for (let tries = 0; tries < 7 && new Date(time).getUTCDay() !== 1; tries++) {
        time += DAY;
      }
    }
    for (; time <= max && out.length < MAX_TICKS; time += step * DAY) {
      if (!Number.isFinite(new Date(time).getTime())) {
        break;
      }
      out.push({ t: time, label: dateLabel(time) });
    }
    return out;
  }
  for (const months of [1, 2, 3, 6, 12, 24, 60]) {
    if (months < floor || months * 30.4 * dayW < minGap) {
      continue;
    }
    const start = new Date(min);
    let year = start.getUTCFullYear();
    let month = start.getUTCMonth() + (start.getUTCDate() > 1 || start.getUTCHours() ? 1 : 0);
    month = Math.ceil(month / months) * months;
    let first = true;
    for (;;) {
      year += Math.floor(month / 12);
      month %= 12;
      const time = Date.UTC(year, month, 1);
      if (!Number.isFinite(time) || time > max || out.length >= MAX_TICKS) {
        break;
      }
      const name = floor === 3 && months % 3 === 0 ? `Q${month / 3 + 1}` : MONTHS[month];
      // the year goes on the first tick and on each January
      const label = months >= 12 ? `${year}` : month === 0 || first ? `${name} ${year}` : name;
      out.push({ t: time, label });
      first = false;
      month += months;
    }
    return out;
  }
  return out;
}
