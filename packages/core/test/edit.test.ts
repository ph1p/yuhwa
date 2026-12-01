import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parse,
  addEdge,
  addNode,
  removeElement,
  render,
  writeLayout,
  setProp,
  setLabel,
  setSetting,
  setPartTone,
  setTrailingProp,
  lineStyle,
} from '../src/index.ts';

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

test('setProp quotes values with quotes and parens', () => {
  for (const v of ["it's", 'say "hi"', 'a (b', 'x)']) {
    const s = setProp('a [red] -> b', { kind: 'edge', id: parse('a [red] -> b').edges[0].key }, 'tooltip', v);
    const d = parse(s);
    assert.equal(d.edges.length, 1, s);
    assert.equal(d.edges[0].props.tooltip, v, s);
  }
});

test('setProp adds, changes and removes props in place', () => {
  let s = 'api "API" // the api\n';
  s = setProp(s, { kind: 'node', id: 'api' }, 'color', 'blue');
  assert.equal(s, 'api "API" [blue] // the api\n');
  s = setProp(s, { kind: 'node', id: 'api' }, 'shape', 'hexagon');
  assert.equal(parse(s).nodes.get('api')!.props.shape, 'hexagon');
  s = setProp(s, { kind: 'node', id: 'api' }, 'color', null);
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
  let s = setProp('user "You" -> app\n', { kind: 'node', id: 'user' }, 'color', 'red');
  assert.equal(s, 'user "You" [red] -> app\n');
  s = setProp(s, { kind: 'node', id: 'user' }, 'shape', 'circle');
  assert.equal(s, 'user "You" [red, shape: circle] -> app\n');
  assert.equal(parse(s).edges.length, 1);
});

test('setProp on colon-less edges adds and removes the colon', () => {
  let s = setProp('a -> b\n', { kind: 'edge', id: 'a->b' }, 'style', 'dashed');
  assert.equal(s, 'a -> b: [style: dashed]\n');
  assert.equal(parse(s).edges[0].props.style, 'dashed');
  s = setProp(s, { kind: 'edge', id: 'a->b' }, 'style', null);
  assert.equal(s, 'a -> b\n');
  s = setProp('a -> b: go\n', { kind: 'edge', id: 'a->b' }, 'color', 'red');
  assert.equal(s, 'a -> b: go [red]\n');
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
  for (const t of ['x // y', 'see .cls', "it's", 'v1.2 ok']) {
    assert.equal(parse(S('a -> b\n', t)).edges[0].label, t);
  }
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

test('setTrailingProp adds, replaces and removes one prop', () => {
  assert.equal(setTrailingProp('branch feat', 'color', 'pink'), 'branch feat [pink]');
  assert.equal(setTrailingProp('commit "a" [highlight]', 'color', 'red'), 'commit "a" [highlight, red]');
  // `tone` is the old name of `color`
  assert.equal(setTrailingProp('commit [tone: red]', 'color', '#00ff00'), 'commit [#00ff00]');
  assert.equal(setTrailingProp('commit [red]', 'tone', null), 'commit');
  assert.equal(setTrailingProp('x', 'color', 'rgb(1, 2, 3)'), 'x [rgb(1, 2, 3)]');
});

test('hex and css colours work as colors and pass lint', () => {
  const d = parse('a [tone: #ff8800]\ng [tone: #123] {\n  b\n}\n');
  assert.deepEqual(d.diagnostics, []);
  assert.match(render('a [tone: #ff8800]\n').svg, /#ff8800/i);
  const css = parse(
    'a [rgb(255, 136, 0)]\nb [hsl(210 80% 50%), bold]\nc [rebeccapurple]\nd [color: #0f0a]\na -> b: go [color: tomato]\n',
  );
  assert.deepEqual(css.diagnostics, []);
  assert.equal(css.nodes.get('a')!.props.color, 'rgb(255, 136, 0)');
  assert.equal(css.nodes.get('b')!.props.color, 'hsl(210 80% 50%)');
  assert.equal(css.nodes.get('c')!.props.color, 'rebeccapurple');
  const svg = render('a [rgb(255, 136, 0)]\nc [rebeccapurple]\n').svg;
  assert.match(svg, /#ff8800/i);
  assert.match(svg, /#663399/i);
  assert.match(
    parse('a [colr: red]\nb [color: blurple]\n')
      .diagnostics.map((x) => x.message)
      .join('\n'),
    /Unknown color "blurple"/,
  );
});

test('setPartTone colours panel parts and leaves the rest alone', () => {
  const tl = 'timeline t {\n  Jan: Design\n  Feb [blue]: Build\n  12:30: deploy\n}\n';
  assert.match(setPartTone(tl, 't', 'Jan', 'red'), /Jan \[red\]: Design/);
  assert.match(setPartTone(tl, 't', 'Feb', null), /\n  Feb: Build/);
  assert.match(setPartTone(tl, 't', '12:30', '#123456'), /12:30 \[#123456\]: deploy/);
  assert.equal(setPartTone(tl, 't', 'nope', 'red'), tl);
  assert.equal(setPartTone('timeline t { Jan: A }\n', 't', 'Jan', 'red'), 'timeline t { Jan: A }\n');

  const ch = 'chart c {\n  "A": 3\n  "B": 4%\n}\n';
  assert.match(setPartTone(ch, 'c', 'i2', '#123456'), /"B" \[#123456\]: 4%/);

  const seq = 'sequence s {\n  participant a, b\n  a -> b: hi\n  b -> a\n  note a: hm\n}\n';
  let out = setPartTone(seq, 's', 'a', 'red');
  assert.match(out, /participant a, b\n {2}participant a \[red\]/);
  out = setPartTone(out, 's', 'm1', 'blue');
  assert.match(out, /a -> b: hi \[blue\]/);
  out = setPartTone(out, 's', 'm2', 'green');
  assert.match(out, /b -> a: \[green\]/);
  assert.match(setPartTone(out, 's', 'm2', null), /b -> a\n/);
  assert.match(setPartTone(seq, 's', 'note1', 'purple'), /note a: hm \[purple\]/);
  assert.deepEqual(parse(out).diagnostics, []);

  const git = 'git g {\n  commit "init"\n  branch feat\n  commit\n}\n';
  assert.match(setPartTone(git, 'g', 'feat', 'pink'), /branch feat \[pink\]/);
});

test('setProp drops the flags a style value replaces', () => {
  const src = 'legacy <- orders: export [dotted, red, constraint: false]\n';
  const id = parse(src).edges[0].key;
  const s = setProp(src, { kind: 'edge', id }, 'style', 'dashed');
  assert.equal(s, 'legacy <- orders: export [red, constraint: false, style: dashed]\n');
  assert.equal(parse(setProp(s, { kind: 'edge', id }, 'curve', 'straight')).edges[0].props.curve, 'straight');
  assert.equal(
    setProp('a [dashed]\n', { kind: 'node', id: 'a' }, 'border-style', 'solid'),
    'a [border-style: solid]\n',
  );
});

test('lineStyle reads style values and flags alike', () => {
  assert.equal(lineStyle({ dotted: 'true' }), 'dotted');
  assert.equal(lineStyle({ 'border-style': 'dashed' }), 'dashed');
  assert.equal(lineStyle({ style: 'solid', dashed: 'true' }, 'style'), 'solid');
  assert.equal(lineStyle({}), undefined);
});

test('edge-color and edge-width as a setting and a panel prop', () => {
  const strokes = (s: string) => new Set(s.match(/stroke="#[0-9a-f]+"/g));
  const plain = render('a -> b\n').svg;
  const inked = render('edge-color: #ff0000\nedge-width: 3\na -> b\n');
  assert.deepEqual(inked.diagnostics, []);
  assert.ok(strokes(inked.svg).has('stroke="#ff0000"') && !strokes(plain).has('stroke="#ff0000"'));
  const seq = render('sequence s [edge-color: #ff0000] {\n  a -> b: hi\n}\n');
  assert.deepEqual(seq.diagnostics, []);
  assert.match(seq.svg, /<path d="M[^"]*H[^"]*" stroke="#ff0000"/);
});

test('edits keep the last prop of an unclosed bracket', () => {
  assert.equal(setProp('a [shape: cylinder', { kind: 'node', id: 'a' }, 'color', 'red'), 'a [shape: cylinder, red]');
});

test('edits keep CRLF line endings', () => {
  const src = 'a\r\nb [shape: box]\r\n';
  const crlfOnly = (s: string) => assert.ok(!/(^|[^\r])\n/.test(s), JSON.stringify(s));
  crlfOnly(setProp(src, { kind: 'node', id: 'b' }, 'color', 'red'));
  crlfOnly(setProp(src, { kind: 'node', id: 'a' }, 'color', 'red'));
  crlfOnly(setSetting(src, 'title', 'x'));
  crlfOnly(setLabel(src, { kind: 'node', id: 'b' }, 'B'));
  crlfOnly(writeLayout(src, { nodes: { a: { x: 1, y: 2 } }, edges: {} }));
});

test('setSetting leaves `key: value` lines inside a { } body alone', () => {
  assert.equal(
    setSetting('a\nchart c {\ntitle: Sales\n}\n', 'title', 'New'),
    'title: New\na\nchart c {\ntitle: Sales\n}\n',
  );
  assert.equal(
    setSetting('theme t {\nbackground: red\n}\nbackground: white\n', 'background', 'blue'),
    'theme t {\nbackground: red\n}\nbackground: blue\n',
  );
});

test('addEdge appends an edge once', () => {
  const src = 'a\nb\n';
  assert.equal(addEdge(src, { from: 'a', to: 'b' }), 'a\nb\na -> b\n');
  assert.equal(addEdge('a -> b\n', { from: 'a', to: 'b' }), 'a -> b\n');
});

test('addNode declares a node, inside a group and connected when asked', () => {
  const src = 'a "A"\ngroup g "G" {\n  b\n}\n';
  assert.equal(addNode(src, { id: 'c', label: 'New' }), 'a "A"\ngroup g "G" {\n  b\n}\nc "New"\n');
  assert.equal(addNode(src, { id: 'c', from: 'a' }), 'a "A"\ngroup g "G" {\n  b\n}\nc\na -> c\n');
  // the edge stays inside only when its source is a member too
  assert.equal(addNode(src, { id: 'c', from: 'b', group: 'g' }), 'a "A"\ngroup g "G" {\n  b\n  c\n  b -> c\n}\n');
  const out = addNode(src, { id: 'c', from: 'a', group: 'g' });
  assert.equal(out, 'a "A"\ngroup g "G" {\n  b\n  c\n}\na -> c\n');
  assert.equal(parse(out).nodes.get('a')!.group, undefined);
  assert.equal(parse(out).nodes.get('c')!.group, 'g');
  // before the layout block
  assert.match(addNode('a\n\nlayout {\n  a at 0 0\n}\n', { id: 'b' }), /^a\nb\n\nlayout/);
});

test('removeElement drops a removed node or group from align lines', () => {
  const src = 'a\nb\nc\ngroup g "G" {\n  d\n}\n\nlayout {\n  align left a b g\n  align c a\n}\n';
  const node = removeElement(src, { kind: 'node', id: 'a' });
  assert.match(node, /align left b g/);
  assert.doesNotMatch(node, /align c/);
  assert.match(removeElement(src, { kind: 'group', id: 'g' }), /align left a b\n/);
});

test('removeElement cuts nodes, edges, groups and panels out of the source', () => {
  const src = 'a "A" [red]\nb\na -> b\nb -> c: hi\n\nlayout {\n  a at 10 20\n}\n';
  // the node, its edges and its layout line; c was only declared by an edge and stays
  assert.equal(removeElement(src, { kind: 'node', id: 'b' }), 'a "A" [red]\nc\n\nlayout {\n  a at 10 20\n}\n');
  assert.equal(removeElement(src, { kind: 'node', id: 'a' }), 'b\nb -> c: hi\n');
  const e = parse(src).edges[1].key;
  assert.equal(removeElement(src, { kind: 'edge', id: e }), 'a "A" [red]\nb\na -> b\n\nlayout {\n  a at 10 20\n}\n');
  // a chain cannot lose one link
  const chain = 'a -> b -> c\n';
  assert.equal(removeElement(chain, { kind: 'edge', id: parse(chain).edges[0].key }), chain);
  assert.equal(removeElement('a, b [red]\n', { kind: 'node', id: 'a' }), 'a, b [red]\n');
  // a group unwraps: its members stay, dedented
  assert.equal(removeElement('group g "G" {\n  a\n  b -> a\n}\nc\n', { kind: 'group', id: 'g' }), 'a\nb -> a\nc\n');
  const panel = 'a\n\nkanban k {\n  Todo\n    - x\n}\n\nb\n';
  assert.equal(removeElement(panel, { kind: 'panel', id: 'k' }), 'a\n\nb\n');
});

test('setProp writes a flag on a prop line as `key: true`', () => {
  const src = 'web "Web app" .svc\n  sub: Next.js\napi "API" .svc\n';
  const out = setProp(src, { kind: 'node', id: 'web' }, 'italic', 'true', parse(src));
  assert.match(out, /^  italic: true$/m);
  assert.doesNotMatch(out, /: v$/m);
});
