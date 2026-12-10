/** Mermaid pie, xychart and quadrantChart to yuhwa chart and quadrant panels. */
import { type Converter, type Ctx, type Line, oneLine, panel, panelId, quoteIf, splitList, titleOf } from '../util.ts';
import { attrs, chartLabel, readStatements, type TitleState } from './common.ts';

// ---------------------------------------------------------------- pie

const PIE_SLICE_RE = /^("[^"]*"|'[^']*'|[^:]+?)\s*:\s*(-?\d+(?:\.\d+)?)\s*$/;

export const pie: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const headerTitle = ctx.header.replace(/\bshowData\b/, '').trim();
  if (headerTitle) {
    state.title = titleOf(headerTitle) ?? state.title;
  }
  const body: string[] = [];
  readStatements(lines, ctx, state, (l) => {
    if (l.text === 'showData') {
      return true;
    }
    const m = l.text.match(PIE_SLICE_RE);
    if (m) {
      body.push(`${chartLabel(oneLine(m[1]))}: ${m[2]}`);
    }
    return !!m;
  });
  return panel('chart', panelId(state.title, 'pie'), state.title, ['type: pie'], body);
};

// ---------------------------------------------------------------- xychart

const X_AXIS_RE = /^x-axis\b\s*(?:"[^"]*"|[^\s[]+)?\s*(.*)$/;
const SERIES_RE = /^(bar|line)\b\s*(?:"([^"]*)")?\s*(\[.*\])\s*$/;

interface Series {
  type: 'bar' | 'line';
  name?: string;
  values: string[];
  line: number;
}

const axisLabel = (s: string): string => quoteIf(s, /[,[\]:"]/);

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
  const typeOf = (s: Series) => (s.type === 'line' ? 'line' : horizontal ? 'bar' : 'column');
  const category = (i: number) => categories[i] ?? String(i + 1);
  if (series.length > 1 && series.every((s) => s.type === series[0].type)) {
    const n = Math.max(...series.map((s) => s.values.length));
    const body = [`axes: ${Array.from({ length: n }, (_, i) => axisLabel(category(i))).join(', ')}`];
    series.forEach((s, k) => {
      const values = Array.from({ length: n }, (_, i) => s.values[i] ?? '0');
      body.push(`${chartLabel(s.name || `Series ${k + 1}`)}: ${values.join(', ')}`);
    });
    return panel('chart', base, title, [`type: ${typeOf(series[0])}`], body);
  }
  const out: string[] = [];
  series.forEach((s, k) => {
    const body = s.values.map((v, i) => `${chartLabel(category(i))}: ${v}`);
    if (k) {
      out.push('');
    }
    out.push(...panel('chart', k ? `${base}${k + 1}` : base, title, [`type: ${typeOf(s)}`], body));
  });
  return out;
}

export const xychart: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  let categories: string[] = [];
  const series: Series[] = [];
  readStatements(lines, ctx, state, (l) => {
    const xAxis = l.text.match(X_AXIS_RE);
    if (xAxis) {
      const rest = xAxis[1].trim();
      if (rest.startsWith('[')) {
        categories = splitList(rest).map((c) => oneLine(c));
      } else {
        ctx.warnOnce('xrange', l.line, 'a numeric x-axis range becomes 1, 2, 3, …');
      }
      return true;
    }
    if (/^y-axis\b/.test(l.text)) {
      ctx.warnOnce('yaxis', l.line, 'the y-axis title and range are skipped; the chart scales to the data');
      return true;
    }
    const s = l.text.match(SERIES_RE);
    if (s) {
      series.push({ type: s[1] as Series['type'], name: s[2], values: splitList(s[3]), line: l.line });
    }
    return !!s;
  });
  const mixed = series.find((s) => s.type !== series[0].type);
  if (mixed) {
    ctx.warn(mixed.line, 'bars and lines become separate charts; a yuhwa chart has one type');
  }
  return seriesCharts(series, categories, /\bhorizontal\b/.test(ctx.header), state.title);
};

// ---------------------------------------------------------------- quadrant

const QUADRANT_AXIS_RE = /^([xy])-axis\s+(.*)$/;
const QUADRANT_LABEL_RE = /^quadrant-([1-4])\s+(.*)$/;
const QUADRANT_POINT_RE = /^(.+?)(?::::[\w-]+)?\s*:\s*\[\s*([\d.]+)\s*,\s*([\d.]+)\s*\]\s*(.*)$/;
const HEX_COLOR_RE = /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i;

/** `name [#color] at x y`; radius, stroke and classes are skipped */
function quadrantPoint(l: Line, m: RegExpMatchArray, ctx: Ctx): string {
  const [, name, x, y, style] = m;
  const a = attrs(style.replace(/,/g, ' '));
  if (/:::/.test(l.text)) {
    ctx.warnOnce('qclass', l.line, 'quadrant point classes are skipped');
  }
  if (a.radius || a['stroke-color'] || a['stroke-width']) {
    ctx.warnOnce('qstyle', l.line, 'point radius and stroke are skipped');
  }
  const color = a.color && HEX_COLOR_RE.test(a.color) ? ` [${a.color}]` : '';
  return `${oneLine(name)}${color} at ${x} ${y}`;
}

export const quadrant: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const body: string[] = [];
  readStatements(lines, ctx, state, (l) => {
    const t = l.text;
    let m: RegExpMatchArray | null;
    if ((m = t.match(QUADRANT_AXIS_RE))) {
      const [low, high] = m[2].split(/\s*-->\s*/).map((s) => oneLine(s));
      body.push(`${m[1]}-axis: ${low}${high ? `, ${high}` : ''}`);
    } else if ((m = t.match(QUADRANT_LABEL_RE))) {
      body.push(`q${m[1]}: ${oneLine(m[2])}`);
    } else if (/^classDef\b/.test(t)) {
      ctx.warnOnce('qclass', l.line, 'quadrant point classes are skipped');
    } else if ((m = t.match(QUADRANT_POINT_RE))) {
      body.push(quadrantPoint(l, m, ctx));
    } else {
      return false;
    }
    return true;
  });
  return panel('quadrant', panelId(state.title, 'matrix'), state.title, [], body);
};
