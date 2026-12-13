/** Chart edits: the parts an editor lists and the body changes it asks for. */
import type { PanelOption, PanelPart, PartChange, PartEdit } from '../plugin.ts';
import { onlyColor, quote, setLineProp, splitTrailingProps } from '../plugin.ts';
import { freshText } from './mindmap/outline.ts';
import { moveActions, padOf, replaceGroups, splitList } from './shared.ts';
import {
  AXES_RE,
  CHART_TYPES,
  type ChartData,
  HEAD_RE,
  isSeries,
  ITEM_RE,
  NUM_RE,
  parseChart,
  SERIES_RE,
  type SeriesChart,
} from './chart.ts';

const itemId = (index: number) => `i${index + 1}`;

/** `body` with line `at` swapped for `line` */
const withLine = (body: string[], at: number, line: string) => body.map((text, index) => (index === at ? line : text));

/** an axis label as an `axes:` line writes it */
const axisTok = (label: string) => (/[,"]/.test(label) || label !== label.trim() ? quote(label) : label);

/** the field key of each axis: its label, or `axis N` when that is taken */
function axisKeys(axes: string[]): string[] {
  const seen = new Set(['text', 'color']);
  return axes.map((axis, index) => {
    const key = axis && !seen.has(axis) ? axis : `axis ${index + 1}`;
    seen.add(key);
    return key;
  });
}

/** the field key of each value of a series line */
const valueKeys = (chart: SeriesChart): string[] => CHART_TYPES[chart.type].values?.keys ?? axisKeys(chart.axes);

/** what `chart`'s `axes:` line means: nothing for a plain chart (see ChartType.axesRole) */
const axesRole = (chart: ChartData) => (isSeries(chart) ? (CHART_TYPES[chart.type].axesRole ?? 'categories') : 'none');

/** whether `chart` has an `axes:` line to edit: series charts, but not gauges and bullets */
const titled = (chart: ChartData): chart is SeriesChart => axesRole(chart) !== 'none';

/** whether `chart`'s series lines are lists of samples: titled, with no fixed values */
const sampled = (chart: ChartData): chart is SeriesChart =>
  axesRole(chart) === 'title' && !CHART_TYPES[chart.type].values;

/** the chart's parts: series charts list their axes first, then every item or series */
export function chartParts(chart: ChartData): PanelPart[] {
  const out: PanelPart[] = [];
  const samples = sampled(chart);
  const keys = isSeries(chart) && !samples ? valueKeys(chart) : [];
  if (titled(chart)) {
    out.push({
      id: 'axes',
      label: `axes: ${chart.axes.join(', ')}`,
      kind: 'axes',
      color: false,
      fields: { axes: 'text' },
      values: { axes: chart.axes.map(axisTok).join(', ') },
    });
  }
  const count = chart.items.length;
  chart.items.forEach((item, index) => {
    const fields: Record<string, PanelOption> = { text: 'text' };
    const values: Record<string, string> = { text: item.label };
    if ('values' in item && samples) {
      // samples are a list of any length, edited as one
      fields.values = 'text';
      values.values = item.values.join(', ');
    } else if ('values' in item) {
      keys.forEach((key, valueIndex) => {
        fields[key] = 'number';
        values[key] = item.values[valueIndex] === undefined ? '' : String(item.values[valueIndex]);
      });
    } else if (CHART_TYPES[chart.type].totals) {
      // `=` draws the running total
      fields.value = 'text';
      values.value = item.total ? '=' : String(item.value);
    } else {
      fields.value = 'number';
      values.value = String(item.value);
    }
    out.push({
      id: itemId(index),
      label: item.label,
      kind: (isSeries(chart) && CHART_TYPES[chart.type].part) || 'item',
      tone: item.tone,
      fields,
      values,
      actions: [...moveActions(index, count), 'remove'],
    });
  });
  return out;
}

/** line `raw` with match groups of `re` replaced, before any trailing `[color]` as the parser reads it */
const rewrite = (
  raw: string,
  re: RegExp,
  subs: Record<number, string> | ((match: RegExpExecArray) => Record<number, string>),
): string | null => replaceGroups(raw, re, subs, (text) => splitTrailingProps(text, onlyColor)[0]);

/** the chart `body` reads as, and how many warnings it reads with */
function reread(body: string[], chart: ChartData): [ChartData, number] {
  let warned = 0;
  return [parseChart(body, { type: chart.type }, () => warned++), warned];
}

const BASELINE = new WeakMap<string[], number>();

/** how many warnings `body` reads with, counted once per body an edit starts from */
function baseline(body: string[], chart: ChartData): number {
  let count = BASELINE.get(body);
  if (count === undefined) {
    count = reread(body, chart)[1];
    BASELINE.set(body, count);
  }
  return count;
}

/**
 * the change from `before` to `body`, with the id of the item now on body
 * line `line`; null when it reads back wrong: another shape, more warnings
 * than `before` had, or `check` failing
 */
function done(
  before: string[],
  body: string[],
  chart: ChartData,
  line?: number,
  check?: (now: ChartData) => boolean,
): PartChange | null {
  const [now, warned] = reread(body, chart);
  if (isSeries(now) !== isSeries(chart) || warned > baseline(before, chart) || (check && !check(now))) {
    return null;
  }
  if (line === undefined) {
    return { body };
  }
  const index = now.items.findIndex((item) => item.line === line);
  return index < 0 ? null : { body, id: itemId(index) };
}

/** a new label not yet in the chart */
const freshLabel = (chart: ChartData, base: string) =>
  freshText(
    chart.items.map((item) => item.label),
    base,
  );

/** rewrite the `axes:` line, carrying each series' values over by axis name */
function setAxes(body: string[], chart: ChartData, value: string | null): PartChange | null {
  if (!titled(chart)) {
    return null;
  }
  const axes = splitList(value ?? '');
  // titles carry no values with them, and may go
  const titles = axesRole(chart) === 'title';
  const at = body.findIndex((text) => AXES_RE.test(text.trim()));
  const first = chart.items[0]?.line ?? body.length;
  const out = [...body];
  const same = (now: ChartData) => isSeries(now) && now.axes.join('\n') === axes.join('\n');
  if (!axes.length) {
    if (!titles) {
      return null;
    }
    if (at >= 0) {
      out.splice(at, 1);
    }
    return done(body, out, chart, undefined, same);
  }
  const line = `axes: ${value!.trim()}`;
  if (at >= 0) {
    out[at] = padOf(body[at]) + line;
  } else {
    out.splice(first, 0, padOf(body[first] ?? '') + line);
  }
  if (titles) {
    return done(body, out, chart, undefined, same);
  }
  const shift = at < 0 ? 1 : 0;
  for (const series of chart.items) {
    // with no axes line before, the values keep their places
    const values = axes.map((axis, index) => {
      const from = at < 0 ? index : chart.axes.indexOf(axis);
      return series.values[from] ?? 0;
    });
    const seriesAt = series.line + (series.line >= first ? shift : 0);
    const next = rewrite(out[seriesAt], SERIES_RE, { 3: values.join(', ') });
    if (next === null) {
      return null;
    }
    out[seriesAt] = next;
  }
  return done(body, out, chart, undefined, same);
}

/** set one field of item `index` */
function setField(body: string[], chart: ChartData, index: number, key: string, raw: string | null): PartChange | null {
  const item = chart.items[index];
  const value = raw?.trim() || null;
  if (key === 'color') {
    const out = [...body];
    out[item.line] = setLineProp(body[item.line], HEAD_RE, 'color', value, onlyColor);
    return done(body, out, chart, item.line);
  }
  if (key === 'text') {
    if (!value) {
      return null;
    }
    const re = 'values' in item ? SERIES_RE : ITEM_RE;
    // the bare label first; quoted when it would read back as something else
    for (const token of [value, quote(value)]) {
      const line = rewrite(body[item.line], re, { 1: token });
      const out = line === null ? null : withLine(body, item.line, line);
      const change = out && done(body, out, chart, item.line, (now) => now.items[index]?.label === value);
      if (change) {
        return change;
      }
    }
    return null;
  }
  if (key === 'values') {
    // a list of samples: numbers only, at least one
    const tokens = (value ?? '').split(',').map((token) => token.trim());
    if (!('values' in item) || !sampled(chart) || !tokens.every((token) => NUM_RE.test(token))) {
      return null;
    }
    const line = rewrite(body[item.line], SERIES_RE, { 3: tokens.join(', ') });
    return line === null ? null : done(body, withLine(body, item.line, line), chart, item.line);
  }
  // a value past the ones a line needs (a scatter point's size) drops when cleared
  const valueSpec = isSeries(chart) ? CHART_TYPES[chart.type].values : undefined;
  const valueIndex = isSeries(chart) ? valueKeys(chart).indexOf(key) : -1;
  const drop = !!valueSpec && !value && valueIndex >= valueSpec.min;
  // range and where `=` works are the parser's to judge
  if (!drop && !(value && (NUM_RE.test(value) || value === '='))) {
    return null;
  }
  let line: string | null;
  if ('values' in item) {
    if (valueIndex < 0 || valueIndex > item.values.length) {
      return null;
    }
    const next = item.values.map(String);
    if (drop) {
      next.length = valueIndex;
    } else {
      next[valueIndex] = value!;
    }
    line = rewrite(body[item.line], SERIES_RE, { 3: next.join(', ') });
  } else if (key === 'value') {
    line = rewrite(body[item.line], ITEM_RE, { 3: value! });
  } else {
    return null;
  }
  return line === null ? null : done(body, withLine(body, item.line, line), chart, item.line);
}

/**
 * item `index`'s line with its values set to `values`, as a drag drops them;
 * only the numbers that changed are rewritten, the rest keep their spelling
 */
export function setValues(body: string[], chart: ChartData, index: number, values: number[]): string[] | null {
  const item = chart.items[index];
  if (!item) {
    return null;
  }
  const line =
    'values' in item
      ? rewrite(body[item.line], SERIES_RE, (match) => ({
          3: match[3]
            .split(',')
            .map((token, valueIndex) =>
              values[valueIndex] === undefined || values[valueIndex] === item.values[valueIndex]
                ? token
                : token.replace(/\S(?:.*\S)?/, String(values[valueIndex])),
            )
            .join(','),
        }))
      : item.total || values[0] === item.value
        ? body[item.line]
        : rewrite(body[item.line], ITEM_RE, { 3: String(values[0]) });
  if (line === null) {
    return null;
  }
  const out = withLine(body, item.line, line);
  return done(body, out, chart, item.line) ? out : null;
}

export function editChart(body: string[], edit: PartEdit, chart: ChartData): PartChange | null {
  if (edit.op === 'add') {
    if (edit.id !== undefined) {
      return null;
    }
    const last =
      chart.items.at(-1)?.line ?? (isSeries(chart) ? body.findIndex((text) => AXES_RE.test(text.trim())) : -1);
    const where = last < 0 ? body.length : last + 1;
    const pad = last < 0 ? '' : padOf(body[last]);
    const info = CHART_TYPES[chart.type];
    const count = info.values?.min ?? ((isSeries(chart) && chart.axes.length) || info.minAxes || 1);
    const values = info.fresh ?? Array.from({ length: count }, () => 0);
    const line = isSeries(chart)
      ? `${freshLabel(chart, `New ${info.part}`)}: ${values.join(', ')}`
      : `${freshLabel(chart, 'New item')}: 10`;
    const out = [...body];
    out.splice(where, 0, pad + line);
    return done(body, out, chart, where);
  }
  if (edit.id === 'axes') {
    return edit.op === 'set' && edit.key === 'axes' ? setAxes(body, chart, edit.value) : null;
  }
  const index = /^i\d+$/.test(edit.id) ? Number(edit.id.slice(1)) - 1 : -1;
  const item = chart.items[index];
  if (!item) {
    return null;
  }
  switch (edit.op) {
    case 'set':
      return setField(body, chart, index, edit.key, edit.value);
    case 'up':
    case 'down': {
      const other = chart.items[edit.op === 'up' ? index - 1 : index + 1];
      if (!other) {
        return null;
      }
      const out = [...body];
      out[item.line] = body[other.line];
      out[other.line] = body[item.line];
      return done(body, out, chart, other.line);
    }
    case 'remove': {
      const out = [...body];
      out.splice(item.line, 1);
      return done(body, out, chart);
    }
  }
}
