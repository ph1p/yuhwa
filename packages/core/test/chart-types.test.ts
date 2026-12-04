import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, parse, render } from '../src/index.ts';
import { chartKind } from '../src/plugins/chart.ts';

const data = (src: string) => parse(src).panels[0].data as any;
const warnings = (src: string) => parse(src).diagnostics.map((d) => d.message);
const clean = (src: string) => assert.deepEqual(warnings(src), []);
const parts = (src: string) => chartKind.parts!(data(src));
const set = (src: string, id: string, key: string, value: string | null) =>
  editPart(src, 'c', { op: 'set', id, key, value }).source;

const SALES = `chart c "Sales" [type: column, unit: k] {
  axes: Q1, Q2, Q3, Q4
  North [blue]: 12, 15, 18, 21
  South: 8, 9, 14, 11
}
`;

test('chart types: column, bar, line and area read several series under an axes line', () => {
  for (const type of ['bar', 'column', 'line', 'area']) {
    const src = SALES.replace('column', type);
    const c = data(src);
    assert.equal(c.type, type);
    assert.deepEqual(c.axes, ['Q1', 'Q2', 'Q3', 'Q4']);
    assert.deepEqual(
      c.items.map((it: any) => [it.label, it.tone, it.values]),
      [
        ['North', 'blue', [12, 15, 18, 21]],
        ['South', undefined, [8, 9, 14, 11]],
      ],
    );
    clean(src);
    const svg = render(src).svg;
    assert.ok(svg.includes('>Q3<') && svg.includes('>North<') && svg.includes('>South<'), type);
  }
});

test('chart types: comma values alone switch to series and ask for axes', () => {
  const src = 'chart c [type: line] {\n  a: 1, 2, 3\n}\n';
  assert.deepEqual(data(src).axes, ['1', '2', '3']);
  assert.ok(warnings(src).includes('chart: a line chart needs an "axes: a, b, c" line naming its categories'));
  // a single value per line stays a plain chart
  assert.equal('axes' in data('chart c [type: line] {\n  a: 1\n  b: 2\n}\n'), false);
});

test('chart types: stack piles series and only applies where it can', () => {
  const grouped = render(SALES).svg;
  const stacked = render(SALES.replace('unit: k', 'unit: k, stack')).svg;
  assert.notEqual(grouped, stacked);
  clean(SALES.replace('unit: k', 'stack'));
  clean(SALES.replace('column', 'area').replace('unit: k', 'stack'));
  assert.ok(
    warnings(SALES.replace('column', 'line').replace('unit: k', 'stack')).includes(
      'chart: "stack" only applies to multi-series bar, column and area charts',
    ),
  );
  assert.ok(
    warnings('chart c [type: column, stack] {\n  a: 1\n}\n').includes(
      'chart: "stack" only applies to multi-series bar, column and area charts',
    ),
  );
  // the scale reaches the stacked total
  assert.ok(stacked.includes('>40k<'));
});

test('chart types: plain area fills under the line', () => {
  const svg = render('chart c [type: area] {\n  a: 1\n  b: 3\n}\n').svg;
  assert.ok(svg.includes('opacity="0.3"'));
});

test('chart types: funnel shows each stage and its share of the first', () => {
  const src = 'chart c [type: funnel] {\n  Visits: 1000\n  Signups: 400\n  Paid: 50\n}\n';
  clean(src);
  const svg = render(src).svg;
  assert.ok(svg.includes('>Signups<'));
  assert.ok(svg.includes('>40%<') && svg.includes('>5%<'));
  assert.equal((svg.match(/<path d="M[^"]*Z" fill=/g) ?? []).length, 3);
});

test('chart types: waterfall runs a total and draws `=` lines as totals', () => {
  const src = 'chart c [type: waterfall] {\n  Start: 100\n  Sales: 30\n  Costs: -45\n  End: =\n}\n';
  clean(src);
  const c = data(src);
  assert.deepEqual(
    c.items.map((it: any) => [it.label, it.value, it.total ?? false]),
    [
      ['Start', 100, false],
      ['Sales', 30, false],
      ['Costs', -45, false],
      ['End', 85, true],
    ],
  );
  const svg = render(src).svg;
  assert.ok(svg.includes('>+30<') && svg.includes('>−45<') && svg.includes('>85<'));
  assert.ok(warnings('chart c [type: bar] {\n  a: =\n}\n').some((m) => m.includes('only works in a waterfall chart')));
});

test('chart types: heatmap reads rows of cells and shades them', () => {
  const src = 'chart c [type: heatmap] {\n  axes: Mon, Tue, Wed\n  AM: 1, 5, 9\n  PM [green]: 2, 0, 4\n}\n';
  clean(src);
  const svg = render(src).svg;
  assert.ok(svg.includes('>Tue<') && svg.includes('>PM<') && svg.includes('>9<'));
  // the lowest cell is faint, the highest full
  assert.ok(svg.includes('fill-opacity="0.08"') && svg.includes('fill-opacity="1"'));
  assert.ok(
    warnings('chart c [type: heatmap] {\n  a: 1, 2\n}\n').includes(
      'chart: a heatmap chart needs an "axes: a, b, c" line naming its columns',
    ),
  );
  assert.ok(warnings('chart c [type: heatmap, stack] {\n  axes: a\n  r: 1\n}\n').some((m) => m.includes('"stack"')));
});

test('chart types: scatter plots points and bubbles', () => {
  const src = 'chart c [type: scatter] {\n  axes: Cost, Value\n  A: 1, 5\n  B [red]: 3, 2, 10\n  C: 4, 4, 2\n}\n';
  clean(src);
  const c = data(src);
  assert.deepEqual(c.axes, ['Cost', 'Value']);
  assert.deepEqual(
    c.items.map((it: any) => it.values),
    [
      [1, 5],
      [3, 2, 10],
      [4, 4, 2],
    ],
  );
  const svg = render(src).svg;
  assert.equal((svg.match(/<circle /g) ?? []).length, 3);
  assert.ok(svg.includes('>Cost<') && svg.includes('rotate(-90'));
  const w = warnings('chart c [type: scatter] {\n  axes: a, b, c\n  p: 1\n  q: 1, 2, 3, 4\n}\n');
  assert.ok(w.includes('chart: "p: 1" needs x and y ("point: 3, 4")'));
  assert.ok(w.some((m) => m.startsWith('chart: "q: 1, 2, 3, 4" has 4 values')));
  assert.ok(w.includes("chart: a scatter chart's axes line titles x and y, got 3"));
  // axes are optional
  clean('chart c [type: scatter] {\n  p: 1, 2\n}\n');
});

test('chart types: min, max and ticks warn where they do nothing', () => {
  assert.ok(warnings('chart c [type: funnel, max: 3] {\n  a: 1\n}\n').some((m) => m.includes('"max"')));
  assert.ok(warnings('chart c [type: heatmap, ticks: 3] {\n  axes: a\n  r: 1\n}\n').some((m) => m.includes('"ticks"')));
  clean('chart c [type: heatmap, min: 0, max: 10] {\n  axes: a\n  r: 1\n}\n');
  clean('chart c [type: scatter, ticks: 3] {\n  p: 1, 2\n}\n');
  clean(SALES.replace('unit: k', 'min: 0, max: 50, ticks: 5, legend: right'));
});

test('chart types: series parts and edits', () => {
  const ps = parts(SALES);
  assert.equal(ps[0].id, 'axes');
  assert.equal(ps[1].kind, 'series');
  assert.deepEqual(ps[1].values, { text: 'North', Q1: '12', Q2: '15', Q3: '18', Q4: '21' });
  assert.match(set(SALES, 'i2', 'Q3', '1'), /South: 8, 9, 1, 11\n/);
  const axes = set(SALES, 'axes', 'axes', 'Q4, Q1');
  assert.match(axes, /axes: Q4, Q1\n {2}North \[blue\]: 21, 12\n/);
  clean(axes);
  const add = editPart(SALES, 'c', { op: 'add' });
  assert.match(add.source, /New series: 0, 0, 0, 0\n/);
  clean(add.source);
});

test('chart types: heatmap rows and scatter points edit', () => {
  const heat = 'chart c [type: heatmap] {\n  axes: a, b\n  r: 1, 2\n}\n';
  assert.equal(parts(heat)[1].kind, 'row');
  assert.match(editPart(heat, 'c', { op: 'add' }).source, /New row: 0, 0\n/);
  const sc = 'chart c [type: scatter] {\n  p: 1, 2\n  q: 3, 4, 5\n}\n';
  const ps = parts(sc);
  assert.equal(ps[1].kind, 'point');
  assert.deepEqual(ps[1].values, { text: 'p', x: '1', y: '2', size: '' });
  assert.match(set(sc, 'i1', 'size', '7'), /p: 1, 2, 7\n/);
  assert.match(set(sc, 'i2', 'size', null), /q: 3, 4\n/);
  assert.match(set(sc, 'i2', 'y', '9'), /q: 3, 9, 5\n/);
  assert.match(set(sc, 'axes', 'axes', 'X, Y'), /\{\n {2}axes: X, Y\n {2}p: 1, 2\n/);
  assert.equal(set(sc, 'axes', 'axes', 'X'), sc);
  assert.match(editPart(sc, 'c', { op: 'add' }).source, /New point: 0, 0\n/);
});

test('chart types: a waterfall total edits as `=`', () => {
  const src = 'chart c [type: waterfall] {\n  a: 10\n  b: 5\n}\n';
  assert.equal(parts(src)[0].fields!.value, 'text');
  const total = set(src, 'i2', 'value', '=');
  assert.match(total, /b: =\n/);
  assert.equal(parts(total)[1].values!.value, '=');
  assert.equal(set('chart c [type: bar] {\n  a: 10\n}\n', 'i1', 'value', '='), 'chart c [type: bar] {\n  a: 10\n}\n');
});
