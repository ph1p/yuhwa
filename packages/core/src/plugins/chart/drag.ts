import type { Box, PanelCtx, PanelHandle, Point } from '../../plugin.ts';
import { perPass } from '../../plugin.ts';
import type { Grip } from './common.ts';
import { kindOf, CHART_TYPES } from './registry.ts';
import { setValues } from '../chart-edit.ts';
import { isSeries } from './types.ts';
import type { ChartData, Geometry } from './types.ts';

export const sized = (chart: ChartData, ctx: PanelCtx): Geometry =>
  kindOf(chart).geometry(chart, ctx, ctx.fs * 0.88, ctx.offsets.size ?? { x: 0, y: 0 });

/** the chart's geometry with the values as written, which the value handles start from */
export const written: (chart: ChartData, ctx: PanelCtx) => Geometry = perPass(sized);

/** the chart's value handles */
export const gripsOf = (chart: ChartData, ctx: PanelCtx): Grip[] =>
  kindOf(chart).grips?.(chart, written(chart, ctx)) ?? [];

/** a one-axis handle's offset, a distance along its axis, as a point */
const screen = (axis: Grip['axis'], offset: Point): Point =>
  axis === 'xy' ? offset : axis === 'x' ? { x: offset.x, y: 0 } : { x: 0, y: offset.x };

/** `value` rounded to about the size of `per`, the value one pixel is worth */
function snapTo(value: number, per: number) {
  const decimals = Math.min(4, Math.max(0, Math.floor(-Math.log10(per || 1))));
  return Number(value.toFixed(decimals));
}

/** how many decimals `value` is written with */
const places = (value: number) => Math.min(10, String(value).split('.')[1]?.length ?? 0);

/** `value` moved by `step`, written with as many decimals as either */
const shifted = (value: number, step: number) => Number((value + step).toFixed(Math.max(places(value), places(step))));

/** an item's values after its handle `grip` moved by `offset`; only the values the move changes differ */
function dragValues(values: number[], grip: Grip, offset: Point) {
  const point = screen(grip.axis, offset);
  const out = [...values];
  for (const move of grip.moves) {
    const delta = point.x * move.ax + point.y * move.ay;
    if (delta && out[move.j] !== undefined) {
      const per = Math.hypot(move.ax, move.ay);
      out[move.j] = grip.shift
        ? shifted(out[move.j], snapTo(delta, per))
        : snapTo(Math.max(move.min ?? -Infinity, out[move.j] + delta), per);
    }
  }
  return out;
}

/** an item's values: a series' list, or a plain item's one */
const valuesOf = (item: ChartData['items'][number]) => ('values' in item ? item.values : [item.value]);

/** the chart as the editor previews it: each dragged handle's values moved */
export const shown: (chart: ChartData, ctx: PanelCtx) => ChartData = perPass((chart: ChartData, ctx: PanelCtx) => {
  const moved = gripsOf(chart, ctx).filter((grip) => ctx.offsets[grip.part]);
  if (!moved.length) {
    return chart;
  }
  const items: ChartData['items'][number][] = chart.items.map((item) => ({ ...item }));
  for (const grip of moved) {
    const item = items[grip.k];
    const values = dragValues(valuesOf(item), grip, ctx.offsets[grip.part]);
    Object.assign(item, 'values' in item ? { values } : { value: values[0] });
  }
  return { ...chart, items } as ChartData;
});

/** the geometry of the chart as shown */
const drawn: (chart: ChartData, ctx: PanelCtx) => Geometry = perPass(sized);
export const geometryOf = (chart: ChartData, ctx: PanelCtx): Geometry => {
  const preview = shown(chart, ctx);
  return preview === chart ? written(chart, ctx) : drawn(preview, ctx);
};

/** the handle of one value grip: where its value is now, and the line it writes when dropped */
export function gripHandle(chart: ChartData, box: Box, ctx: PanelCtx, grip: Grip): PanelHandle {
  const item = chart.items[grip.k];
  const offset = screen(grip.axis, ctx.offsets[grip.part] ?? { x: 0, y: 0 });
  const valueIndex = grip.moves.length === 1 && !grip.shift ? grip.moves[0].j : -1;
  const name =
    isSeries(chart) && valueIndex >= 0
      ? chart.axes[valueIndex] || (valueIndex > 0 && CHART_TYPES[chart.type].values?.keys[valueIndex])
      : '';
  const what = name ? `${item.label}, ${name}` : item.label;
  return {
    part: grip.part,
    x: box.x + grip.x + offset.x,
    y: box.y + grip.y + offset.y,
    ...(grip.axis === 'xy' ? {} : { axis: grip.axis }),
    title: `${grip.axis === 'xy' || grip.shift ? 'move' : 'set'} ${what}`,
    editPosition: (body, dragged) => setValues(body, chart, grip.k, dragValues(valuesOf(item), grip, dragged)),
  };
}
