import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GRID, layout, parse, writeLayout } from 'yuhwa';
import { Drags, midHandles, segmentAt, snapToGrid as snap, type Keys } from '../src/drag.ts';
const free: Keys = { altKey: true };
const grid: Keys = { altKey: false };

function setup(src: string) {
  const diagram = parse(src);
  const L = layout(diagram);
  return { diagram, L, g: new Drags(diagram, L, snap) };
}

test('a node drag pins every node and moves the centre onto the grid', () => {
  const { diagram, L, g } = setup('a -> b\nb -> c');
  const a = L.nodes.get('a')!;
  const move = g.centre('a', true);
  for (const id of ['a', 'b', 'c']) {
    const o = diagram.layout.nodes[id];
    assert.ok(o.x !== undefined && o.y !== undefined, `${id} is pinned`);
  }
  move({ x: 0, y: 0 }, { x: 33, y: 7 }, grid);
  const o = diagram.layout.nodes.a;
  assert.equal((o.x! + a.w / 2) % GRID, 0);
  assert.equal((o.y! + a.h / 2) % GRID, 0);
  move({ x: 0, y: 0 }, { x: 33, y: 7 }, free);
  assert.equal(o.x, Math.round(Math.round(a.x) + a.w / 2 + 33 - a.w / 2));
});

test('grid snapping can be disabled with the toggle or Alt', () => {
  assert.equal(snap(17), GRID);
  assert.equal(snap(17, grid, false), 17);
  assert.equal(snap(17, free, true), 17);
});

test('auto-align places automatic boxes on the grid and respects manual positions', () => {
  const diagram = parse('a -> b\nkanban k {\n  Todo\n    - x\n}\nlayout {\n  a at 13 17\n}');
  const L = layout(diagram, { alignToGrid: true });
  const a = L.nodes.get('a')!;
  assert.deepEqual([a.x, a.y], [13, 17]);
  for (const box of [L.nodes.get('b')!, L.panels[0].box]) {
    assert.equal((box.x + box.w / 2) % GRID, 0);
    assert.equal((box.y + box.h / 2) % GRID, 0);
  }
  assert.deepEqual(Object.keys(diagram.layout.nodes), ['a']);
});

test('editor layout rounds positions generated around pinned nodes', () => {
  const diagram = parse('group g [gap:37.5] {\n  a, b\n}\nlayout {\n  a at 0 0\n}');
  assert.equal(layout(diagram).nodes.get('b')?.y, 85.5);
  const L = layout(diagram, { roundPositions: true });
  assert.equal(L.nodes.get('b')?.y, 86);
  const g = new Drags(diagram, L, snap);
  g.centre('b', true)({ x: 0, y: 0 }, { x: 0, y: 0 }, grid);
  assert.equal(diagram.layout.nodes.b.y, 86);
});

test('a drag survives the round trip through the layout block', () => {
  const { diagram, g } = setup('a -> b');
  g.centre('b', true)({ x: 0, y: 0 }, { x: 100, y: 0 }, free);
  const again = parse(writeLayout('a -> b', diagram.layout));
  assert.deepEqual(again.layout.nodes.b, diagram.layout.nodes.b);
});

test('alignment provides a guide, while the original off-grid position stays reachable', () => {
  const { diagram, g } = setup('a -> b\nlayout {\n  a at 13 17 size 80 50\n  b at 164 90 size 80 50\n}');
  const move = g.centre('a', true, 5);
  const pointer = { x: 0, y: 0 };
  const start = diagram.layout.nodes.a;
  const aligned = move(pointer, { x: 44, y: 72 }, grid);
  assert.equal(start.y, 90);
  assert.deepEqual(aligned?.guides, [{ from: { x: start.x, y: 90 }, to: { x: 244, y: 90 } }]);
  const bypassed = move(pointer, { x: 44, y: 72 }, free);
  assert.equal(start.y, 89);
  assert.deepEqual(bypassed?.guides, []);
  const returned = move(pointer, { x: 1, y: -1 }, grid);
  assert.equal(returned?.atOrigin, true);
  assert.deepEqual([start.x, start.y], [13, 17]);
});

test('node resize snaps the moving corner even when its origin is off grid', () => {
  const { diagram, L, g } = setup('a\nlayout {\n  a at 5 7 size 80 50\n}');
  const node = L.nodes.get('a')!;
  const move = g.resize('a');
  const p = { x: 0, y: 0 };
  const d = { x: 20, y: 20 };
  const o = diagram.layout.nodes.a;
  move(p, d, grid);
  assert.equal(o.w, snap(node.x + node.w + d.x) - node.x);
  assert.equal(o.h, snap(node.y + node.h + d.y) - node.y);
  move(p, d, free);
  assert.equal(o.w, node.w + d.x);
  assert.equal(o.h, node.h + d.y);
});

test('resize keeps a minimum size', () => {
  const { diagram, g } = setup('a');
  const move = g.resize('a');
  move({ x: 0, y: 0 }, { x: -1000, y: -1000 }, grid);
  assert.equal(diagram.layout.nodes.a.w, 24);
  assert.equal(diagram.layout.nodes.a.h, 16);
});

test('bending an edge inserts one waypoint on the nearest segment, only once it moves', () => {
  const { diagram, L, g } = setup('a -> b');
  const e = L.edges[0];
  const mid = { x: (e.start.x + e.end.x) / 2, y: (e.start.y + e.end.y) / 2 };
  const move = g.bend(e.key, mid);
  assert.equal(diagram.layout.edges[e.key], undefined, 'a click changes nothing');
  move(mid, { x: 40, y: 0 }, free);
  move(mid, { x: 50, y: 0 }, free);
  const via = diagram.layout.edges[e.key].via!;
  assert.equal(via.length, e.via.length + 1);
  assert.ok(via.some((p) => p.x === Math.round(mid.x + 50)));
});

test('a midpoint handle adds a waypoint, a via handle moves one', () => {
  const { diagram, L, g } = setup('a -> b');
  const e = L.edges[0];
  g.via(e.key, 0, { x: 10, y: 10 })({ x: 0, y: 0 }, { x: 5, y: 5 }, free);
  assert.deepEqual(diagram.layout.edges[e.key].via![0], { x: 15, y: 15 });
});

test('dragging an edge end picks the side of the node nearest the pointer', () => {
  const { diagram, L, g } = setup('a -> b');
  const e = L.edges[0];
  const b = L.nodes.get('b')!;
  const move = g.port(e.key, 1);
  move({ x: b.x + b.w + 50, y: b.y + b.h / 2 }, { x: 0, y: 0 }, free);
  assert.deepEqual(diagram.layout.edges[e.key].ports, ['auto', 'right']);
  move({ x: b.x + b.w / 2, y: b.y - 50 }, { x: 0, y: 0 }, free);
  assert.deepEqual(diagram.layout.edges[e.key].ports, ['auto', 'top']);
});

test('an edge label moves by the pointer delta from where it was', () => {
  const { diagram, L, g } = setup('a -> b: hi');
  const key = L.edges[0].key;
  g.label(key)({ x: 0, y: 0 }, { x: 3.4, y: -2.6 }, grid);
  assert.deepEqual(diagram.layout.edges[key].label, { x: 3, y: -3 });
});

test('a group drag moves its nodes and nested groups by one snapped delta', () => {
  const { diagram, g } = setup('group o {\n  a\n  group i {\n    b\n  }\n}\nc');
  const before = structuredClone(diagram.layout.nodes);
  const move = g.group('o');
  const pinned = structuredClone(diagram.layout.nodes);
  move({ x: 0, y: 0 }, { x: GRID * 2 + 1, y: 0 }, grid);
  assert.equal(diagram.layout.nodes.a.x, pinned.a.x! + GRID * 2);
  assert.equal(diagram.layout.nodes.b.x, pinned.b.x! + GRID * 2);
  assert.equal(diagram.layout.nodes.c.x, pinned.c.x, 'outside the group: stays');
  assert.equal(before.a, undefined);
});

test('a one-axis panel handle stores its offset in x', () => {
  const { diagram, g } = setup('a');
  diagram.layout.panels = {};
  g.part('p', { part: 'q', x: 7, y: 0, axis: 'y' })({ x: 0, y: 0 }, { x: 99, y: 13 }, free);
  assert.deepEqual(diagram.layout.panels.p.parts!.q, { x: 13, y: 0 });
  g.part('p', { part: 'r', x: 7, y: 3 })({ x: 0, y: 0 }, { x: 1, y: 1 }, grid);
  assert.deepEqual(diagram.layout.panels.p.parts!.r, { x: snap(8) - 7, y: snap(4) - 3 });
});

test('midpoint handles sit on the drawn curve, one per segment', () => {
  const { L } = setup('direction: right\ncurve: smooth\na -> b\nc\nb -> a');
  for (const e of L.edges) {
    const mids = midHandles(e);
    assert.equal(mids.length, e.via.length + 1);
    for (const m of mids) {
      const near = Math.min(...e.samples.map((q) => Math.hypot(q.x - m.x, q.y - m.y)));
      assert.ok(near < 8, `${e.key}: ${near}px off the path`);
    }
  }
});

test('segmentAt finds the segment between waypoints', () => {
  const src = 'a -> b\nlayout {\n  a at 0 0\n  b at 400 0\n  a -> b via 100 200 300 200\n}';
  const { L } = setup(src);
  const e = L.edges[0];
  const [m0, m1, m2] = midHandles(e);
  assert.deepEqual([segmentAt(e, m0), segmentAt(e, m1), segmentAt(e, m2)], [0, 1, 2]);
});

test('the first waypoint keeps the sides the edge is drawn with', () => {
  const { diagram, L, g } = setup('a -> b\nlayout {\n  a at 400 0\n  b at 0 100\n  a -> b enter top\n}');
  const e = L.edges[0];
  g.via(e.key, 0, midHandles(e)[0])({ x: 0, y: 0 }, { x: 0, y: -60 }, free);
  assert.deepEqual(diagram.layout.edges[e.key].ports, [e.sides[0], 'top']);
  const again = layout(diagram).edges[0];
  assert.deepEqual(again.sides, e.sides);
});

test('a multi-selection moves its nodes and the bends between them by one offset', () => {
  const { diagram, L, g } = setup('a -> b\nb -> c\nlayout {\n  a -> b via 50 50\n}');
  const before = Object.fromEntries(
    ['a', 'b', 'c'].map((id) => [id, { x: L.nodes.get(id)!.x, y: L.nodes.get(id)!.y }]),
  );
  g.nodes(['a', 'b'])({ x: 0, y: 0 }, { x: 40, y: 20 }, free);
  for (const id of ['a', 'b']) {
    assert.equal(diagram.layout.nodes[id].x, Math.round(before[id].x) + 40);
    assert.equal(diagram.layout.nodes[id].y, Math.round(before[id].y) + 20);
  }
  assert.equal(diagram.layout.nodes.c.x, Math.round(before.c.x));
  assert.deepEqual(diagram.layout.edges['a->b'].via, [{ x: 90, y: 70 }]);
});
