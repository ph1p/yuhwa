import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, parse, render, renderText, writePanelDrag } from '../src/index.ts';
import { chartEditing, chartKind } from '../src/plugins/chart.ts';
import { charts } from '../src/plugins/charts.ts';
import { approxMeasure } from '../src/core/measure.ts';
import { getTheme, seriesTone } from '../src/core/theme.ts';
import type { PanelCtx, RowPaint } from '../src/core/plugin.ts';
import { panelHandles } from '../src/core/edit/editing.ts';

const noNaN = (svg: string) => assert.ok(!/NaN|Infinity/.test(svg), 'svg has NaN or Infinity');

const ctxOf = (offsets: PanelCtx['offsets'] = {}): PanelCtx => ({
  theme: getTheme('paper'),
  measure: approxMeasure,
  fs: 14,
  props: {},
  offsets,
  series: (k, tone) => seriesTone(getTheme('paper'), k, tone),
});

const BAR = `chart c "Traffic" {
  type: donut
  unit: %
  EU: 46
  // a comment stays
  US [green]: 31
  APAC: 23 [blue]
}
`;

const RADAR = `chart r {
  type: radar
  max: 5
  axes: Speed, Power, Range
  Alice [blue]: 4, 3, 5
  Bob: 2, 5, 3
}
`;

const ed = (edit: Parameters<typeof editPart>[2], src = BAR) =>
  editPart(src, src === RADAR || src.includes('radar') ? 'r' : 'c', edit);
const set = (id: string, key: string, value: string | null, src = BAR) => ed({ op: 'set', id, key, value }, src).source;
const parts = (src: string) => {
  const d = parse(src);
  return chartEditing.parts!(d.panels[0].data as any);
};
const clean = (src: string) => assert.deepEqual(parse(src).diagnostics, []);

test('chart: items list their label, value and moves', () => {
  const p = parts(BAR);
  assert.deepEqual(
    p.map((x) => [x.id, x.label, x.values, x.actions]),
    [
      ['i1', 'EU', { text: 'EU', value: '46' }, ['down', 'remove']],
      ['i2', 'US', { text: 'US', value: '31' }, ['up', 'down', 'remove']],
      ['i3', 'APAC', { text: 'APAC', value: '23' }, ['up', 'remove']],
    ],
  );
  assert.deepEqual(p[0].fields, { text: 'text', value: 'number' });
  assert.equal(chartEditing.adds, 'item');
});

test('chart: sets the label, value and color in place', () => {
  assert.equal(set('i2', 'text', 'USA'), BAR.replace('US [green]', 'USA [green]'));
  assert.equal(set('i2', 'value', '12.5'), BAR.replace('31', '12.5'));
  assert.equal(set('i3', 'value', '7'), BAR.replace('APAC: 23 [blue]', 'APAC: 7 [blue]'));
  assert.equal(set('i1', 'color', 'red'), BAR.replace('EU: 46', 'EU [red]: 46'));
  assert.equal(set('i3', 'color', null), BAR.replace('APAC: 23 [blue]', 'APAC: 23'));
  assert.equal(set('i1', 'value', 'abc'), BAR, 'not a number');
  assert.equal(set('i1', 'value', null), BAR, 'a value is needed');
  assert.equal(set('i1', 'text', ''), BAR, 'a label is needed');
  const quoted = set('i1', 'text', 'A [b]');
  assert.match(quoted, /^ {2}"A \[b\]": 46$/m);
  assert.equal((parse(quoted).panels[0].data as any).items[0].label, 'A [b]');
  assert.equal(ed({ op: 'set', id: 'i2', key: 'text', value: 'X' }).id, 'i2');
});

test('chart: moves, removes and adds items', () => {
  const down = ed({ op: 'down', id: 'i1' });
  assert.equal(down.id, 'i2');
  assert.match(down.source, /unit: %\n {2}US \[green\]: 31\n {2}\/\/ a comment stays\n {2}EU: 46\n/);
  assert.equal(ed({ op: 'up', id: 'i1' }).source, BAR);
  assert.equal(ed({ op: 'down', id: 'i3' }).source, BAR);
  const rm = ed({ op: 'remove', id: 'i2' }).source;
  assert.doesNotMatch(rm, /US/);
  assert.match(rm, /comment stays/);
  const add = ed({ op: 'add' });
  assert.match(add.source, /APAC: 23 \[blue\]\n {2}New item: 10\n\}/);
  assert.equal(add.id, 'i4');
  clean(add.source);
  assert.match(ed({ op: 'add' }, add.source).source, /New item 2: 10/);
  assert.equal(ed({ op: 'add', id: 'i1' }).source, BAR, 'items take no children');
  assert.match(ed({ op: 'add' }, 'chart c {\n}\n').source, /^ {2}New item: 10$/m);
});

test('chart: radar parts are the axes and one per series', () => {
  const p = parts(RADAR);
  assert.deepEqual(p[0], {
    id: 'axes',
    label: 'axes: Speed, Power, Range',
    kind: 'axes',
    color: false,
    fields: { axes: 'text' },
    values: { axes: 'Speed, Power, Range' },
  });
  assert.deepEqual(p[1].fields, { text: 'text', Speed: 'number', Power: 'number', Range: 'number' });
  assert.deepEqual(p[1].values, { text: 'Alice', Speed: '4', Power: '3', Range: '5' });
  assert.equal(p[1].kind, 'series');
  // an axis named like a fixed field gets a numbered key
  const odd = parts('chart r {\n  type: radar\n  axes: text, a, a\n  S: 1, 2, 3\n}\n');
  assert.deepEqual(Object.keys(odd[1].fields!), ['text', 'axis 1', 'a', 'axis 3']);
});

test('chart: edits radar series and axes', () => {
  assert.match(set('i1', 'Power', '1', RADAR), /Alice \[blue\]: 4, 1, 5\n/);
  assert.match(set('i2', 'text', 'Rob', RADAR), /Rob: 2, 5, 3\n/);
  assert.match(set('i2', 'text', 'axes', RADAR), /"axes": 2, 5, 3\n/);
  assert.match(set('i1', 'color', null, RADAR), /Alice: 4, 3, 5\n/);
  const axes = set('axes', 'axes', 'Range, Speed, Control, Power', RADAR);
  assert.match(axes, /axes: Range, Speed, Control, Power\n {2}Alice \[blue\]: 5, 4, 0, 3\n {2}Bob: 3, 2, 0, 5\n/);
  clean(axes);
  assert.equal(set('axes', 'axes', 'a, b', RADAR), RADAR, 'a radar needs 3 axes');
  assert.equal(set('axes', 'axes', null, RADAR), RADAR);
  const add = ed({ op: 'add' }, RADAR);
  assert.match(add.source, /Bob: 2, 5, 3\n {2}New series: 0, 0, 0\n/);
  assert.equal(add.id, 'i3');
  clean(add.source);
  assert.match(ed({ op: 'up', id: 'i2' }, RADAR).source, /axes: .*\n {2}Bob: 2, 5, 3\n {2}Alice/);
  const noAxes = 'chart r {\n  type: radar\n  S: 1, 2, 3\n}\n';
  assert.match(set('axes', 'axes', 'a, b, c', noAxes), /\{\n {2}type: radar\n {2}axes: a, b, c\n {2}S: 1, 2, 3\n/);
});

/** the chart's handles, by part */
const handlesOf = (src: string) => new Map(panelHandles(render(src).layout.panels[0]).map((h) => [h.part, h]));

/** the body after dragging handle `part` by `o` */
const drag = (src: string, part: string, o: { x: number; y: number }) =>
  handlesOf(src).get(part)!.editPosition!(parse(src).panels[0].body, o);

test('chart: every value but a pie slice gets a drag handle', () => {
  const parts = (src: string) => [...handlesOf(src).keys()].join(' ');
  assert.equal(parts('chart c {\n  a: 1\n  b: 2\n}\n'), 'i1 i2 size');
  assert.equal(parts('chart c {\n  type: pie\n  a: 1\n  b: 2\n}\n'), 'size');
  assert.equal(parts('chart c {\n  type: heatmap\n  axes: x, y\n  a: 1, 2\n}\n'), 'size');
  assert.equal(parts('chart c {\n  type: waterfall\n  a: 5\n  b: -2\n  t: =\n}\n'), 'i1 i2 size');
  assert.equal(
    parts('chart c {\n  type: column\n  axes: Q1, Q2\n  a: 1, 2\n  b: 3, 4\n}\n'),
    'i1v1 i1v2 i2v1 i2v2 size',
  );
  assert.equal(
    parts(RADAR),
    [...handlesOf(RADAR).keys()]
      .filter((k) => /^i\dv\d$/.test(k))
      .concat('size')
      .join(' '),
  );
  assert.equal(parts('chart c {\n  type: scatter\n  p: 1, 2\n  q: 3, 4, 5\n}\n'), 'i1 i2 size');
});

test('chart: dragging a bar end sets its value, keeping the line as written', () => {
  const src = 'chart c {\n  a: 10\n  b [green]: 20 // keep\n}\n';
  const h = handlesOf(src).get('i2')!;
  assert.equal(h.axis, 'x');
  const a = handlesOf(src).get('i1')!;
  // half the bar's length again: half its value more
  const per = 10 / (h.x - a.x);
  assert.deepEqual(drag(src, 'i2', { x: 5 / per, y: 0 }), ['a: 10', 'b [green]: 25']);
  // never below zero
  assert.deepEqual(drag(src, 'i1', { x: -1000, y: 0 }), ['a: 0', 'b [green]: 20']);
  // dropped, it is written into the source and the layout entry goes
  const moved = src + 'layout {\n  c i2 by ' + 5 / per + '\n}\n';
  assert.equal(
    writePanelDrag(moved, parse(moved), 'c', handlesOf(src).get('i2')!),
    'chart c {\n  a: 10\n  b [green]: 25 // keep\n}\n',
  );
});

test('chart: the preview draws a dragged value where the handle is', () => {
  const src = 'chart c {\n  type: column\n  a: 10\n  b: 20\n}\n';
  const h = handlesOf(src).get('i1')!;
  assert.equal(h.axis, 'y');
  const moved = handlesOf(src + 'layout {\n  c i1 by -30\n}\n').get('i1')!;
  assert.equal(moved.y, h.y - 30);
  assert.equal(moved.x, h.x);
  // up raises the value
  const up = drag(src, 'i1', { x: -30, y: 0 })!;
  assert.ok(Number(up[0].split(': ')[1]) > 10);
});

test('chart: series, radar and scatter values drag one by one', () => {
  const src = 'chart c {\n  type: line\n  axes: Q1, Q2, Q3\n  a: 1, 2,  3\n  b: 4, 5, 6\n}\n';
  const out = drag(src, 'i1v2', { x: -1000, y: 0 })!;
  // only the dragged value changes; the others keep their spacing
  assert.match(out[1], /^a: 1, -?\d+(\.\d+)?,  3$/);
  assert.notEqual(out[1], 'a: 1, 2,  3');
  assert.equal(out[2], 'b: 4, 5, 6');

  // a radar value moves along its spoke: the first spoke points up
  const r = drag(RADAR, 'i1v1', { x: 0, y: -10000 })!;
  const before = parse(RADAR).panels[0].body;
  assert.notDeepEqual(r, before);
  assert.equal(r.filter((l, i) => l !== before[i]).length, 1);

  // a scatter point moves in both directions, and keeps its size
  const sc = 'chart s {\n  type: scatter\n  p: 10, 10, 3\n  q: 20, 30\n}\n';
  const h = handlesOf(sc).get('i1')!;
  assert.equal(h.axis, undefined);
  const [p] = drag(sc, 'i1', { x: 40, y: -40 })!;
  const [x, y, size] = p.slice(3).split(', ').map(Number);
  assert.ok(x > 10 && y > 10);
  assert.equal(size, 3);
});

test('chart: a waterfall total follows the changes dragged before it', () => {
  const src = 'chart w {\n  type: waterfall\n  a: 10\n  b: 5\n  t: =\n}\n';
  const before = render(src).svg;
  assert.match(before, />15</);
  const h = handlesOf(src).get('i2')!;
  const after = render(src + 'layout {\n  w i2 by ' + -(h.y - handlesOf(src).get('i1')!.y) + '\n}\n').svg;
  assert.doesNotMatch(after, />15</);
  assert.deepEqual(drag(src, 'i2', { x: 0, y: 0 }), ['a: 10', 'b: 5', 't: =']);
});

test('chart warns about values too large to draw instead of drawing NaN', () => {
  const big = '9'.repeat(320);
  for (const type of ['bar', 'column', 'line', 'pie', 'donut']) {
    const r = render(`chart c {\n  type: ${type}\n  a: ${big}\n  b: 3\n}\n`);
    noNaN(r.svg);
    assert.ok(
      r.diagnostics.some((d) => d.severity === 'warning' && /too large/.test(d.message)),
      type,
    );
  }
});

test('spark survives values whose range overflows and draws a single value', () => {
  let r = render('c "C" {\n  spark: -1e308 1e308 0\n}\n');
  noNaN(r.svg);
  assert.match(r.svg, /fill="none" stroke=/);
  r = render('c "C" {\n  spark: 5\n}\n');
  noNaN(r.svg);
  assert.match(r.svg, /<path d="M[\d.,]+L[\d.,]+" fill="none"/);
});

test('chart and card rows take 200k values without overflowing the stack', () => {
  const n = 200_000;
  const values = Array.from({ length: n }, (_, i) => i % 97);
  const data = { type: 'column' as const, items: values.map((value, i) => ({ label: `i${i}`, value, line: i })) };
  const ctx = ctxOf();
  const m = chartKind.measure(data, ctx);
  assert.ok(Number.isFinite(m.w) && Number.isFinite(m.h));
  assert.ok(chartKind.render(data, { x: 0, y: 0, ...m }, ctx).length > 0);
  const paint = { fs: 14, theme: getTheme('paper') } as unknown as RowPaint;
  for (const kind of charts.rows!.filter((k) => k.kind === 'bars' || k.kind === 'spark')) {
    const row = kind.parse(`${kind.kind}: ${values.join(' ')}`, undefined)!;
    assert.ok(kind.render(row, { x: 0, y: 0, w: 400, h: 40 }, paint).length > 0);
  }
});

test('bar chart measure covers the last bar when dragged to its tightest pitch', () => {
  const data = chartKind.parse(['a: 1', 'b: 2', 'c: 3', 'd: 4'], {}, () => {});
  for (const y of [-1000, 0, 120]) {
    const ctx = ctxOf({ size: { x: 0, y } });
    const m = chartKind.measure(data, ctx);
    const svg = chartKind.render(data, { x: 0, y: 0, ...m }, ctx);
    const bottoms = [...svg.matchAll(/<rect x="[\d.-]+" y="([\d.-]+)" width="[\d.-]+" height="([\d.-]+)"/g)].map(
      (r) => Number(r[1]) + Number(r[2]),
    );
    assert.ok(Math.max(...bottoms) <= m.h + 0.01, `y ${y}: bars end at ${Math.max(...bottoms)} past ${m.h}`);
  }
});

test('chart: text form lists bars, shares and steps', () => {
  const bars = renderText('chart c {\n  type: pie\n  EU: 60\n  US: 40\n}').text.split('\n');
  assert.deepEqual(bars.slice(0, 3), ['pie', 'EU  ████████████████████  60  60%', 'US  █████████████         40  40%']);
  const waterfall = renderText('chart c {\n  type: waterfall\n  Start: 100\n  Costs: -30\n  Net: =\n}').text;
  assert.match(waterfall, /Costs {2}-30 {3}→ 70/);
  assert.match(waterfall, /Net {4}= {5}→ 70/);
});

test('chart: text form of series and ascii', () => {
  const source = 'chart c {\n  type: column\n  axes: Q1, Q2\n  North: 12, 6\n}';
  const text = renderText(source, { ascii: true }).text;
  assert.match(text, /^ {2}Q1 {2}#{20} {2}12$/m);
  assert.match(text, /^ {2}Q2 {2}#{10} {12}6$/m);
  assert.match(text, /^[\x20-\x7e\n]*$/);
  assert.match(
    renderText('chart c {\n  type: boxplot\n  s: 1, 2, 3, 4, 40\n}').text,
    /n=5 {2}1 \| 2 \[3\] 4 \| 4 {2}outliers 40/,
  );
});
