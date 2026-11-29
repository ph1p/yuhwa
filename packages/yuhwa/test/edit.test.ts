import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, writeLayout, setProp, setLabel, setSetting } from '../src/index.ts';

test('writeLayout appends, round-trips and removes', () => {
  const src = 'a -> b\n';
  const d = parse(src);
  d.layout.nodes.a = { x: 16, y: 24 };
  d.layout.edges['a->b'] = { via: [{ x: 100, y: 50 }], ports: ['bottom', 'auto'] };
  const out = writeLayout(src, d.layout, d);
  assert.match(out, /layout \{/);
  const d2 = parse(out);
  assert.deepEqual(d2.layout.nodes.a, { x: 16, y: 24 });
  assert.deepEqual(d2.layout.edges['a->b'].via, [{ x: 100, y: 50 }]);
  assert.deepEqual(d2.layout.edges['a->b'].ports, ['bottom', 'auto']);
  // rewriting is idempotent
  assert.equal(writeLayout(out, d2.layout, d2), out);
  // clearing removes the block
  const cleared = writeLayout(out, { nodes: {}, edges: {} });
  assert.doesNotMatch(cleared, /layout/);
  assert.equal(cleared.trim(), 'a -> b');
});

test('setProp adds, changes and removes props in place', () => {
  let s = 'api "API" // the api\n';
  s = setProp(s, { kind: 'node', id: 'api' }, 'tone', 'blue');
  assert.equal(s, 'api "API" [tone: blue] // the api\n');
  s = setProp(s, { kind: 'node', id: 'api' }, 'shape', 'hexagon');
  assert.equal(parse(s).nodes.get('api')!.props.shape, 'hexagon');
  s = setProp(s, { kind: 'node', id: 'api' }, 'tone', null);
  s = setProp(s, { kind: 'node', id: 'api' }, 'shape', null);
  assert.equal(s, 'api "API" // the api\n');
});

test('setProp declares implicit nodes', () => {
  const s = setProp('a -> b\n', { kind: 'node', id: 'b' }, 'shape', 'circle');
  assert.equal(parse(s).nodes.get('b')!.props.shape, 'circle');
  assert.equal(parse(s).edges.length, 1);
});

test('setProp on edges', () => {
  const d = parse('a -> b: x\n');
  const s = setProp('a -> b: x\n', { kind: 'edge', id: d.edges[0].key }, 'style', 'dashed');
  assert.equal(parse(s).edges[0].props.style, 'dashed');
  assert.equal(parse(s).edges[0].label, 'x');
});

test('setSetting replaces or inserts', () => {
  assert.equal(setSetting('direction: right\na\n', 'direction', 'down'), 'direction: down\na\n');
  assert.match(setSetting('a\n', 'theme', 'mono'), /^theme: mono\n/);
  assert.equal(setSetting('theme: mono\na\n', 'theme', null), 'a\n');
});

test('setProp edits inline-declared nodes', () => {
  let s = setProp('user "You" -> app\n', { kind: 'node', id: 'user' }, 'tone', 'red');
  assert.equal(s, 'user "You" [tone: red] -> app\n');
  s = setProp(s, { kind: 'node', id: 'user' }, 'shape', 'circle');
  assert.equal(s, 'user "You" [tone: red, shape: circle] -> app\n');
  assert.equal(parse(s).edges.length, 1);
});

test('setProp on colon-less edges adds and removes the colon', () => {
  let s = setProp('a -> b\n', { kind: 'edge', id: 'a->b' }, 'style', 'dashed');
  assert.equal(s, 'a -> b: [style: dashed]\n');
  assert.equal(parse(s).edges[0].props.style, 'dashed');
  s = setProp(s, { kind: 'edge', id: 'a->b' }, 'style', null);
  assert.equal(s, 'a -> b\n');
  s = setProp('a -> b: go\n', { kind: 'edge', id: 'a->b' }, 'tone', 'red');
  assert.equal(s, 'a -> b: go [tone: red]\n');
});

test('setLabel rewrites node labels in place', () => {
  const S = (src: string, id: string, text: string) => setLabel(src, { kind: 'node', id }, text);
  assert.equal(S('a "Old" .c [fill: red]\n', 'a', 'New'), 'a "New" .c [fill: red]\n');
  assert.equal(S('a .c\n', 'a', 'Say "hi"'), 'a "Say \\"hi\\"" .c\n');
  assert.equal(parse(S('a .c\n', 'a', 'Say "hi"\\x')).nodes.get('a')!.label, 'Say "hi"\\x');
  assert.equal(S('a "A" -> b\n', 'a', 'B'), 'a "B" -> b\n');
  assert.equal(S('a "A" [x: 1]\n', 'a', ''), 'a [x: 1]\n');
  // implicit node: declared on a new line
  assert.equal(S('a -> b\n', 'b', 'Bee'), 'a -> b\nb "Bee"\n');
  // the label that wins is the one rewritten
  assert.equal(S('a "One"\na "Two" -> b\n', 'a', 'Three'), 'a "One"\na "Three" -> b\n');
});

test('setLabel rewrites edge labels', () => {
  const S = (src: string, text: string) => setLabel(src, { kind: 'edge', id: 'a->b' }, text);
  assert.equal(S('a -> b\n', 'calls'), 'a -> b: calls\n');
  assert.equal(S('a -> b: old .c [w: 2]\n', 'new label'), 'a -> b: new label .c [w: 2]\n');
  assert.equal(S('a -> b: [w: 2]\n', 'x'), 'a -> b: x [w: 2]\n');
  assert.equal(S('a -> b: "q"\n', 'plain'), 'a -> b: "plain"\n');
  assert.equal(S('a -> b: old\n', 'a [b] .c'), 'a -> b: "a [b] .c"\n');
  assert.equal(S('a -> b: old\n', ''), 'a -> b\n');
  assert.equal(S('a -> b: old .c\n', ''), 'a -> b: .c\n');
  for (const t of ['x // y', 'see .cls', "it's", 'v1.2 ok']) assert.equal(parse(S('a -> b\n', t)).edges[0].label, t);
});

test('setLabel rewrites group and panel titles', () => {
  const G = (src: string, id: string, text: string) => setLabel(src, { kind: 'group', id }, text);
  assert.equal(G('group g "Old" {\n  a\n}\n', 'g', 'New'), 'group g "New" {\n  a\n}\n');
  assert.equal(G('group g {\n  a\n}\n', 'g', 'New'), 'group g "New" {\n  a\n}\n');
  // a derived id is written out so references to it keep working
  assert.equal(G('group "My Team" {\n  a\n}\n', 'my-team', 'Others'), 'group my-team "Others" {\n  a\n}\n');
  assert.equal(G('group "My Team" {\n  a\n}\n', 'my-team', ''), 'group my-team {\n  a\n}\n');
  const src = 'sequence s "Flow" {\n  a -> b: hi\n}\n';
  const d = parse(src);
  if (d.panels.length) {
    assert.equal(setLabel(src, { kind: 'panel', id: 's' }, 'Login'), 'sequence s "Login" {\n  a -> b: hi\n}\n');
    assert.equal(setLabel(src, { kind: 'panel', id: 's' }, ''), 'sequence s {\n  a -> b: hi\n}\n');
  }
});
