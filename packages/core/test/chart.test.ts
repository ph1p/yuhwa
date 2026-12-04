import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, parse } from '../src/index.ts';
import { chartKind } from '../src/plugins/chart.ts';

const BAR = `chart c "Traffic" [type: donut, unit: %] {
  EU: 46
  // a comment stays
  US [green]: 31
  APAC: 23 [blue]
}
`;

const RADAR = `chart r [type: radar, max: 5] {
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
  return chartKind.parts!(d.panels[0].data as any);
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
  assert.equal(chartKind.adds, 'item');
});

test('chart: sets the label, value and colour in place', () => {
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
  assert.match(down.source, /\{\n {2}US \[green\]: 31\n {2}\/\/ a comment stays\n {2}EU: 46\n/);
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
  const odd = parts('chart r [type: radar] {\n  axes: text, a, a\n  S: 1, 2, 3\n}\n');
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
  const noAxes = 'chart r [type: radar] {\n  S: 1, 2, 3\n}\n';
  assert.match(set('axes', 'axes', 'a, b, c', noAxes), /\{\n {2}axes: a, b, c\n {2}S: 1, 2, 3\n/);
});
