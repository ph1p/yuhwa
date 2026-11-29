import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render, use, registry, type RowKind, type Box } from '../src/index.ts';

const errors = (r: ReturnType<typeof render>) => r.diagnostics.filter((d) => d.severity === 'error');
const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('built-in plugins are registered once', () => {
  const names = registry.plugins.map((p) => p.name);
  for (const n of ['themes', 'charts', 'tables', 'frames', 'footer'])
    assert.equal(names.filter((x) => x === n).length, 1);
  use(...registry.plugins);
  assert.equal(registry.plugins.length, names.length);
});

test('chart rows render without warnings', () => {
  const r = render(
    'a "A" {\n  spark blue: 3 5 4 8\n  progress green: 72% tests\n  progress: 9/12 deploys\n  stat: 99.9% uptime | 42ms p95\n  bars: 1 2 3\n}',
  );
  assert.deepEqual(r.diagnostics, []);
  assert.match(r.svg, /72%|tests/);
  assert.match(r.svg, /uptime/);
});

test('frames draw chrome and are linted', () => {
  const r = render('app "Shop" [frame: browser shop.example.com] {\n  hi\n}');
  assert.deepEqual(r.diagnostics, []);
  assert.match(r.svg, /class="frame"/);
  assert.match(r.svg, /shop\.example\.com/);
  const bad = render('app "Shop" [frame: tablet]');
  assert.ok(bad.diagnostics.some((d) => /frame/.test(d.message)));
});

test('footer and title take inline markup', () => {
  const r = render('title: Release **v2**\nfooter: **left** | `mid` | right\na -> b');
  assert.deepEqual(errors(r), []);
  assert.match(r.svg, /class="footer"/);
  assert.match(r.svg, /font-weight="700"[^>]*>v2|>v2</);
  assert.ok(!r.svg.includes('**'));
  const foot = r.layout.decor.find((d) => d.name === 'footer')!;
  assert.ok(foot.area.y >= Math.max(...[...r.layout.nodes.values()].map((n) => n.y + n.h)));
});

test('a custom row plugin claims its lines', () => {
  const dots: RowKind<{ kind: 'dots'; on: number; of: number }> = {
    kind: 'dots',
    parse(line) {
      const m = line.match(/^dots:\s*(\d+)\s*\/\s*(\d+)$/);
      return m ? { kind: 'dots', on: +m[1], of: +m[2] } : null;
    },
    measure: (r, { fs }) => ({ w: r.of * fs, h: fs * 1.2 }),
    render: (r, box, { fs }) =>
      Array.from({ length: r.of }, (_, i) => `<circle class="dot" cx="${box.x + fs * i}" cy="${box.y}" r="2"/>`).join(
        '',
      ),
  };
  use({ name: 'test-dots', rows: [dots] });
  const r = render('x "Rating" {\n  dots: 3/5\n}');
  assert.equal(r.svg.match(/class="dot"/g)?.length, 5);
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
    for (let i = 0; i < gs.length; i++)
      for (let j = i + 1; j < gs.length; j++) assert.ok(!overlap(gs[i], gs[j]), `${gs[i].id} overlaps ${gs[j].id}`);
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
