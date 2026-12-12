import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, layout, render } from '../src/index.ts';
import { readFileSync } from 'node:fs';
import type { Box } from '../src/index.ts';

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

test('a group that starts a layer later follows the group it hangs off', () => {
  // pay sits alone at the head of its last layer; that must not lift it above ord
  const group = (id: string, a: string, b: string) => `group ${id} {\n  ${a}\n  ${b}\n}\n`;
  const src =
    'direction: right\ngw\n' +
    group('id', 'auth', 'authdb') +
    group('cat', 'catalog', 'catalogdb') +
    group('ord', 'orders', 'ordersdb') +
    group('pay', 'payments', 'paymentsdb') +
    'gw -> auth, catalog, orders\nauth -> authdb\ncatalog -> catalogdb\ncatalog -> redis\n' +
    'orders -> ordersdb\norders -> payments -> paymentsdb\npayments -> stripe\norders, payments --> kafka\n';
  const L = layout(parse(src));
  const y = (g: string) => L.groups.find((x) => x.id === g)!.y;
  assert.ok(y('cat') < y('ord') && y('ord') < y('pay'), `cat ${y('cat')}, ord ${y('ord')}, pay ${y('pay')}`);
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
  assert.match(render(src).svg, /<tspan x="[\d.]+" y="[\d.]+"[^>]*>vps · /);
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
  const L = layout(parse(`${src}layout {\n  align: web, api, db\n  align left: queue, worker\n}\n`));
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
    'lb -> api\ncron -> billing\nlayout {\n  align left: edge, app\n}\n';
  const L = layout(parse(src));
  const g = (id: string) => L.groups.find((x) => x.id === id)!;
  assert.equal(g('edge').x, g('app').x);
  assert.equal(L.nodes.get('dns')!.x, L.nodes.get('lb')!.x);
});

test('align top or bottom in a down diagram puts nodes in one rank', () => {
  const L = layout(
    parse('direction: down\na -> b\na -> c -> d\nx [shape: cylinder]\nlayout {\n  align bottom: b, d, x\n}\n'),
  );
  const bottom = (id: string) => L.nodes.get(id)!.y + L.nodes.get(id)!.h;
  assert.equal(bottom('b'), bottom('d'));
  assert.equal(bottom('d'), bottom('x'));
});

const inset = (src: string, gid = 'g') => {
  const L = layout(parse(src));
  const g = L.groups.find((x) => x.id === gid)!;
  const ns = [...L.nodes.values()].filter((n) => ['a', 'b'].includes(n.id));
  const x0 = Math.min(...ns.map((n) => n.x));
  const y0 = Math.min(...ns.map((n) => n.y));
  const x1 = Math.max(...ns.map((n) => n.x + n.w));
  const y1 = Math.max(...ns.map((n) => n.y + n.h));
  return { top: y0 - g.y, right: g.x + g.w - x1, bottom: g.y + g.h - y1, left: x0 - g.x, L };
};

test('group padding works like CSS shorthand', () => {
  const base = inset('group g {\n  a\n  b\n}\n');
  assert.equal(base.left, 18);
  assert.equal(base.right, 18);
  assert.equal(base.bottom, 18);
  const head = base.top - 18;
  const one = inset('group g [padding: 30] {\n  a\n  b\n}\n');
  assert.deepEqual([one.top - head, one.right, one.bottom, one.left], [30, 30, 30, 30]);
  const two = inset('group g [padding: 8 40] {\n  a\n  b\n}\n');
  assert.deepEqual([two.top - head, two.right, two.bottom, two.left], [8, 40, 8, 40]);
  const four = inset('group g [padding: 4 12 20 28] {\n  a\n  b\n}\n');
  assert.deepEqual([four.top - head, four.right, four.bottom, four.left], [4, 12, 20, 28]);
  const cls = inset('.roomy [padding: 32]\ngroup g .roomy {\n  a\n  b\n}\n');
  assert.equal(cls.left, 32);
});

test('padded groups keep their neighbours clear', () => {
  for (const dir of ['right', 'down', 'left', 'up']) {
    const src = `direction: ${dir}\nx -> a\na -> b\nb -> y\nz\ngroup g [padding: 60 50] {\n  a\n  b\n}\n`;
    const { L } = inset(src);
    const g = L.groups[0];
    for (const id of ['x', 'y', 'z']) {
      assert.ok(!overlap(L.nodes.get(id)!, g), `${dir}: ${id} inside padded group`);
    }
  }
});

test('group gap spaces only its own members and nested groups inherit it', () => {
  const gapOf = (src: string, a = 'a', b = 'b') => {
    const L = layout(parse(src));
    const [p, q] = [L.nodes.get(a)!, L.nodes.get(b)!].sort((m, n) => m.y - n.y);
    return q.y - (p.y + p.h);
  };
  const base = gapOf('group g {\n  a\n  b\n}\nc\nd\n');
  const wide = 'group g [gap: 80] {\n  a\n  b\n}\nc\nd\n';
  assert.ok(gapOf(wide) > base + 30, `${gapOf(wide)} vs ${base}`);
  assert.equal(gapOf(wide, 'c', 'd'), gapOf('group g {\n  a\n  b\n}\nc\nd\n', 'c', 'd'));
  const nested = 'group g [gap: 80] {\n  group h {\n    a\n    b\n  }\n}\n';
  assert.ok(gapOf(nested) > base + 30, `${gapOf(nested)} vs ${base}`);
  const tight = 'group g [gap: 4] {\n  a\n  b\n}\n';
  assert.ok(gapOf(tight) < base, `${gapOf(tight)} vs ${base}`);
});

test("a group's lone align lines up its members on that side and keeps their ranks", () => {
  const src = (dir: string, side: string) =>
    `direction: ${dir}\ngroup g [align: ${side}] {\n  a "A"\n  b "Bee\\nmore\\nlines" [width: 200]\n  c "C"\n}\na -> c\n`;
  const edge = {
    left: (n: Box) => n.x,
    right: (n: Box) => n.x + n.w,
    top: (n: Box) => n.y,
    bottom: (n: Box) => n.y + n.h,
  };
  for (const dir of ['down', 'right']) {
    const free = layout(parse(src(dir, 'center')));
    const rankOf = (L: typeof free, id: string) => (dir === 'down' ? L.nodes.get(id)!.y : L.nodes.get(id)!.x);
    for (const side of ['left', 'right', 'top', 'bottom'] as const) {
      const L = layout(parse(src(dir, side)));
      const [a, b, c] = ['a', 'b', 'c'].map((id) => L.nodes.get(id)!);
      assert.notEqual(rankOf(L, 'a'), rankOf(L, 'c'), `${dir} ${side}: a -> c lost its rank step`);
      assert.equal(rankOf(L, 'c'), rankOf(free, 'c'), `${dir} ${side}: c changed rank`);
      // the side across the members' rows: a row's outer edge; along it: every member
      const across = (dir === 'down') === (side === 'left' || side === 'right');
      const row = (ns: Box[]) => (side === 'left' || side === 'top' ? Math.min : Math.max)(...ns.map(edge[side]));
      if (across) {
        assert.equal(row([a, b]), row([c]), `${dir} ${side}`);
      } else {
        assert.equal(edge[side](a), edge[side](b), `${dir} ${side}`);
      }
    }
  }
});

test('group gap also spaces ranks joined by its own edges', () => {
  const step = (src: string) => {
    const L = layout(parse(src));
    return L.nodes.get('b')!.y - (L.nodes.get('a')!.y + L.nodes.get('a')!.h);
  };
  const chain = (p: string) => `direction: down\ngroup g ${p} {\n  a -> b\n}\n`;
  assert.equal(step(chain('[gap: 120]')), 120);
  assert.equal(step(chain('[gap: 4]')), 20);
  assert.ok(step(chain('')) > 60);
  // an outside edge across the same ranks keeps the rank gap
  assert.equal(step(chain('[gap: 4]') + 'x -> y\n'), step(chain('')));
});

test('group align and gap still apply to members pinned in the layout block', () => {
  const src = `direction: right
group g [gap: 40, align: left] {
  a "A"
  b "Bee wide"
  c "C"
}
layout {
  a at 100 0
  b at 130 90
  c at 112 170
}
`;
  const L = layout(parse(src));
  const [a, b, c] = ['a', 'b', 'c'].map((id) => L.nodes.get(id)!);
  assert.deepEqual([a.x, b.x, c.x], [100, 100, 100]);
  assert.equal(a.y, 0);
  assert.equal(b.y, a.y + a.h + 40);
  assert.equal(c.y, b.y + b.h + 40);
});

const team = `direction: right
group web "Web team" {
  site "Marketing site"
  shop "Shop frontend"
}
group platform "Platform team" [meta: 4 people] {
  gw "API gateway"
  auth "Auth"
}
group data "Data team" [meta: 3 people] {
  wh "Warehouse" [shape: cylinder]
  bi "Dashboards"
}
site, shop -> gw
gw -> auth
gw ..> wh: events
wh -> bi`;

for (const dir of ['right', 'down']) {
  test(`sibling groups do not overlap (${dir})`, () => {
    const r = render(team.replace('direction: right', `direction: ${dir}`));
    const gs = r.layout.groups;
    for (let i = 0; i < gs.length; i++) {
      for (let j = i + 1; j < gs.length; j++) {
        assert.ok(!overlap(gs[i], gs[j]), `${gs[i].id} overlaps ${gs[j].id}`);
      }
    }
  });
}

test('edge labels stay off group headers', () => {
  const r = render(team);
  const label = r.layout.edges.find((e) => e.decl.label === 'events')!.label!;
  for (const g of r.layout.groups) {
    const header = { x: g.x, y: g.y, w: g.w, h: 28 };
    assert.ok(!overlap(label, header), `label sits on ${g.id} header`);
  }
});

test('a loose note sits next to its anchor', () => {
  const r = render(
    'curve: straight\na "Input" -> b "Parse" -> c "Layout" -> d "Render" -> e "SVG"\nnote "same input" [shape: note]\nd -- note: [style: dotted, constraint: false]',
  );
  const d = r.layout.nodes.get('d')!;
  const note = r.layout.nodes.get('note')!;
  const dist = Math.hypot(d.x + d.w / 2 - (note.x + note.w / 2), d.y + d.h / 2 - (note.y + note.h / 2));
  assert.ok(dist < 200, `note is ${Math.round(dist)}px away`);
});

test('padding: 0 draws the title at the frame edge, not 24px in', () => {
  const { svg } = render('title: Hello\npadding: 0\na -> b');
  const [, top] = svg.match(/viewBox="[\d.-]+ ([\d.-]+)/)!;
  const [, titleX, titleY] = svg.match(/<text x="([\d.-]+)" y="([\d.-]+)"[^>]*font-weight="650"/)!;
  assert.equal(Number(titleX), 0);
  assert.ok(Number(titleY) < 0, `title baseline ${titleY} must sit above the nodes (frame top ${top})`);
});
