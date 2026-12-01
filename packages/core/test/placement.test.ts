import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, layout, render } from '../src/index.ts';

type Box = { x: number; y: number; w: number; h: number };
const mid = (n: Box) => ({ x: n.x + n.w / 2, y: n.y + n.h / 2 });
const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const messages = (src: string) => render(src).diagnostics.map((d) => `${d.line}: ${d.message}`);

// where x lands next to b, on screen, for each placement prop
const SIDE: Record<string, (x: Box, b: Box) => boolean> = {
  below: (x, b) => mid(x).y > mid(b).y + b.h / 2,
  above: (x, b) => mid(x).y < mid(b).y - b.h / 2,
  'right-of': (x, b) => mid(x).x > mid(b).x + b.w / 2,
  'left-of': (x, b) => mid(x).x < mid(b).x - b.w / 2,
};

for (const dir of ['right', 'left', 'down', 'up']) {
  for (const key of Object.keys(SIDE)) {
    test(`${key} places a node on that side (${dir})`, () => {
      const d = parse(`direction: ${dir}\na -> b -> c\nx [${key}: b]\n`);
      const L = layout(d);
      const [x, b] = [L.nodes.get('x')!, L.nodes.get('b')!];
      assert.ok(SIDE[key](x, b), `x at ${JSON.stringify(mid(x))}, b at ${JSON.stringify(mid(b))}`);
      assert.deepEqual(d.diagnostics, []);
      const ns = [...L.nodes.values()];
      for (let i = 0; i < ns.length; i++) {
        for (let j = i + 1; j < ns.length; j++) {
          assert.ok(!overlap(ns[i], ns[j]), `${ns[i].id} overlaps ${ns[j].id}`);
        }
      }
    });
  }
}

test('rank puts a node in the same rank as another', () => {
  const L = layout(parse('a -> b -> c\nx [rank: b]\n'));
  assert.equal(mid(L.nodes.get('x')!).x, mid(L.nodes.get('b')!).x);
  const D = layout(parse('direction: down\na -> b -> c\nx [rank: c]\n'));
  assert.equal(mid(D.nodes.get('x')!).y, mid(D.nodes.get('c')!).y);
});

test('placement draws no edge', () => {
  const r = render('a -> b\nx [below: b]\n');
  assert.equal(r.layout.edges.length, 1);
});

test('placement works inside a group', () => {
  const src = 'group vps {\n  traefik -> app\n  journal [below: traefik]\n}\nfirewall -> traefik\n';
  const r = render(src);
  assert.deepEqual(r.diagnostics, []);
  const [j, t] = [r.layout.nodes.get('journal')!, r.layout.nodes.get('traefik')!];
  assert.ok(SIDE.below(j, t));
  assert.equal(mid(j).x, mid(t).x);
  const g = r.layout.groups.find((x) => x.id === 'vps')!;
  assert.ok(j.x >= g.x && j.y >= g.y && j.x + j.w <= g.x + g.w && j.y + j.h <= g.y + g.h, 'journal outside its group');
});

test('placement replaces the invisible edge', () => {
  const hack = render('a -> b\nb -> c\nx\nb -> x: [opacity: 0]\n').layout;
  const prop = render('a -> b\nb -> c\nx [right-of: b]\n').layout;
  assert.equal(mid(prop.nodes.get('x')!).x, mid(hack.nodes.get('x')!).x);
});

test('placement diagnostics carry the line and never throw', () => {
  assert.match(messages('a -> b\nx [below: zz]').join('\n'), /^2: below: unknown node "zz"/m);
  assert.match(messages('a -> b\nx [below: bb]').join('\n'), /did you mean "b"/);
  assert.match(messages('a\ngroup g {\n  a\n}\nx [above: g]').join('\n'), /^5: above: g names a group/m);
  assert.match(messages('a -> b\nx [below: x]').join('\n'), /^2: below: x places x next to itself/m);
  assert.match(
    messages('a -> b\nx [below: a, right-of: b]').join('\n'),
    /^2: x already has below: a, so right-of is ignored/m,
  );
  assert.match(messages('x [below: y]\ny [below: x]').join('\n'), /placement loop: /);
  assert.match(messages('x [rank: y]\ny [rank: x]').join('\n'), /placement loop: /);
  assert.match(messages('a -> b\nb [left-of: a]').join('\n'), /^2: b \[left-of: a\] cannot be met/m);
  for (const v of ['', ' ', '"a b"', 'a.b', '-1']) {
    assert.doesNotThrow(() => render(`a -> b\nx [below: ${v}]\n`), `below: ${v}`);
  }
});

const pipeline =
  'max-width: 700\ncommit "Commit" -> lint "Lint" -> test "Unit tests" -> build "Build image" -> scan "Security scan" -> stage "Staging" -> e2e "E2E" -> prod "Production"\ntest -> cover "Coverage report"\nbuild -> cache "Layer cache" [cylinder]\n';

for (const dir of ['right', 'left']) {
  test(`max-width wraps ranks into rows (${dir})`, () => {
    const r = render(`direction: ${dir}\n${pipeline}`);
    assert.deepEqual(r.diagnostics, []);
    assert.ok(r.layout.bounds.w <= 700, `width ${r.layout.bounds.w}`);
    const wide = render(`direction: ${dir}\n${pipeline.replace('max-width: 700\n', '')}`);
    assert.ok(wide.layout.bounds.w > 700, 'the test diagram must be wider than the limit without max-width');
    assert.ok(r.layout.bounds.h > wide.layout.bounds.h);
    const ns = [...r.layout.nodes.values()];
    for (let i = 0; i < ns.length; i++) {
      for (let j = i + 1; j < ns.length; j++) {
        assert.ok(!overlap(ns[i], ns[j]), `${ns[i].id} overlaps ${ns[j].id}`);
      }
    }
    // rows run in reading order: commit's row is above prod's row
    assert.ok(mid(r.layout.nodes.get('commit')!).y < mid(r.layout.nodes.get('prod')!).y);
    assert.ok(!/NaN|Infinity/.test(r.svg));
  });
}

test('max-width keeps a group in one row', () => {
  const src =
    'max-width: 760\ngroup ci "CI" {\n  push -> checks -> build\n}\ngroup deploy "Deploy" {\n  stage -> canary -> prod\n}\nbuild -> stage\nbuild -> artifacts [cylinder]\nprod -> mon "Monitoring" -> pager "Pager"\n';
  const r = render(src);
  assert.ok(r.layout.bounds.w <= 760, `width ${r.layout.bounds.w}`);
  for (const g of r.layout.groups) {
    const members = [...r.layout.nodes.values()].filter((n) => n.decl.group === g.id);
    for (const n of members) {
      assert.ok(n.y >= g.y && n.y + n.h <= g.y + g.h, `${n.id} outside ${g.id}`);
    }
    assert.equal(new Set(members.map((n) => n.y)).size, 1, `${g.id} split across rows`);
  }
  for (const n of r.layout.nodes.values()) {
    for (const g of r.layout.groups) {
      if (n.decl.group !== g.id) {
        assert.ok(!overlap(n, g), `${n.id} inside ${g.id}`);
      }
    }
  }
});

test('max-width changes nothing when the diagram fits', () => {
  const src = 'a -> b -> c\n';
  assert.equal(
    render(`max-width: 2000\n${src}`).svg.replace(/yuhwa-[0-9a-z]+/g, ''),
    render(src).svg.replace(/yuhwa-[0-9a-z]+/g, ''),
  );
});

test('max-width leaves down diagrams alone', () => {
  const src = 'direction: down\na -> b -> c\na -> d\na -> e\na -> f\n';
  const a = render(`max-width: 100\n${src}`).layout;
  const b = render(src).layout;
  assert.equal(a.bounds.w, b.bounds.w);
});

test('max-width does not wrap a diagram with pinned nodes', () => {
  const src = `${pipeline}layout {\n  commit at 40 40\n}\n`;
  const r = render(src);
  assert.ok(r.layout.bounds.w > 700);
  assert.ok(!/NaN/.test(r.svg));
});
