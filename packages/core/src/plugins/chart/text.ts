/** Text form of a chart, for `yuhwa render --format text|ascii`. */
import { plainText } from '../../plugin.ts';
import { formatNumber, maxOf } from '../shared.ts';
import type { ChartData, Item, Series } from '../chart.ts';
import { boxStats } from './spread.ts';

const BAR_WIDTH = 20;

const num = (value: number) => formatNumber(value);

function glyphs(ascii: boolean) {
  return ascii
    ? { bar: '#', dot: '*', arrow: '->', cell: ['.', ':', 'o', 'O', '@'] }
    : { bar: '█', dot: '●', arrow: '→', cell: ['░', '▒', '▓', '█', '█'] };
}

function bar(value: number, max: number, glyph: string) {
  const length = max > 0 ? Math.round((Math.abs(value) / max) * BAR_WIDTH) : 0;
  return glyph.repeat(Math.max(value ? 1 : 0, length)).padEnd(BAR_WIDTH);
}

function columns(rows: string[][]) {
  const widths =
    rows[0]?.map((_, column) =>
      maxOf(
        rows.map((row) => row[column]?.length ?? 0),
        0,
      ),
    ) ?? [];
  return rows.map((row) =>
    row
      .map((cell, column) => (column === row.length - 1 ? cell : cell.padEnd(widths[column])))
      .join('  ')
      .trimEnd(),
  );
}

function percent(value: number, total: number) {
  return `${total ? Math.round((value / total) * 100) : 0}%`;
}

function plainRows(chart: { type: string; items: Item[] }, glyph: ReturnType<typeof glyphs>) {
  const { type, items } = chart;
  const max = maxOf(
    items.map((item) => Math.abs(item.value)),
    0,
  );
  const sum = items.reduce((acc, item) => acc + item.value, 0);
  const first = items[0]?.value ?? 0;
  if (type === 'waterfall') {
    let run = 0;
    return columns(
      items.map((item) => {
        run = item.total ? item.value : run + item.value;
        const change = item.total ? '=' : `${item.value >= 0 ? '+' : ''}${num(item.value)}`;
        return [plainText(item.label), change, `${glyph.arrow} ${num(run)}`];
      }),
    );
  }
  return columns(
    items.map((item) => {
      const row = [plainText(item.label), bar(item.value, max, glyph.bar), num(item.value)];
      if (type === 'pie' || type === 'donut' || type === 'pyramid') {
        row.push(percent(item.value, sum));
      } else if (type === 'funnel') {
        row.push(percent(item.value, first));
      }
      return row;
    }),
  );
}

function seriesRows(items: Series[], axes: string[], glyph: ReturnType<typeof glyphs>) {
  const max = maxOf(
    items.flatMap((item) => item.values.map(Math.abs)),
    0,
  );
  return items.flatMap((item) => [
    plainText(item.label),
    ...columns(
      item.values.map((value, index) => [
        `  ${plainText(axes[index] ?? String(index + 1))}`,
        bar(value, max, glyph.bar),
        num(value),
      ]),
    ),
  ]);
}

function heatmapRows(items: Series[], axes: string[], glyph: ReturnType<typeof glyphs>) {
  const all = items.flatMap((item) => item.values);
  const low = Math.min(...all);
  const span = Math.max(...all) - low || 1;
  const shade = (value: number) =>
    glyph.cell[Math.min(glyph.cell.length - 1, Math.floor(((value - low) / span) * glyph.cell.length))];
  return columns([
    ['', ...axes.map(plainText)],
    ...items.map((item) => [plainText(item.label), ...item.values.map((value) => `${shade(value)} ${num(value)}`)]),
  ]);
}

function samplesRows(chart: { type: string; items: Series[] }) {
  return columns(
    chart.items.map((item) => {
      const stats = boxStats(item.values);
      const count = `n=${item.values.length}`;
      if (!stats) {
        return [plainText(item.label), count];
      }
      if (chart.type === 'boxplot') {
        const outliers = stats.outliers.length ? `outliers ${stats.outliers.map(num).join(', ')}` : '';
        return [
          plainText(item.label),
          count,
          `${num(stats.lo)} | ${num(stats.q1)} [${num(stats.median)}] ${num(stats.q3)} | ${num(stats.hi)}`,
          outliers,
        ];
      }
      const sorted = [...item.values].sort((left, right) => left - right);
      return [
        plainText(item.label),
        count,
        `${num(sorted[0])} .. ${num(sorted[sorted.length - 1])}`,
        item.values.map(num).join(', '),
      ];
    }),
  );
}

export function chartText(chart: ChartData, opts: { ascii: boolean }): string[] {
  const glyph = glyphs(opts.ascii);
  if (!('axes' in chart)) {
    return [chart.type, ...plainRows(chart, glyph)];
  }
  const { type, items, axes } = chart;
  if (type === 'heatmap') {
    return [type, ...heatmapRows(items, axes, glyph)];
  }
  if (type === 'scatter') {
    const keys = ['x', 'y', 'size'];
    const titles = axes.length ? `  x: ${plainText(axes[0])}  y: ${plainText(axes[1] ?? '')}` : '';
    return [
      `scatter${titles}`,
      ...columns(
        items.map((item) => [
          `${glyph.dot} ${plainText(item.label)}`,
          item.values.map((value, index) => `${keys[index]} ${num(value)}`).join('  '),
        ]),
      ),
    ];
  }
  if (type === 'gauge' || type === 'bullet') {
    return [
      type,
      ...columns(
        items.map((item) => [
          plainText(item.label),
          num(item.values[0] ?? 0),
          item.values.length > 1 ? `target ${num(item.values[1])}` : '',
        ]),
      ),
    ];
  }
  if (type === 'histogram' || type === 'boxplot') {
    return [type, ...samplesRows({ type, items })];
  }
  return [type, ...seriesRows(items, axes, glyph)];
}
