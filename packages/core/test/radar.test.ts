import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromMermaid, parse, render, setPartTone } from '../src/index.ts';

const data = (src: string) => parse(src).panels[0].data as any;
const warnings = (src: string) => parse(src).diagnostics.map((d) => d.message);

const SRC = `chart skills "Skills" {
  type: radar
  max: 5
  axes: Speed, "Power, raw", Range, Control
  Alice [blue]: 4, 3, 5, 2
  Bob: 2, 5, 3, 4
}
`;

test('radar: reads axes and series', () => {
  const c = data(SRC);
  assert.equal(c.type, 'radar');
  assert.deepEqual(c.axes, ['Speed', 'Power, raw', 'Range', 'Control']);
  assert.deepEqual(
    c.items.map((it: any) => [it.label, it.tone, it.values]),
    [
      ['Alice', 'blue', [4, 3, 5, 2]],
      ['Bob', undefined, [2, 5, 3, 4]],
    ],
  );
  assert.deepEqual(warnings(SRC), []);
});

test('radar: pads short series and warns', () => {
  const src = 'chart r {\n  type: radar\n  axes: a, b, c\n  s: 1, 2\n  t: 1, 2, 3, 4\n  oops\n}\n';
  const c = data(src);
  assert.deepEqual(c.items[0].values, [1, 2, 0]);
  assert.deepEqual(c.items[1].values, [1, 2, 3]);
  const w = warnings(src);
  assert.ok(w.includes('chart: "s" has 2 values for 3 axes'));
  assert.ok(w.includes('chart: "t" has 4 values for 3 axes'));
  assert.ok(w.some((m) => m.startsWith('chart: cannot read "oops"')));
});

test('radar: needs named axes, at least three', () => {
  assert.ok(warnings('chart r {\n  type: radar\n  s: 1, 2, 3\n}\n').some((m) => m.includes('needs an "axes')));
  assert.ok(
    warnings('chart r {\n  type: radar\n  axes: a, b\n  s: 1, 2\n}\n').includes(
      'chart: a radar chart needs at least 3 axes, got 2',
    ),
  );
});

test('radar: renders rings, spokes, axes and a legend', () => {
  const svg = render(SRC).svg;
  for (const s of ['Speed', 'Power, raw', 'Control', 'Alice', 'Bob']) {
    assert.ok(svg.includes(s), s);
  }
  // 1 outer ring + 4 inner rings by default
  assert.ok((svg.match(/<circle [^>]*fill="none"/g) ?? []).length >= 4);
  const poly = render(SRC.replace('max: 5', 'max: 5\n  grid: polygon\n  ticks: 2\n  legend: none')).svg;
  assert.ok(!poly.includes('>Alice<'));
  assert.ok(poly.includes('>2.5<'));
  // an axes line alone still draws the empty grid
  assert.ok(render('chart r {\n  type: radar\n  axes: a, b, c\n}\n').svg.includes('>a<'));
  assert.match(render('theme: dark\n' + SRC).svg, /^<svg/);
});

test('radar: scales to the data when max is not set', () => {
  const svg = render('chart r {\n  type: radar\n  axes: a, b, c\n  s: 3, 7, 1\n}\n').svg;
  assert.ok(svg.includes('>10<'));
});

test('radar: recolours series through their parts', () => {
  assert.equal(setPartTone(SRC, 'skills', 'i2', 'red'), SRC.replace('Bob:', 'Bob [red]:'));
  assert.equal(setPartTone(SRC, 'skills', 'i1', null), SRC.replace(' [blue]', ''));
});

test('radar: converts Mermaid radar-beta', () => {
  const { source, warnings: w } = fromMermaid(`radar-beta
title Grades
axis m["Math"], s["Science"], e["English"]
curve a["Alice"]{85, 90, 80}
curve b["Bob"]{e: 70, m: 60, x: 1}
max 100
min 0
graticule polygon
showLegend false
ticks 4
`);
  assert.equal(
    source,
    `chart grades "Grades" {
  type: radar
  max: 100
  min: 0
  grid: polygon
  legend: none
  ticks: 4

  axes: Math, Science, English
  Alice: 85, 90, 80
  Bob: 60, 0, 70
}
`,
  );
  assert.ok(w.some(({ message }) => message.includes('unknown axis "x"')));
  assert.deepEqual(warnings(source), []);
});

test('chart: a currency unit goes in front, other units after', () => {
  assert.ok(render('chart c {\n  unit: "€"\n  A: 3\n}\n').svg.includes('€3'));
  assert.ok(render('chart c {\n  unit: "%"\n  A: 3\n}\n').svg.includes('3%'));
});

test('radar: its header props warn on other chart types', () => {
  const w = warnings('chart c {\n  type: bar\n  max: 5\n  legend: none\n  unit: %\n  a: 1\n}\n');
  assert.ok(
    w.includes(
      'chart: "max" only applies to radar, heatmap, gauge, bullet, histogram, box plot and multi-series charts',
    ),
  );
  assert.ok(w.includes('chart: "legend" only applies to radar, histogram and multi-series charts'));
  assert.ok(
    warnings('chart c {\n  type: pie\n  grid: polygon\n  a: 1\n}\n').includes(
      'chart: "grid" only applies to type: radar',
    ),
  );
  assert.ok(!w.some((m) => m.includes('"unit"')));
  assert.deepEqual(
    warnings('chart c {\n  type: radar\n  max: 5\n  legend: none\n  axes: a, b, c\n  s: 1, 2, 3\n}\n'),
    [],
  );
});

test('radar: each series keeps its body line', () => {
  const c = data(SRC);
  assert.deepEqual(
    c.items.map((it: any) => it.line),
    [1, 2],
  );
  assert.ok(c.items.every((it: any) => !('value' in it)));
});
