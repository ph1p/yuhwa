import { xyGeometry, xyGrips, renderXy } from './xy.ts';
import { FUNNEL, PYRAMID, WATERFALL } from './steps.ts';
import { heatmapGeometry, renderHeatmap } from './heatmap.ts';
import { renderScatter, scatterGeometry, scatterGrips } from './scatter.ts';
import { BULLET, GAUGE } from './gauge.ts';
import { BOXPLOT, HISTOGRAM } from './spread.ts';
import { BAR, COLUMN, PIE, RADAR } from './plain.ts';
import { isSeries } from './types.ts';
import type { ChartData, ChartType, Drawer, Geometry, PlainType, SeriesChart, SeriesType } from './types.ts';

const XY: Drawer<SeriesChart, ReturnType<typeof xyGeometry>> = {
  isEmpty: (chart) => !chart.items.length || !chart.axes.length,
  geometry: xyGeometry,
  render: renderXy,
  grips: xyGrips,
};

const HEATMAP: Drawer<SeriesChart, ReturnType<typeof heatmapGeometry>> = {
  isEmpty: (chart) => !chart.items.length || !chart.axes.length,
  geometry: heatmapGeometry,
  render: renderHeatmap,
};

const SCATTER: Drawer<SeriesChart, ReturnType<typeof scatterGeometry>> = {
  geometry: scatterGeometry,
  render: renderScatter,
  grips: scatterGrips,
};

const PIE_TYPE: ChartType = { reads: 'plain', draw: PIE };
/** a value with an optional target, and no axes: gauges and bullets */
const TARGETED: ChartType = { reads: 'series', axesRole: 'none', values: { keys: ['value', 'target'], min: 1 } };
/** a list of samples per line, its axis titled by the `axes:` line; a new one counts up, so it has a spread to draw */
const SAMPLES: ChartType = { reads: 'series', axesRole: 'title', part: 'series', fresh: [1, 2, 3] };
const XY_TYPE: ChartType = {
  reads: 'xy',
  axes: 'categories',
  minAxes: 1,
  part: 'series',
  props: ['min', 'max', 'ticks', 'legend', 'stack'],
};

export const CHART_TYPES: Record<PlainType | SeriesType, ChartType> = {
  bar: { ...XY_TYPE, plain: BAR },
  column: { ...XY_TYPE, plain: COLUMN },
  line: { ...XY_TYPE, props: ['min', 'max', 'ticks', 'legend'], plain: COLUMN },
  area: { ...XY_TYPE, plain: COLUMN },
  pie: PIE_TYPE,
  donut: PIE_TYPE,
  funnel: { reads: 'plain', draw: FUNNEL },
  waterfall: { reads: 'plain', totals: true, draw: WATERFALL },
  radar: {
    reads: 'series',
    axes: 'axes',
    minAxes: 3,
    part: 'series',
    props: ['min', 'max', 'ticks', 'grid', 'legend'],
    draw: RADAR,
  },
  heatmap: { reads: 'series', axes: 'columns', minAxes: 1, part: 'row', props: ['min', 'max'], draw: HEATMAP },
  scatter: {
    reads: 'series',
    axesRole: 'title',
    part: 'point',
    values: { keys: ['x', 'y', 'size'], min: 2 },
    props: ['ticks'],
    draw: SCATTER,
  },
  gauge: { ...TARGETED, part: 'gauge', props: ['min', 'max'], draw: GAUGE },
  bullet: { ...TARGETED, part: 'measure', props: ['min', 'max', 'ticks'], draw: BULLET },
  histogram: { ...SAMPLES, props: ['min', 'max', 'ticks', 'legend', 'bins'], draw: HISTOGRAM },
  boxplot: { ...SAMPLES, props: ['min', 'max', 'ticks'], draw: BOXPLOT },
  pyramid: { reads: 'plain', draw: PYRAMID },
};
export const TYPES = Object.keys(CHART_TYPES) as (PlainType | SeriesType)[];

/** a chart type as messages name it */
const typeName = (type: string) => (type === 'boxplot' ? 'box plot' : type);

/** `a`, `a and b`, `a, b and c` */
const andList = (words: string[]) =>
  words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : (words[0] ?? '');

/**
 * the chart types that read header prop `key`, but those in `skip`, as
 * messages name them: `type: radar` for one, else `radar, histogram and
 * multi-series charts`
 */
function readers(key: string, skip: string[] = []) {
  const types = TYPES.filter((type) => CHART_TYPES[type].props?.includes(key) && !skip.includes(type));
  const own = types.filter((type) => CHART_TYPES[type].reads === 'series').map(typeName);
  const xy = types.filter((type) => CHART_TYPES[type].reads === 'xy');
  if (!xy.length) {
    return own.length === 1 ? `type: ${own[0]}` : andList(own);
  }
  // bar, column, line and area charts read these only once they hold series
  const every = xy.length === TYPES.filter((type) => CHART_TYPES[type].reads === 'xy').length;
  return andList([...own, `multi-series ${every ? '' : `${andList(xy)} `}charts`]);
}

/** where each header prop that only some types read applies, for messages */
const PROP_WHERE: Record<string, string> = Object.fromEntries(
  [...new Set(TYPES.flatMap((type) => CHART_TYPES[type].props ?? []))].map((key) => [key, readers(key)]),
);

/** the types that read header prop `key`, as its help starts */
export const helpWhere = (key: string, skip?: string[]): string => readers(key, skip).replace(/^type: /, '');

export function kindOf(chart: ChartData): Drawer<ChartData, Geometry> {
  const info = CHART_TYPES[chart.type];
  return info.draw ?? (isSeries(chart) ? XY : info.plain!);
}

/** whether `chart` has nothing to draw */
export const isEmpty = (chart: ChartData): boolean => kindOf(chart).isEmpty?.(chart) ?? !chart.items.length;

/** whether `chart` reads header prop `key` (one of PROP_WHERE's) */
export function readsProp(chart: ChartData, key: string): boolean {
  return isSeries(chart) && !!CHART_TYPES[chart.type].props?.includes(key);
}

/** where header prop `key` applies, when it does nothing on `chart` */
export function applies(chart: ChartData, key: string): string | undefined {
  return Object.hasOwn(PROP_WHERE, key) && !readsProp(chart, key) ? PROP_WHERE[key] : undefined;
}
