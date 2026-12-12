import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, parse, render, writePanelDrag } from '../src/index.ts';
import { chartEditing } from '../src/plugins/chart.ts';
import { panelHandles } from '../src/core/edit/editing.ts';

const data = (src: string) => parse(src).panels[0].data as any;
const warnings = (src: string) => parse(src).diagnostics.map((d) => d.message);
const clean = (src: string) => assert.deepEqual(warnings(src), []);
const parts = (src: string) => chartEditing.parts!(data(src));
const set = (src: string, id: string, key: string, value: string | null) =>
  editPart(src, 'c', { op: 'set', id, key, value }).source;

const SALES = `chart c "Sales" {
  type: column
  unit: k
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
  const src = 'chart c {\n  type: line\n  a: 1, 2, 3\n}\n';
  assert.deepEqual(data(src).axes, ['1', '2', '3']);
  assert.ok(warnings(src).includes('chart: a line chart needs an "axes: a, b, c" line naming its categories'));
  // a single value per line stays a plain chart
  assert.equal('axes' in data('chart c {\n  type: line\n  a: 1\n  b: 2\n}\n'), false);
});

test('chart types: stack piles series and only applies where it can', () => {
  const grouped = render(SALES).svg;
  const stacked = render(SALES.replace('unit: k', 'unit: k\n  stack: true')).svg;
  assert.notEqual(grouped, stacked);
  clean(SALES.replace('unit: k', 'stack: true'));
  clean(SALES.replace('column', 'area').replace('unit: k', 'stack: true'));
  assert.ok(
    warnings(SALES.replace('column', 'line').replace('unit: k', 'stack: true')).includes(
      'chart: "stack" only applies to multi-series bar, column and area charts',
    ),
  );
  assert.ok(
    warnings('chart c {\n  type: column\n  stack: true\n  a: 1\n}\n').includes(
      'chart: "stack" only applies to multi-series bar, column and area charts',
    ),
  );
  // the scale reaches the stacked total
  assert.ok(stacked.includes('>40k<'));
});

test('chart types: plain area fills under the line', () => {
  const svg = render('chart c {\n  type: area\n  a: 1\n  b: 3\n}\n').svg;
  assert.ok(svg.includes('opacity="0.3"'));
});

test('chart types: funnel shows each stage and its share of the first', () => {
  const src = 'chart c {\n  type: funnel\n  Visits: 1000\n  Signups: 400\n  Paid: 50\n}\n';
  clean(src);
  const svg = render(src).svg;
  assert.ok(svg.includes('>Signups<'));
  assert.ok(svg.includes('>40%<') && svg.includes('>5%<'));
  assert.equal((svg.match(/<path d="M[^"]*Z" fill=/g) ?? []).length, 3);
});

test('chart types: waterfall runs a total and draws `=` lines as totals', () => {
  const src = 'chart c {\n  type: waterfall\n  Start: 100\n  Sales: 30\n  Costs: -45\n  End: =\n}\n';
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
  assert.ok(warnings('chart c {\n  type: bar\n  a: =\n}\n').some((m) => m.includes('only works in a waterfall chart')));
});

test('chart types: heatmap reads rows of cells and shades them', () => {
  const src = 'chart c {\n  type: heatmap\n  axes: Mon, Tue, Wed\n  AM: 1, 5, 9\n  PM [green]: 2, 0, 4\n}\n';
  clean(src);
  const svg = render(src).svg;
  assert.ok(svg.includes('>Tue<') && svg.includes('>PM<') && svg.includes('>9<'));
  // the lowest cell is faint, the highest full
  assert.ok(svg.includes('fill-opacity="0.08"') && svg.includes('fill-opacity="1"'));
  assert.ok(
    warnings('chart c {\n  type: heatmap\n  a: 1, 2\n}\n').includes(
      'chart: a heatmap chart needs an "axes: a, b, c" line naming its columns',
    ),
  );
  assert.ok(
    warnings('chart c {\n  type: heatmap\n  stack: true\n  axes: a\n  r: 1\n}\n').some((m) => m.includes('"stack"')),
  );
});

test('chart types: scatter plots points and bubbles', () => {
  const src = 'chart c {\n  type: scatter\n  axes: Cost, Value\n  A: 1, 5\n  B [red]: 3, 2, 10\n  C: 4, 4, 2\n}\n';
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
  const w = warnings('chart c {\n  type: scatter\n  axes: a, b, c\n  p: 1\n  q: 1, 2, 3, 4\n}\n');
  assert.ok(w.includes('chart: "p: 1" needs x and y ("point: 3, 4")'));
  assert.ok(w.some((m) => m.startsWith('chart: "q: 1, 2, 3, 4" has 4 values')));
  assert.ok(w.includes("chart: a scatter chart's axes line titles x and y, got 3"));
  // axes are optional
  clean('chart c {\n  type: scatter\n  p: 1, 2\n}\n');
});

test('chart types: min, max and ticks warn where they do nothing', () => {
  assert.ok(warnings('chart c {\n  type: funnel\n  max: 3\n  a: 1\n}\n').some((m) => m.includes('"max"')));
  assert.ok(
    warnings('chart c {\n  type: heatmap\n  ticks: 3\n  axes: a\n  r: 1\n}\n').some((m) => m.includes('"ticks"')),
  );
  clean('chart c {\n  type: heatmap\n  min: 0\n  max: 10\n  axes: a\n  r: 1\n}\n');
  clean('chart c {\n  type: scatter\n  ticks: 3\n  p: 1, 2\n}\n');
  clean(SALES.replace('unit: k', 'min: 0\n  max: 50\n  ticks: 5\n  legend: right'));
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
  const heat = 'chart c {\n  type: heatmap\n  axes: a, b\n  r: 1, 2\n}\n';
  assert.equal(parts(heat)[1].kind, 'row');
  assert.match(editPart(heat, 'c', { op: 'add' }).source, /New row: 0, 0\n/);
  const sc = 'chart c {\n  type: scatter\n  p: 1, 2\n  q: 3, 4, 5\n}\n';
  const ps = parts(sc);
  assert.equal(ps[1].kind, 'point');
  assert.deepEqual(ps[1].values, { text: 'p', x: '1', y: '2', size: '' });
  assert.match(set(sc, 'i1', 'size', '7'), /p: 1, 2, 7\n/);
  assert.match(set(sc, 'i2', 'size', null), /q: 3, 4\n/);
  assert.match(set(sc, 'i2', 'y', '9'), /q: 3, 9, 5\n/);
  assert.match(set(sc, 'axes', 'axes', 'X, Y'), /\{\n {2}type: scatter\n {2}axes: X, Y\n {2}p: 1, 2\n/);
  assert.equal(set(sc, 'axes', 'axes', 'X'), sc);
  assert.match(editPart(sc, 'c', { op: 'add' }).source, /New point: 0, 0\n/);
});

test('chart types: a waterfall total edits as `=`', () => {
  const src = 'chart c {\n  type: waterfall\n  a: 10\n  b: 5\n}\n';
  assert.equal(parts(src)[0].fields!.value, 'text');
  const total = set(src, 'i2', 'value', '=');
  assert.match(total, /b: =\n/);
  assert.equal(parts(total)[1].values!.value, '=');
  assert.equal(set('chart c {\n  type: bar\n  a: 10\n}\n', 'i1', 'value', '='), 'chart c {\n  type: bar\n  a: 10\n}\n');
});

/** the chart's handle ids, in order */
const handles = (src: string) => panelHandles(render(src).layout.panels[0]).map((h) => h.part);

/** the body after dragging handle `part` by `o` */
const drag = (src: string, part: string, o: { x: number; y: number }) =>
  panelHandles(render(src).layout.panels[0]).find((h) => h.part === part)!.editPosition!(parse(src).panels[0].body, o);

test('chart types: gauge and bullet draw a value and an optional target', () => {
  for (const type of ['gauge', 'bullet']) {
    const src = `chart c {\n  type: ${type}\n  max: 100\n  unit: %\n  CPU: 72, 90\n  Memory [green]: 41\n}\n`;
    clean(src);
    const c = data(src);
    assert.deepEqual(c.axes, []);
    assert.deepEqual(
      c.items.map((it: any) => it.values),
      [[72, 90], [41]],
    );
    const svg = render(src).svg;
    assert.ok(svg.includes('>72%<') && svg.includes('>Memory<'), type);
    assert.deepEqual(handles(src), ['i1v1', 'i1v2', 'i2v1', 'size']);
    // dragging right raises the value
    const out = drag(src, 'i1v1', { x: 20, y: 0 })!;
    assert.ok(Number(out[0].split(': ')[1].split(',')[0]) > 72, type);
    assert.ok(
      warnings(`chart c {\n  type: ${type}\n  axes: a\n  v: 1\n}\n`).includes(
        `chart: a ${type} chart takes no axes line`,
      ),
    );
    assert.ok(warnings(`chart c {\n  type: ${type}\n  v: 1, 2, 3\n}\n`).some((m) => m.includes('has 3 values')));
  }
  assert.ok(warnings('chart c {\n  type: gauge\n  ticks: 3\n  v: 1\n}\n').some((m) => m.includes('"ticks"')));
  clean('chart c {\n  type: bullet\n  min: 0\n  max: 10\n  ticks: 5\n  v: 1\n}\n');
});

test('chart types: gauge and bullet parts and edits', () => {
  const src = 'chart c {\n  type: bullet\n  a: 5, 8\n}\n';
  const ps = parts(src);
  // no axes line to edit
  assert.equal(ps.length, 1);
  assert.equal(ps[0].kind, 'measure');
  assert.deepEqual(ps[0].values, { text: 'a', value: '5', target: '8' });
  assert.match(set(src, 'i1', 'target', null), /a: 5\n/);
  assert.match(set(src, 'i1', 'value', '6'), /a: 6, 8\n/);
  assert.match(editPart(src, 'c', { op: 'add' }).source, /New measure: 0\n/);
  assert.equal(parts('chart c {\n  type: gauge\n  a: 5\n}\n')[0].kind, 'gauge');
});

const LATENCY = `chart c {
  type: histogram
  axes: Latency
  web: 12, 15, 9, 31, 22, 18, 17, 25, 14
  app [green]: 22, 25, 29, 41
}
`;

test('chart types: histogram counts samples into bins', () => {
  clean(LATENCY);
  const c = data(LATENCY);
  assert.deepEqual(c.axes, ['Latency']);
  assert.deepEqual(c.items[1].values, [22, 25, 29, 41]);
  const svg = render(LATENCY).svg;
  assert.ok(svg.includes('>Latency<') && svg.includes('>app<'));
  // more bins, more bars
  const bars = (s: string) => (render(s).svg.match(/fill-opacity="0.5"/g) ?? []).length;
  assert.ok(bars(LATENCY.replace('histogram', 'histogram\n  bins: 10')) > bars(LATENCY));
  // one series has no legend
  assert.ok(!render('chart c {\n  type: histogram\n  a: 1, 2, 3\n}\n').svg.includes('>a<'));
  assert.ok(
    warnings('chart c {\n  type: histogram\n  axes: a, b\n  s: 1\n}\n').includes(
      "chart: a histogram chart's axes line titles its value axis, got 2",
    ),
  );
  assert.ok(warnings('chart c {\n  type: bar\n  bins: 3\n  a: 1\n}\n').some((m) => m.includes('"bins"')));
  assert.deepEqual(handles(LATENCY), ['bins', 'size']);
});

test('chart types: the histogram bins handle widens the bins', () => {
  const at = (d: number) => {
    const r = render(`${LATENCY}\nlayout {\n  c bins by ${d}\n}\n`);
    // the x axis' edge labels, one per bin edge
    return { r, edges: (r.svg.match(/text-anchor="middle"[^>]*>\d+</g) ?? []).length };
  };
  const h = panelHandles(render(LATENCY).layout.panels[0]).find((x) => x.part === 'bins')!;
  assert.equal(h.axis, 'x');
  // the handle sits on the first bin's top edge, and writes the header's `bins`
  assert.equal(h.editPosition, undefined);
  assert.ok(at(60).edges < at(0).edges);
  assert.ok(at(-60).edges > at(0).edges);
  // the handle follows its drag
  assert.ok(panelHandles(at(40).r.layout.panels[0])[0].x > h.x);
  // never fewer than one bin
  assert.ok(at(5000).edges >= 2);
  assert.deepEqual(at(5000).r.diagnostics, []);
});

test('chart types: dropping the bins handle writes bins', () => {
  const drop = (d: number) => {
    const src = `${LATENCY}\nlayout {\n  c bins by ${d}\n}\n`;
    const h = panelHandles(render(LATENCY).layout.panels[0]).find((x) => x.part === 'bins')!;
    return writePanelDrag(src, parse(src), 'c', h);
  };
  const out = drop(60);
  // the layout entry goes, the header gains `bins`, and the bars stay as dragged
  assert.ok(!out.includes('layout'));
  const bins = Number(out.match(/bins: (\d+)/)![1]);
  assert.ok(bins >= 1);
  const svg = (s: string) => render(s).svg;
  assert.equal(svg(out), svg(`${LATENCY}\nlayout {\n  c bins by 60\n}\n`));
  // a narrower drag asks for more bins, capped at 50
  assert.ok(Number(drop(-60).match(/bins: (\d+)/)![1]) > bins);
  assert.ok(Number(drop(-5000).match(/bins: (\d+)/)![1]) <= 50);
});

test('chart types: box plot draws quartiles, whiskers and outliers', async () => {
  const { boxStats } = await import('../src/plugins/chart/spread.ts');
  assert.deepEqual(boxStats([1, 2, 3, 4, 5, 6, 7, 8, 9, 100]), {
    q1: 3.25,
    median: 5.5,
    q3: 7.75,
    lo: 1,
    hi: 9,
    outliers: [100],
  });
  assert.equal(boxStats([]), null);
  const src = LATENCY.replace('histogram', 'boxplot').replace('41', '41, 90');
  clean(src);
  const svg = render(src).svg;
  // one outlier dot
  assert.equal((svg.match(/<circle /g) ?? []).length, 1);
  assert.ok(svg.includes('>Latency<') && svg.includes('>web<'));
  clean('chart c {\n  type: boxplot\n  a: 4\n}\n');
});

test('chart types: dragging a box plot median moves every sample', () => {
  const src = LATENCY.replace('histogram', 'boxplot').replace('22, 25, 29, 41', '22.5, 25, 29, 41');
  assert.deepEqual(handles(src), ['i1', 'i2', 'size']);
  const h = panelHandles(render(src).layout.panels[0]).find((x) => x.part === 'i2')!;
  assert.equal(h.axis, 'x');
  assert.equal(h.title, 'move app');
  // one step for all samples; each keeps its own decimals
  const right = drag(src, 'i2', { x: 13, y: 0 })!;
  const moved = right[2].split(': ')[1].split(', ').map(Number);
  const step = moved[1] - 25;
  assert.ok(step > 0);
  assert.deepEqual(moved, [22.5 + step, 25 + step, 29 + step, 41 + step]);
  assert.match(right[2], /^app \[green\]: /);
  assert.equal(right[1], 'web: 12, 15, 9, 31, 22, 18, 17, 25, 14');
  const left = drag(src, 'i2', { x: -13, y: 0 })![2].split(': ')[1].split(', ').map(Number);
  assert.ok(left[1] < 25 && left[0] - left[1] === -2.5);
  // the preview draws the moved box
  const r = render(`${src}\nlayout {\n  c i2 by 13\n}\n`);
  assert.ok(r.svg.includes(`>${25 + step + (29 + step - 25 - step) / 2}<`));
});

test('chart types: samples edit as one list', () => {
  const ps = parts(LATENCY);
  assert.equal(ps[0].id, 'axes');
  assert.deepEqual(ps[2].values, { text: 'app', values: '22, 25, 29, 41' });
  assert.match(set(LATENCY, 'i2', 'values', '1,2 , 3'), /app \[green\]: 1, 2, 3\n/);
  assert.equal(set(LATENCY, 'i2', 'values', '1, x'), LATENCY);
  assert.equal(set(LATENCY, 'i2', 'values', ''), LATENCY);
  assert.match(set(LATENCY, 'axes', 'axes', 'Time'), /axes: Time\n/);
  assert.doesNotMatch(set(LATENCY, 'axes', 'axes', null), /axes:/);
  const add = editPart(LATENCY, 'c', { op: 'add' }).source;
  assert.match(add, /New series: 1, 2, 3\n/);
  clean(add);
});

test('chart types: pyramid stacks levels from the apex', () => {
  const src = 'chart c {\n  type: pyramid\n  Vision: 10\n  Strategy: 20\n  Tasks [green]: 50\n}\n';
  clean(src);
  const svg = render(src).svg;
  assert.ok(svg.includes('>Vision<') && svg.includes('>50<'));
  assert.equal((svg.match(/<path d="M[^"]*Z" fill=/g) ?? []).length, 3);
  assert.deepEqual(handles(src), ['i1', 'i2', 'i3', 'size']);
  // dragging a level's bottom down raises its value, never below zero
  assert.ok(Number(drag(src, 'i2', { x: 20, y: 0 })![1].split(': ')[1]) > 20);
  assert.equal(drag(src, 'i2', { x: -1000, y: 0 })![1], 'Strategy: 0');
});

test('chart types: a bubble with a negative size draws under the smaller ones, as its size reads', () => {
  const svg = render('chart c {\n  type: scatter\n  small: 1, 1, 1\n  big: 2, 2, -100\n}\n').svg;
  const radii = [...svg.matchAll(/<circle [^>]*r="([\d.]+)"/g)].map((match) => Number(match[1]));
  assert.equal(radii.length, 2);
  assert.ok(radii[0] > radii[1], `the big bubble first, got radii ${radii}`);
});
