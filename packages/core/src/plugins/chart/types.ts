import type { Box, PanelCtx, PanelHandle, Point } from '../../plugin.ts';
import { type Grip, type Label } from './common.ts';

export interface Item {
  label: string;
  value: number;
  tone?: string;
  /** the body line it was read from */
  line: number;
  /** a waterfall `label: =` line: the running total so far */
  total?: boolean;
}

/** a radar series: one value per axis */
export interface Series {
  label: string;
  tone?: string;
  values: number[];
  /** the body line it was read from */
  line: number;
}

/** the chart types that read one `label: number` line per item, unless given several series */
export type PlainType = 'bar' | 'column' | 'line' | 'area' | 'pie' | 'donut' | 'funnel' | 'waterfall' | 'pyramid';
/** the chart types that read an `axes:` line and series lines */
export type SeriesType =
  | 'radar'
  | 'heatmap'
  | 'scatter'
  | 'gauge'
  | 'bullet'
  | 'histogram'
  | 'boxplot'
  | 'bar'
  | 'column'
  | 'line'
  | 'area';

export interface PlainChart {
  type: PlainType;
  items: Item[];
}

/** a chart of series: a radar, a heatmap, a scatter chart, or bars, columns, lines or areas over categories */
export interface SeriesChart {
  type: SeriesType;
  items: Series[];
  /**
   * radar: axis labels, clockwise from the top; heatmap: the columns; scatter:
   * the x and y axis titles (or none); histogram and box plot: the value
   * axis' title (or none); gauge and bullet: none; otherwise the categories
   */
  axes: string[];
}

export type ChartData = PlainChart | SeriesChart;

export type Warn = (line: number, message: string) => void;

export interface Drawer<C extends ChartData, G> {
  /** default: no items */
  isEmpty?(chart: C): boolean;
  geometry(chart: C, ctx: PanelCtx, fs: number, size: Point): G;
  render(chart: C, box: Box, ctx: PanelCtx, geometry: G, label: Label): string;
  /** the handles that drag its values, from the chart's top left corner */
  grips?(chart: C, geometry: G): Grip[];
  /**
   * handles that change how it draws rather than its values, from the chart's
   * top left corner; their offsets stay in the layout block, like `size`,
   * unless they write header props (`editProps`)
   */
  shapers?(chart: C, geometry: G): PanelHandle[];
}

/** what every chart type's geometry carries */
export interface Geometry {
  fs: number;
  w: number;
  h: number;
}

/** what one chart type reads, and what its lines are called */
export interface ChartType {
  /**
   * plain: `label: number` lines; series: an `axes:` line and series lines;
   * xy: series when the body holds an `axes:` line or comma lists, else plain
   */
  reads: 'plain' | 'series' | 'xy';
  /** what the `axes:` line names, for messages */
  axes?: string;
  /** the fewest axes a chart of series needs */
  minAxes?: number;
  /**
   * what a series chart's `axes:` line means: the categories, one value per
   * axis on every series line (the default); titles for the value axes, one
   * per value `values` needs, or one for a list of samples of any length; or
   * nothing, as the chart takes none
   */
  axesRole?: 'categories' | 'title' | 'none';
  /** when a series line's values are not one per axis: their field keys and how many it needs */
  values?: { keys: string[]; min: number };
  /** a new series line's values (default: a zero per value it needs, or per axis) */
  fresh?: number[];
  /** what one series line is to the editor */
  part?: string;
  /** the header props it reads once it holds series (see PROP_WHERE) */
  props?: string[];
  /** whether `label: =` draws the running total */
  totals?: boolean;
  /** its drawer, whatever the body holds */
  draw?: Drawer<any, Geometry>;
  /** an xy type's drawer for one value per item; with series it draws as XY */
  plain?: Drawer<any, Geometry>;
}

/** whether a chart reads series lines over an `axes:` line */
export const isSeries = (chart: ChartData): chart is SeriesChart => 'axes' in chart;
