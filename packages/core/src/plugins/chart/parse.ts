import { onlyColor, parseProps, splitTrailingProps, unquote, words } from '../../plugin.ts';
import { isComment, maxOf, splitList } from '../shared.ts';
import { CHART_TYPES, TYPES } from './registry.ts';
import type { ChartData, Item, PlainChart, PlainType, Series, SeriesChart, SeriesType, Warn } from './types.ts';

const NUM = String.raw`-?\d+(?:\.\d+)?`;
/** a whole value as the item and series lines read it */
export const NUM_RE: RegExp = new RegExp(`^${NUM}$`);
export const SERIES_RE: RegExp = new RegExp(
  String.raw`^(${words()})(?:\s*\[([^\]]+)\])?\s*:\s*(${NUM}(?:\s*,\s*${NUM})*)\s*$`,
);
export const AXES_RE: RegExp = /^axes\s*:\s*(.*)$/i;

export const ITEM_RE: RegExp = new RegExp(String.raw`^(${words()})(?:\s*\[([^\]]+)\])?\s*:\s*(=|${NUM})\s*%?$`);
export const HEAD_RE: RegExp = new RegExp(String.raw`^(\s*${words()})(?:\s*\[([^\]]*)\])?(\s*:.*)$`);
/** larger values would overflow sums and scaling to Infinity */
export const MAX_VALUE = 1e300;

export function parseChart(body: string[], props: Record<string, string>, warn: Warn): ChartData {
  const requested = (props.type ?? 'bar') as ChartData['type'];
  if (!TYPES.includes(requested)) {
    warn(-1, `chart: unknown type "${props.type}" (use ${TYPES.join(', ')})`);
  }
  const type = TYPES.includes(requested) ? requested : 'bar';
  const { reads } = CHART_TYPES[type];
  return reads === 'series' || (reads === 'xy' && hasSeries(body))
    ? parseSeries(body, type as SeriesType, warn)
    : parsePlain(body, type as PlainType, warn);
}

/** whether a bar, column, line or area body holds series: an `axes:` line or a comma list of values */
function hasSeries(body: string[]) {
  return body.some((raw) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return false;
    }
    if (AXES_RE.test(line)) {
      return true;
    }
    const match = splitTrailingProps(line, onlyColor)[0].match(SERIES_RE);
    return !!match && match[3].includes(',');
  });
}

function parsePlain(body: string[], type: PlainType, warn: Warn): PlainChart {
  const items: Item[] = [];
  let run = 0;
  body.forEach((raw, lineIndex) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return;
    }
    const [core, tail] = splitTrailingProps(line, onlyColor);
    const match = core.match(ITEM_RE);
    const total = match?.[3] === '=';
    const value = total ? run : match ? Number(match[3]) : NaN;
    if (total && !CHART_TYPES[type].totals) {
      warn(lineIndex, `chart: "${line}" — "=" (the running total) only works in a waterfall chart`);
    } else if (match && !(Math.abs(value) <= MAX_VALUE)) {
      warn(lineIndex, `chart: "${match[3].slice(0, 24)}…" is too large a number`);
    } else if (match) {
      if (!total) {
        run += value;
      }
      items.push({
        label: unquote(match[1]),
        tone: tail.color ?? parseProps(match[2]).color,
        value,
        line: lineIndex,
        ...(total ? { total } : {}),
      });
    } else {
      warn(lineIndex, `chart: cannot read "${line}" (expected "label: number")`);
    }
  });
  return { type, items };
}

function parseSeries(body: string[], type: SeriesType, warn: Warn): SeriesChart {
  const items: Series[] = [];
  let axes: string[] | undefined;
  const info = CHART_TYPES[type];
  const valueSpec = info.values;
  const example = valueSpec ? `${info.part}: ${[3, 4].slice(0, valueSpec.min).join(', ')}` : 'series: 1, 2, 3';
  body.forEach((raw, lineIndex) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return;
    }
    const axesMatch = line.match(AXES_RE);
    if (axesMatch) {
      axes = splitList(axesMatch[1]);
      return;
    }
    const [core, tail] = splitTrailingProps(line, onlyColor);
    const match = core.match(SERIES_RE);
    const values = match ? match[3].split(',').map(Number) : [];
    if (!match) {
      warn(lineIndex, `chart: cannot read "${line}" (expected "axes: a, b, c" or "${example}")`);
    } else if (values.some((value) => !(Math.abs(value) <= MAX_VALUE))) {
      warn(lineIndex, `chart: "${line.slice(0, 24)}…" has too large a number`);
    } else if (valueSpec && values.length < valueSpec.min) {
      warn(lineIndex, `chart: "${line}" needs ${valueSpec.keys.slice(0, valueSpec.min).join(' and ')} ("${example}")`);
    } else {
      if (valueSpec && values.length > valueSpec.keys.length) {
        warn(
          lineIndex,
          `chart: "${line}" has ${values.length} values; a ${info.part} takes ${valueSpec.keys.join(', ')}`,
        );
        values.length = valueSpec.keys.length;
      }
      items.push({
        label: unquote(match[1]),
        tone: tail.color ?? parseProps(match[2]).color,
        values,
        line: lineIndex,
      });
    }
  });
  const role = info.axesRole ?? 'categories';
  if (role === 'none') {
    if (axes) {
      warn(-1, `chart: a ${type} chart takes no axes line`);
    }
    return { type, items, axes: [] };
  }
  if (role === 'title') {
    // the axes title the values a line needs, or a list of samples' one axis: all of them, or none
    const want = valueSpec?.min ?? 1;
    if (axes?.length && axes.length !== want) {
      const what = valueSpec ? valueSpec.keys.slice(0, want).join(' and ') : 'its value axis';
      warn(-1, `chart: a ${type} chart's axes line titles ${what}, got ${axes.length}`);
    }
    return { type, items, axes: axes?.slice(0, want) ?? [] };
  }
  const count =
    axes?.length ??
    maxOf(
      items.map((item) => item.values.length),
      0,
    );
  const what = info.axes;
  const least = info.minAxes ?? 1;
  if (!axes && items.length) {
    warn(-1, `chart: a ${type} chart needs an "axes: a, b, c" line naming its ${what}`);
  } else if (axes && axes.length < least) {
    warn(-1, `chart: a ${type} chart needs at least ${least} ${what}, got ${axes.length}`);
  }
  for (const item of items) {
    if (axes && item.values.length !== count) {
      warn(item.line, `chart: "${item.label}" has ${item.values.length} values for ${count} ${what}`);
    }
    item.values = Array.from({ length: count }, (_, position) => item.values[position] ?? 0);
  }
  return { type, items, axes: axes ?? Array.from({ length: count }, (_, position) => String(position + 1)) };
}
