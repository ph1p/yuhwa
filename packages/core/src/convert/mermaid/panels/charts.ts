/** Mermaid pie, xychart and quadrantChart to yuhwa chart and quadrant panels. */
import { type Converter, type Ctx, type Line, oneLine, panel, panelId, quoteIf, splitList, titleOf } from '../util.ts';
import { attrs, chartLabel, readStatements, type TitleState } from './common.ts';

const PIE_SLICE_RE = /^("[^"]*"|'[^']*'|[^:]+?)\s*:\s*(-?\d+(?:\.\d+)?)\s*$/;

export const pie: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const headerTitle = ctx.header.replace(/\bshowData\b/, '').trim();
  if (headerTitle) {
    state.title = titleOf(headerTitle) ?? state.title;
  }
  const body: string[] = [];
  readStatements(lines, ctx, state, (statement) => {
    if (statement.text === 'showData') {
      return true;
    }
    const slice = statement.text.match(PIE_SLICE_RE);
    if (slice) {
      body.push(`${chartLabel(oneLine(slice[1]))}: ${slice[2]}`);
    }
    return !!slice;
  });
  return panel('chart', panelId(state.title, 'pie'), state.title, ['type: pie'], body);
};

const X_AXIS_RE = /^x-axis\b\s*(?:"[^"]*"|[^\s[]+)?\s*(.*)$/;
const SERIES_RE = /^(bar|line)\b\s*(?:"([^"]*)")?\s*(\[.*\])\s*$/;

interface Series {
  type: 'bar' | 'line';
  name?: string;
  values: string[];
  line: number;
}

const axisLabel = (label: string) => quoteIf(label, /[,[\]:"]/);

/**
 * Series of one type become one multi-series chart under an `axes:` line;
 * a mix of bars and lines becomes one chart per series, since a yuhwa
 * chart has a single type.
 */
function seriesCharts(series: Series[], categories: string[], horizontal: boolean, title?: string): string[] {
  const base = panelId(title, 'xy');
  if (!series.length) {
    return panel('chart', base, title, ['type: column'], []);
  }
  const typeOf = (entry: Series) => (entry.type === 'line' ? 'line' : horizontal ? 'bar' : 'column');
  const category = (i: number) => categories[i] ?? String(i + 1);
  if (series.length > 1 && series.every((entry) => entry.type === series[0].type)) {
    const count = Math.max(...series.map((entry) => entry.values.length));
    const body = [`axes: ${Array.from({ length: count }, (_, i) => axisLabel(category(i))).join(', ')}`];
    series.forEach((entry, index) => {
      const values = Array.from({ length: count }, (_, i) => entry.values[i] ?? '0');
      body.push(`${chartLabel(entry.name || `Series ${index + 1}`)}: ${values.join(', ')}`);
    });
    return panel('chart', base, title, [`type: ${typeOf(series[0])}`], body);
  }
  const out: string[] = [];
  series.forEach((entry, index) => {
    const body = entry.values.map((value, i) => `${chartLabel(category(i))}: ${value}`);
    if (index) {
      out.push('');
    }
    out.push(...panel('chart', index ? `${base}${index + 1}` : base, title, [`type: ${typeOf(entry)}`], body));
  });
  return out;
}

export const xychart: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  let categories: string[] = [];
  const series: Series[] = [];
  readStatements(lines, ctx, state, (statement) => {
    const xAxis = statement.text.match(X_AXIS_RE);
    if (xAxis) {
      const rest = xAxis[1].trim();
      if (rest.startsWith('[')) {
        categories = splitList(rest).map((category) => oneLine(category));
      } else {
        ctx.warnOnce('xrange', statement.line, 'a numeric x-axis range becomes 1, 2, 3, …');
      }
      return true;
    }
    if (/^y-axis\b/.test(statement.text)) {
      ctx.warnOnce('yaxis', statement.line, 'the y-axis title and range are skipped; the chart scales to the data');
      return true;
    }
    const match = statement.text.match(SERIES_RE);
    if (match) {
      series.push({
        type: match[1] as Series['type'],
        name: match[2],
        values: splitList(match[3]),
        line: statement.line,
      });
    }
    return !!match;
  });
  const mixed = series.find((entry) => entry.type !== series[0].type);
  if (mixed) {
    ctx.warn(mixed.line, 'bars and lines become separate charts; a yuhwa chart has one type');
  }
  return seriesCharts(series, categories, /\bhorizontal\b/.test(ctx.header), state.title);
};

const QUADRANT_AXIS_RE = /^([xy])-axis\s+(.*)$/;
const QUADRANT_LABEL_RE = /^quadrant-([1-4])\s+(.*)$/;
const QUADRANT_POINT_RE = /^(.+?)(?::::[\w-]+)?\s*:\s*\[\s*([\d.]+)\s*,\s*([\d.]+)\s*\]\s*(.*)$/;
const HEX_COLOR_RE = /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i;

/** `name [#color] at x y`; radius, stroke and classes are skipped */
function quadrantPoint(statement: Line, match: RegExpMatchArray, ctx: Ctx): string {
  const [, name, x, y, style] = match;
  const pointAttrs = attrs(style.replace(/,/g, ' '));
  if (/:::/.test(statement.text)) {
    ctx.warnOnce('qclass', statement.line, 'quadrant point classes are skipped');
  }
  if (pointAttrs.radius || pointAttrs['stroke-color'] || pointAttrs['stroke-width']) {
    ctx.warnOnce('qstyle', statement.line, 'point radius and stroke are skipped');
  }
  const color = pointAttrs.color && HEX_COLOR_RE.test(pointAttrs.color) ? ` [${pointAttrs.color}]` : '';
  return `${oneLine(name)}${color} at ${x} ${y}`;
}

export const quadrant: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const body: string[] = [];
  readStatements(lines, ctx, state, (statement) => {
    const text = statement.text;
    let match: RegExpMatchArray | null;
    if ((match = text.match(QUADRANT_AXIS_RE))) {
      const [low, high] = match[2].split(/\s*-->\s*/).map((end) => oneLine(end));
      body.push(`${match[1]}-axis: ${low}${high ? `, ${high}` : ''}`);
    } else if ((match = text.match(QUADRANT_LABEL_RE))) {
      body.push(`q${match[1]}: ${oneLine(match[2])}`);
    } else if (/^classDef\b/.test(text)) {
      ctx.warnOnce('qclass', statement.line, 'quadrant point classes are skipped');
    } else if ((match = text.match(QUADRANT_POINT_RE))) {
      body.push(quadrantPoint(statement, match, ctx));
    } else {
      return false;
    }
    return true;
  });
  return panel('quadrant', panelId(state.title, 'matrix'), state.title, [], body);
};
