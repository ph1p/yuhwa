/**
 * Charts as a panel:
 *
 *   chart traffic "Traffic by region" {
 *     type: donut
 *     unit: %
 *     EU: 46
 *     US [green]: 31
 *     APAC: 23
 *   }
 *
 * Types: bar (default, horizontal), column, line, area, pie, donut, funnel,
 * waterfall, pyramid, radar, heatmap, scatter, gauge, bullet, histogram,
 * boxplot. `label [color]: value` per line. Pie, donut, funnel and pyramid
 * slices cycle through tones unless given one. A waterfall adds each value to
 * a running total, and `label: =` draws that total. Gauges and bullets take
 * `label: value` or `label: value, target`; histograms and box plots take a
 * list of samples per line, `label: 12, 15, 9, 31`.
 *
 * Bar, column, line and area charts take several series the way a radar
 * does (below): an `axes:` line names the categories. `stack` piles the
 * series of a bar, column or area chart on top of each other. A heatmap
 * reads the same lines as rows of cells, and a scatter chart takes `label:
 * x, y` or `label: x, y, size` per point, with `axes: X, Y` naming its axes.
 *
 * A radar chart compares several series over several axes:
 *
 *   chart skills "Skills" {
 *     type: radar
 *     max: 5
 *     axes: Speed, Power, Range, Control
 *     Alice [blue]: 4, 3, 5, 2
 *     Bob: 2, 5, 3, 4
 *   }
 *
 * `axes:` names the spokes clockwise from the top, and each series line gives
 * one value per axis. Header props `min`, `max` (default: the data rounded
 * up), `ticks` (rings, default 5), `grid: circle | polygon` and `legend:
 * right | bottom | none`.
 *
 * Draggable parts: the bottom right corner (`layout { traffic size by 80 40 }`)
 * makes the plot wider and taller. Every value but a pie's, a donut's, a
 * heatmap's or a waterfall total's has a handle too: `i2` for the second item
 * or point, `i2v3` for the third value of the second series. Dropped, it
 * writes the new value into the item's line.
 */
import type { YuhwaPlugin, PanelCtx, PanelEditing, PanelKind, Box } from '../plugin.ts';
import { chartParts, editChart } from './chart-edit.ts';
import { labeler, LEGENDS } from './chart/common.ts';
import { geometryOf, gripHandle, gripsOf, shown } from './chart/drag.ts';
import { GRIDS } from './chart/plain.ts';
import { parseChart } from './chart/parse.ts';
import { applies, helpWhere, isEmpty, kindOf, TYPES } from './chart/registry.ts';
import { chartText } from './chart/text.ts';
import type { ChartData } from './chart/types.ts';

export type { ChartData, ChartType, Drawer, Geometry, Item, PlainChart, Series, SeriesChart } from './chart/types.ts';
export { isSeries } from './chart/types.ts';
export { AXES_RE, HEAD_RE, ITEM_RE, MAX_VALUE, NUM_RE, parseChart, SERIES_RE } from './chart/parse.ts';
export { CHART_TYPES, readsProp } from './chart/registry.ts';

function renderChart(chart: ChartData, box: Box, ctx: PanelCtx) {
  if (isEmpty(chart)) {
    return '';
  }
  const geometry = geometryOf(chart, ctx);
  return kindOf(chart).render(shown(chart, ctx), box, ctx, geometry, labeler(ctx.theme, geometry.fs));
}

const CHART_EXAMPLE = `chart sales "Sales by region" {
  type: column
  unit: k
  legend: right

  axes: Q1, Q2, Q3, Q4
  North [#3b82f6]: 12, 15, 18, 21
  South: 8, 9, 14, 11
}`;

export const chartKind: PanelKind<ChartData> = {
  name: 'chart',
  title: 'Chart',
  description: 'Bar, line, pie, donut or radar chart from labeled values.',
  aliases: { pie: 'type: pie', donut: 'type: donut', bar: '', line: 'type: line', xychart: '' },
  guide:
    "`label [color]: number` per line; `unit` is appended to values. `type: radar` takes `axes: a, b, c` and one `series [color]: 1, 2, 3` line per series, a value per axis; `min`, `max`, `ticks`, `grid` and `legend` shape it. Bar, column, line and area charts read series the same way, side by side or piled up with `stack`. `type: heatmap` reads rows of cells under `axes:` columns; `type: scatter` takes `point: x, y` or `point: x, y, size` and an optional `axes: X, Y`. `type: funnel` narrows stage by stage; `type: pyramid` stacks levels from the top, each as tall as its share; `type: waterfall` adds each value to a running total, and `label: =` draws the total so far. `type: gauge` (a dial each) and `type: bullet` (a bar on bands each) take `label: value` or `label: value, target` on a `min`..`max` scale. `type: histogram` counts each line's samples, `label: 12, 15, 9, 31`, into `bins`; `type: boxplot` draws each line's samples as a box (quartiles), whiskers and outliers.",
  layoutParts:
    "`size DX DY` grows the plot; `i2 D` (one axis) or `i2 DX DY` (a scatter point) and `i2v3 D` (a series value) drag a value, written into its line when dropped (a box plot's `i2` moves all its samples); `bins D` widens a histogram's bins",
  syntax: `chart id "Title" { type: ${TYPES.join('|')}; unit: %; label: 42 }`,
  parse: parseChart,
  example: CHART_EXAMPLE,
  text: chartText,
  measure(chart, ctx) {
    if (isEmpty(chart)) {
      return { w: 0, h: 0 };
    }
    const geometry = geometryOf(chart, ctx);
    return { w: geometry.w, h: geometry.h };
  },
  render: renderChart,
  applies,
  options: {
    type: [...TYPES],
    unit: 'text',
    min: 'number',
    max: 'number',
    ticks: 'number',
    grid: [...GRIDS],
    legend: [...LEGENDS],
    stack: 'flag',
    bins: 'number',
  },
  help: {
    type: 'the kind of chart',
    unit: 'appended to every value; a currency sign ($, €, £) goes in front',
    min: `${helpWhere('min')}: the low end of the scale (radar: the value at the centre)`,
    max: `${helpWhere('max')}: the high end of the scale (default: the data, rounded up)`,
    ticks: `radar: how many grid rings (default 5); ${helpWhere('ticks', ['radar'])}: about how many axis steps (default 5)`,
    grid: `${helpWhere('grid')}: circle or polygon rings`,
    legend: `${helpWhere('legend')}: where the series legend goes`,
    bins: `${helpWhere('bins')}: about how many bars the samples are counted into (default: from the sample count)`,
    stack: `${helpWhere('stack')}: pile the series on top of each other`,
  },
};

/** The editor's half of {@link chartKind}: drag handles and part edits. */
export const chartEditing: PanelEditing<ChartData> = {
  parts: chartParts,
  editPart: editChart,
  adds: 'item',
  handles(chart, box, ctx) {
    if (isEmpty(chart)) {
      return [];
    }
    const geometry = geometryOf(chart, ctx);
    const shapers = kindOf(chart).shapers?.(chart, geometry) ?? [];
    return [
      ...gripsOf(chart, ctx).map((grip) => gripHandle(chart, box, ctx, grip)),
      ...shapers.map((handle) => ({ ...handle, x: box.x + handle.x, y: box.y + handle.y })),
      { part: 'size', x: box.x + geometry.w, y: box.y + geometry.h, title: 'resize chart' },
    ];
  },
};

export const chart: YuhwaPlugin = {
  name: 'chart',
  description: 'Adds the chart panel with bar, line, pie, donut and radar types.',
  panels: [chartKind],
};
