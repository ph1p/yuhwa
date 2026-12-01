import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, layout, render } from '../src/index.ts';
import { readFileSync } from 'node:fs';

const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

for (const dir of ['right', 'down', 'left', 'up']) {
  test(`no node overlap (${dir})`, () => {
    const src =
      `direction: ${dir}\n` +
      readFileSync(new URL('./fixtures/checkout.yu', import.meta.url), 'utf8').replace(/^direction:.*$/m, '');
    const L = layout(parse(src));
    const ns = [...L.nodes.values()];
    for (let i = 0; i < ns.length; i++) {
      for (let j = i + 1; j < ns.length; j++) {
        assert.ok(!overlap(ns[i], ns[j]), `${ns[i].id} overlaps ${ns[j].id}`);
      }
    }
  });
}

test('non-members stay outside groups', () => {
  const L = layout(parse('a -> b -> c\na -> d -> c\ngroup g {\n  b\n  c\n}\n'));
  const g = L.groups.find((x) => x.id === 'g')!;
  for (const id of ['a', 'd']) {
    assert.ok(!overlap(L.nodes.get(id)!, g), `${id} inside group`);
  }
});

test('pinned positions are respected', () => {
  const L = layout(parse('a -> b\nlayout {\n  a at 300 40\n}\n'));
  const a = L.nodes.get('a')!;
  assert.equal(a.x, 300);
  assert.equal(a.y, 40);
  assert.ok(a.pinned);
});

test('render is deterministic and well-formed', () => {
  const src = 'x "Hello" -> y "World": label';
  const a = render(src).svg;
  assert.equal(a, render(src).svg);
  assert.match(a, /^<svg[\s\S]*<\/svg>$/);
  assert.ok(!/NaN|undefined/.test(a));
});

test('every theme renders', () => {
  for (const theme of ['paper', 'midnight', 'blueprint', 'mono', 'pastel']) {
    const svg = render('a -> b', { theme }).svg;
    assert.ok(!/NaN|undefined/.test(svg), theme);
  }
});

test('diagram settings override the theme', () => {
  const L = layout(parse('background: amber-50\ngrid: true\nfont: Georgia\nshadow: off\na -> b'));
  assert.equal(L.theme.background, '#fffbeb');
  assert.ok(L.theme.grid);
  assert.match(L.theme.font, /^Georgia/);
  assert.equal(L.theme.shadow, null);
  assert.equal(layout(parse('a -> b')).theme.shadow !== null, true);
});

test('sibling groups keep one order across layers (no runaway height)', () => {
  const src = `group g0 {\n  n4\n  n6\n  n8\n  n10\n  n12\n}\ngroup g1 {\n  n11\n  n13\n  n15\n  n19\n}\nn4 -> n11\nn10 -> n13\nn13 -> n11\nn13 -> n8\nn6 -> n12\nn15 -> n19\n`;
  const b = layout(parse(src)).bounds;
  assert.ok(b.h < 1200 && b.w < 1200, `bounds ${b.w}x${b.h}`);
});

test('interleaved groups with cross edges stay bounded and apart', () => {
  let seed = 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const n = 40;
  const lines: string[] = [];
  for (let g = 0; g < 4; g++) {
    lines.push(`group g${g} {`);
    for (let i = g; i < n; i += 4) {
      lines.push(`  n${i}`);
    }
    lines.push('}');
  }
  for (let i = 1; i < n; i++) {
    lines.push(`n${Math.floor(rnd() * i)} -> n${i}`);
  }
  for (let k = 0; k < 10; k++) {
    lines.push(`n${Math.floor(rnd() * n)} -> n${Math.floor(rnd() * n)}`);
  }
  const L = layout(parse(lines.join('\n')));
  assert.ok(L.bounds.w < 5000 && L.bounds.h < 5000, `bounds ${L.bounds.w}x${L.bounds.h}`);
  const gs = L.groups;
  for (let i = 0; i < gs.length; i++) {
    for (let j = i + 1; j < gs.length; j++) {
      assert.ok(!overlap(gs[i], gs[j]), `${gs[i].id} overlaps ${gs[j].id}`);
    }
  }
});

test('an edge label inside a filled group keeps the group tint behind it', () => {
  const { svg, layout } = render('group g "G" [blue] {\n  a -> b: calls\n}', { theme: 'midnight' });
  const fill = layout.groups[0].style.fill;
  const chip = svg.match(/<rect [^>]*fill="#0d1117"\/>\s*<rect [^>]*fill="([^"]+)"\/>\s*<text[^>]*><tspan[^>]*>calls/);
  assert.ok(chip, 'label chip followed by a tint rect');
  assert.equal(chip[1], fill);
});

test('a long group label widens the group when the space is free', () => {
  const src =
    'group vps "vps · Ubuntu 24.04 · no agent installed, a really long label here" [meta: /opt/landfall] {\n  a "A"\n}\n';
  const L = layout(parse(src));
  const g = L.groups[0];
  const a = L.nodes.get('a')!;
  // wider than its one member needs, and one line
  assert.ok(g.w > a.w + 200, `group is ${g.w} wide`);
  assert.equal(g.lines, undefined);
  const svg = render(src).svg;
  assert.match(svg, /no agent installed, a really long label here<\/text>/);
});

test('a group label wraps when neighbours leave no room', () => {
  const src =
    'direction: down\ntop "Top"\nl "Left"\ngroup mid "vps · Ubuntu 24.04 · no agent installed, a really long label here" [meta: /opt/landfall] {\n  a "A"\n}\nr "Right"\ntop -> l\ntop -> a\ntop -> r\n';
  const L = layout(parse(src));
  const g = L.groups[0];
  assert.ok(g.lines && g.lines.length > 1, 'label wraps');
  assert.ok(g.header! > 26, 'header grows');
  for (const id of ['top', 'l', 'r']) {
    assert.ok(!overlap(L.nodes.get(id)!, g), `${id} inside group`);
  }
  assert.match(render(src).svg, /<tspan x="[\d.]+" y="[\d.]+">vps · /);
});

test('sibling groups widened for their labels do not overlap', () => {
  const src =
    'direction: down\ntop "Top"\ngroup one "one · a long label that overflows the box quite a bit" [meta: /srv] {\n  a "A"\n}\ngroup two "two · also with a long label right here" {\n  b "B"\n}\ntop -> a\ntop -> b\n';
  const [one, two] = layout(parse(src)).groups;
  assert.ok(!overlap(one, two), 'groups overlap');
});

test('a nested group widened for its title leaves room for its parent around it', () => {
  const r = render(
    'direction: down\ngroup g0 "x" {\n  group g1 "x with a really long title that wraps" {\n    n4 "x"\n  }\n}\nn0 "zz"',
  );
  const n0 = r.layout!.nodes.get('n0')!;
  const g0 = r.layout!.groups.find((g) => g.id === 'g0')!;
  assert.ok(g0.x + g0.w <= n0.x || n0.x + n0.w <= g0.x, `g0 ends at ${g0.x + g0.w}, n0 starts at ${n0.x}`);
});

test('merge joins fan-in edges into one trunk with one arrow head', () => {
  const src = 'direction: right\nmerge: in\na, b, c -> t\n';
  const L = layout(parse(src));
  const heads = L.edges.flatMap((e) => e.heads);
  assert.equal(heads.length, 1);
  const ends = new Set(L.edges.map((e) => `${e.end.x},${e.end.y}`));
  assert.equal(ends.size, 1);
  // without merge every edge keeps its own head and port
  const plain = layout(parse('direction: right\na, b, c -> t\n'));
  assert.equal(plain.edges.flatMap((e) => e.heads).length, 3);
  assert.equal(new Set(plain.edges.map((e) => `${e.end.x},${e.end.y}`)).size, 3);
});

test('merge joins fan-out edges and keeps differently styled edges apart', () => {
  const L = layout(parse('direction: right\nmerge: out\ns -> a, b\ns -> c: [dashed]\n'));
  const starts = (keys: string[]) => new Set(L.edges.filter((e) => keys.includes(e.decl.to)).map((e) => e.start.y));
  assert.equal(starts(['a', 'b']).size, 1);
  assert.equal(starts(['a', 'b', 'c']).size, 2);
  assert.equal(L.edges.flatMap((e) => e.heads).length, 3);
});

test('merge on an edge overrides the setting', () => {
  const off = layout(parse('direction: right\nmerge: in\na -> t\nb -> t: [merge: none]\n'));
  assert.equal(off.edges.flatMap((e) => e.heads).length, 2);
  const on = layout(parse('direction: right\na -> t: [merge: both]\nb -> t: [merge: both]\n'));
  assert.equal(on.edges.flatMap((e) => e.heads).length, 1);
});

test('merge on a node or group sets it for the edges that end there', () => {
  const heads = (src: string) => layout(parse(`direction: right\n${src}`)).edges.flatMap((e) => e.heads).length;
  assert.equal(heads('a, b, c -> t\nt [merge: in]\n'), 1);
  // `in` on the source node does not touch its outgoing ends
  assert.equal(heads('a, b, c -> t\na [merge: in]\n'), 3);
  assert.equal(heads('group g [merge: in] {\n  t\n}\na, b, c -> t\n'), 1);
  // the node wins over its group, the group over the setting
  assert.equal(heads('merge: in\ngroup g [merge: none] {\n  t [merge: in]\n}\na, b -> t\n'), 1);
  assert.equal(heads('merge: in\ngroup g [merge: none] {\n  t\n}\na, b -> t\n'), 2);
});

test('align props line up nodes and group members', () => {
  const src = 'direction: down\nweb -> api -> queue -> worker -> db\nadmin -> api\nweb -> cdn\n';
  const L = layout(parse(`${src}queue [align: left worker]\n`));
  assert.equal(L.nodes.get('queue')!.x, L.nodes.get('worker')!.x);
  const G = layout(
    parse('direction: right\ngroup g [align: center] {\n  a, b, c\n}\nx -> a\nx -> y -> b\nx -> y -> z -> c\n'),
  );
  const mid = (id: string) => G.nodes.get(id)!.y + G.nodes.get(id)!.h / 2;
  assert.ok(Math.abs(mid('a') - mid('b')) <= 1 && Math.abs(mid('b') - mid('c')) <= 1);
});

test('align lines up nodes across ranks on their centre or one edge', () => {
  const src = 'direction: down\nweb -> cdn\nweb -> api -> queue -> worker -> db\nadmin -> api\napi -> db\n';
  const L = layout(parse(`${src}layout {\n  align web api db\n  align left queue worker\n}\n`));
  const n = (id: string) => L.nodes.get(id)!;
  const mid = (id: string) => n(id).x + n(id).w / 2;
  // coordinates are rounded to whole pixels
  assert.ok(Math.abs(mid('web') - mid('api')) <= 1);
  assert.ok(Math.abs(mid('api') - mid('db')) <= 1);
  assert.equal(n('queue').x, n('worker').x);
});

test('align moves whole groups and keeps their insides', () => {
  const src =
    'direction: down\ngroup edge "Edge" {\n  dns -> lb\n}\ngroup app "App" {\n  api -> auth\n  api -> billing\n}\n' +
    'lb -> api\ncron -> billing\nlayout {\n  align left edge app\n}\n';
  const L = layout(parse(src));
  const g = (id: string) => L.groups.find((x) => x.id === id)!;
  assert.equal(g('edge').x, g('app').x);
  assert.equal(L.nodes.get('dns')!.x, L.nodes.get('lb')!.x);
});

test('align top or bottom in a down diagram puts nodes in one rank', () => {
  const L = layout(
    parse('direction: down\na -> b\na -> c -> d\nx [shape: cylinder]\nlayout {\n  align bottom b d x\n}\n'),
  );
  const bottom = (id: string) => L.nodes.get(id)!.y + L.nodes.get(id)!.h;
  assert.equal(bottom('b'), bottom('d'));
  assert.equal(bottom('d'), bottom('x'));
});
