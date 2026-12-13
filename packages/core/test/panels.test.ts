import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, render } from '../src/index.ts';
import type { Diagnostic } from '../src/core/types.ts';
import { editingFor, editingOf, panelHandles } from '../src/core/edit/editing.ts';
import { BUILTIN_EDITING } from '../src/plugins/editing.ts';
import { builtins } from '../src/plugins/index.ts';
import type { PanelKind } from '../src/core/plugin/types.ts';

const errors = (d: { diagnostics: Diagnostic[] }) => d.diagnostics.filter((x) => x.severity === 'error');

test('panels parse their body and report on the right line', () => {
  const d = parse('a -> b\n\nchart c "Load" {\n  type: column\n  x: 1\n  oops\n  y: 2\n}\n');
  assert.equal(d.panels.length, 1);
  const p = d.panels[0];
  assert.equal(p.kind, 'chart');
  assert.equal(p.label, 'Load');
  assert.equal(p.props.type, 'column');
  assert.deepEqual(p.lines, [2, 7]);
  assert.equal((p.data as { items: unknown[] }).items.length, 2);
  const w = d.diagnostics.find((x) => x.message.includes('oops'))!;
  assert.equal(w.line, 6);
  const head = parse('chart c {\n  type: radar\n  x: 1\n}\n').diagnostics.find((x) => x.message.includes('radar'))!;
  assert.equal(head.line, 1);
});

test('panel ids default to kind + number, unknown kinds warn', () => {
  const d = parse('timeline {\n  2025: a\n}\ntimeline {\n  2026: b\n}\n');
  assert.deepEqual(
    d.panels.map((p) => p.id),
    ['timeline1', 'timeline2'],
  );
  assert.match(parse('pert g {\n  x\n}\n').diagnostics[0].message, /not a panel kind/);
});

const boxes = (src: string) => render(src).layout.panels.map((p) => p.box);

test('panels lay out as row, column and grid', () => {
  const body = (n: number) => Array.from({ length: n }, (_, i) => `chart c${i} {\n  x: ${i + 1}\n}`).join('\n');
  const row = render(`a -> b\n${body(2)}\n`).layout;
  assert.equal(row.panels.length, 2);
  for (const p of row.panels) {
    assert.ok(p.box.x > 0);
  }
  assert.ok(row.panels[1].box.x > row.panels[0].box.x + row.panels[0].box.w);

  const col = boxes(`panels: column\na -> b\n${body(2)}\n`);
  assert.ok(col[1].y > col[0].y + col[0].h);
  assert.equal(col[0].x, col[1].x);

  // graph + 3 panels: 2x2 grid, panel 2 starts the second row under the graph
  const grid = boxes(`panels: grid\na -> b\n${body(3)}\n`);
  assert.ok(grid[1].y > grid[0].y);
  assert.equal(grid[0].y, render(`panels: grid\na -> b\n${body(3)}\n`).layout.panels[0].box.y);
  assert.ok(grid[2].x === grid[1].x || grid[2].y === grid[1].y);
});

test('panels without a graph render without errors', () => {
  const r = render('chart c "Mix" {\n  type: donut\n  a: 1\n  b: 2\n}\n');
  assert.deepEqual(errors(r), []);
  assert.match(r.svg, /class="panels"/);
  assert.ok(r.layout.panels[0].box.x < 60);
});

test('edges connect panels to panels and to nodes', () => {
  const src =
    'api "API"\napi -> plan: schedules\ntimeline plan "Plan" {\n  2024: start\n}\nchart sales "Sales" {\n  a: 1\n}\nplan -> sales: feeds\nsales --> api\n';
  const r = render(src);
  assert.deepEqual(r.diagnostics, []);
  // the panel ids stay panels: no box is made for them
  assert.deepEqual([...r.diagram.nodes.keys()], ['api']);
  assert.equal(r.layout.edges.length, 3);
  const box = (id: string) => r.layout.panels.find((p) => p.decl.id === id)!.box;
  const on = (pt: { x: number; y: number }, b: { x: number; y: number; w: number; h: number }) =>
    pt.x >= b.x - 1 && pt.x <= b.x + b.w + 1 && pt.y >= b.y - 1 && pt.y <= b.y + b.h + 1;
  const feeds = r.layout.edges.find((e) => e.decl.from === 'plan' && e.decl.to === 'sales')!;
  assert.ok(on(feeds.samples[0], box('plan')) && on(feeds.samples.at(-1)!, box('sales')));
  // panels draw over edges and under labels
  assert.ok(r.svg.indexOf('class="edges"') < r.svg.indexOf('class="panels"'));
  assert.ok(r.svg.indexOf('class="panels"') < r.svg.indexOf('class="labels"'));
});

test('panel bodies drop trailing comments before the plugin reads them', () => {
  const d = parse(
    'sequence s {\n  participant api "API" [color: blue]   // declare\n  actor user "Customer"  // people\n  user -> api: hi  // solid\n}\n',
  );
  assert.deepEqual(d.diagnostics, []);
  assert.match(render('sequence s {\n  a -> b: hi  // note\n}\n').svg, />hi</);
});

test('sequence, timeline and chart: handles and layout offsets', () => {
  const src =
    'sequence s {\n  numbered: true\n  user -> api: hi\n  api -> api: think\n  note api: x\n  --- part ---\n}\ntimeline t {\n  Q1: a\n  Q2: b\n  2025 Q3: c\n}\nchart c {\n  type: column\n  a: 1\n  b: 2\n}\n';
  type L = ReturnType<typeof render>['layout'];
  const parts = (L: L) =>
    L.panels.map((p) =>
      panelHandles(p)
        .map((h) => h.part)
        .join(' '),
    );
  const base = render(src).layout;
  assert.deepEqual(parts(base), ['api m1 m2 note1 d1', 'Q2 e3', 'i1 i2 size']);
  const moved = render(src + 'layout {\n  s api by 40\n  s m2 by 30\n  t Q2 by 50\n  c size by 40 20\n}\n').layout;
  const size = (L: L, i: number) => [L.panels[i].box.w, L.panels[i].box.h];
  assert.deepEqual(size(moved, 0), [size(base, 0)[0] + 40, size(base, 0)[1] + 30]);
  assert.equal(size(moved, 1)[0], size(base, 1)[0] + 50);
  assert.deepEqual(size(moved, 2), [size(base, 2)[0] + 40, size(base, 2)[1] + 20]);
  // a lifeline never moves into its neighbour
  const squeezed = render(src + 'layout {\n  s api by -500\n}\n').layout;
  assert.ok(squeezed.panels[0].box.w > 100);
});

test('panels: wrap flows panels in rows under the graph', () => {
  const body = (n: number) =>
    Array.from(
      { length: n },
      (_, i) =>
        `chart c${i} [type: bar] {\n  ${'abcdefghij'
          .split('')
          .map((k, j) => `${k}${i}: ${j + 1}`)
          .join('\n  ')}\n}`,
    ).join('\n');
  const L = render(`panels: wrap\na -> b\n${body(6)}\n`).layout;
  const graphBottom = Math.max(...[...L.nodes.values()].map((n) => n.y + n.h));
  for (const p of L.panels) {
    assert.ok(p.box.y > graphBottom);
  }
  // source order, left to right, then a new row
  const ys = [...new Set(L.panels.map((p) => p.box.y))];
  assert.ok(ys.length >= 2);
  for (let i = 1; i < L.panels.length; i++) {
    const [a, b] = [L.panels[i - 1].box, L.panels[i].box];
    assert.ok(b.y > a.y || (b.y === a.y && b.x > a.x + a.w));
  }
});

test('panels: own theme, background and border', () => {
  const r = render(
    'chart c "X" {\n  theme: midnight\n  background: lightyellow\n  stroke: orange\n  style: dashed\n  radius: 4\n  a: 1\n}\n',
  );
  assert.deepEqual(r.diagnostics, []);
  const frame = r.svg.match(/class="panel panel-chart"><rect [^>]*>/)?.[0] ?? '';
  assert.match(frame, /fill="lightyellow"/);
  assert.match(frame, /stroke-dasharray/);
  assert.match(frame, /rx="4"/);
  // midnight text color
  assert.match(r.svg, /fill="#e6edf3"/);
  const bad = render('chart c {\n  theme: midnite\n  stroke: wobbly\n  a: 1\n}\n').diagnostics.map((d) => d.message);
  assert.ok(bad.some((m) => m.includes('Unknown theme "midnite"')));
  assert.ok(bad.some((m) => m.includes('Unknown stroke "wobbly"')));
});

test('panels: the box is opt-in', () => {
  const box = (src: string) => render(src).svg.match(/class="panel panel-chart"><rect [^>]*>/)?.[0];
  assert.equal(box('chart c "X" {\n  a: 1\n}\n'), undefined);
  assert.match(box('chart c "X" {\n  frame: true\n  a: 1\n}\n')!, /fill="#f3f1ea" stroke="#e4e0d4"/);
  // only what was asked for: a background without a border, a border without a background
  assert.match(box('chart c {\n  background: lightyellow\n  a: 1\n}\n')!, /fill="lightyellow" stroke="none"/);
  assert.match(box('chart c {\n  stroke: orange\n  a: 1\n}\n')!, /fill="none" stroke="[^n"][^"]*"/);
  assert.match(box('chart c {\n  color: teal\n  a: 1\n}\n')!, /fill="(?!none)[^"]+" stroke="(?!none)[^"]+"/);
  assert.equal(box('chart c {\n  color: teal\n  frame: false\n  a: 1\n}\n'), undefined);
});

test('panels: a theme boxes every panel with panel-fill and panel-stroke', () => {
  const src = 'theme brand [panel-fill: #fafafa, panel-stroke: #dddddd]\ntheme: brand\nchart c {\n  a: 1\n}\n';
  const r = render(src);
  assert.deepEqual(r.diagnostics, []);
  assert.match(r.svg, /class="panel panel-chart"><rect [^>]*fill="#fafafa" stroke="#dddddd"/);
  // frame: false still drops it
  assert.doesNotMatch(render(src.replace('chart c {', 'chart c {\n  frame: false')).svg, /panel-chart"><rect/);
});

test('panels skip #, %% and // comment lines alike', () => {
  const bodies: Record<string, string> = {
    sankey: 'A -> B: 3',
    venn: 'A: x',
    treemap: 'A: 3',
    packet: '0..7: Byte',
    ishikawa: 'Problem\n  Cause',
    chart: 'A: 3',
    'chart type: radar': 'axes: a, b, c\nS: 1, 2, 3',
    gantt: 'Task: 3d from 2024-01-01',
    timeline: '2024: Launch',
  };
  for (const [head, body] of Object.entries(bodies)) {
    const [kind, props] = head.split(/ (.*)/);
    const open = props ? `${kind} p {\n${props}` : `${kind} p {`;
    const plain = parse(`${open}\n${body}\n}\n`);
    assert.deepEqual(plain.diagnostics, [], kind);
    const commented = parse(`${open}\n# hash\n%% mermaid\n// slashes\n${body}\n}\n`);
    // the parser itself still flags `#` (comments start with //): only the panel's own warnings count
    assert.deepEqual(
      commented.diagnostics.filter((x) => x.message.startsWith(`${kind}:`)),
      [],
      kind,
    );
    // line numbers shift by the three comment lines
    const noLines = (d: unknown) => JSON.stringify(d, (k, v) => (k === 'line' || k === 'lines' ? undefined : v));
    assert.equal(noLines(commented.panels[0].data), noLines(plain.panels[0].data), kind);
  }
});

test('built-in panel kinds keep their editing apart and get it back through editingFor', () => {
  for (const plugin of builtins) {
    for (const kind of plugin.panels ?? []) {
      assert.equal(kind.parts ?? kind.handles ?? kind.editPart, undefined, `${kind.name}: editing left in the kind`);
      // a kind with layout parts has handles, so it needs an editing half
      if (kind.layoutParts) {
        assert.ok(BUILTIN_EDITING.has(kind), `${kind.name}: missing from BUILTIN_EDITING`);
        assert.ok(editingFor(kind.name)?.handles, `${kind.name}: no handles`);
      }
    }
  }
  // a plugin's own kind keeps its editing on the kind
  const own: PanelKind = {
    name: 'own',
    parse: () => null,
    measure: () => ({ w: 0, h: 0 }),
    render: () => '',
    adds: 'x',
  };
  assert.equal(editingOf(own), own);
});
