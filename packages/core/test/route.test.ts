import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../src/index.ts';
import type { Box, LaidEdge, Point } from '../src/core/types.ts';

const CURVES = ['smooth', 'orthogonal', 'straight'] as const;
const DIRS = ['right', 'down'] as const;

/** does the segment p-q enter the box shrunk by `pad` on every side (Liang-Barsky clip) */
const segHits = (p: Point, q: Point, b: Box, pad: number) => {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  let t0 = 0;
  let t1 = 1;
  for (const [pp, qq] of [
    [-dx, p.x - (b.x + pad)],
    [dx, b.x + b.w - pad - p.x],
    [-dy, p.y - (b.y + pad)],
    [dy, b.y + b.h - pad - p.y],
  ]) {
    if (pp === 0) {
      if (qq < 0) {
        return false;
      }
      continue;
    }
    const r = qq / pp;
    if (pp < 0) {
      t0 = Math.max(t0, r);
    } else {
      t1 = Math.min(t1, r);
    }
    if (t0 > t1) {
      return false;
    }
  }
  return true;
};

// 3px of slack: the router keeps 2px off a box, the line has a stroke
const crosses = (e: LaidEdge, b: Box) => e.samples.slice(1).some((q, i) => segHits(e.samples[i], q, b, 3));

const edge = (r: ReturnType<typeof render>, from: string, to: string) =>
  r.layout.edges.find((e) => e.decl.from === from && e.decl.to === to)!;

const FLOW = { right: ['right', 'left'], down: ['bottom', 'top'] } as const;

for (const dir of DIRS) {
  for (const curve of CURVES) {
    test(`${dir}, ${curve}: a long edge goes around the node between its ends`, () => {
      const r = render(`direction: ${dir}\ncurve: ${curve}\na -> b\nb -> c\na -> c\n`);
      assert.deepEqual(r.diagnostics, []);
      const long = edge(r, 'a', 'c');
      assert.ok(long.samples.length >= 2);
      assert.ok(!crosses(long, r.layout.nodes.get('b')!), `a -> c runs through b: ${JSON.stringify(long.samples)}`);
      // every edge leaves and enters on the sides facing the flow
      for (const e of r.layout.edges) {
        assert.deepEqual(e.sides, FLOW[dir], `${e.key} sides`);
      }
    });
  }
}

for (const dir of DIRS) {
  for (const curve of CURVES) {
    const pins = dir === 'right' ? 'a at 0 0\n  b at 200 0\n  c at 400 0' : 'a at 0 0\n  b at 0 160\n  c at 0 320';
    // avoidObstacles scores side pairs with a smooth curve, so a straight edge can keep a pair whose line cuts the blocker
    const todo =
      dir === 'right' && curve === 'straight'
        ? 'straight edges pick sides by a smooth-curve check and still cut a pinned blocker'
        : undefined;
    test(`${dir}, ${curve}: an edge between pinned nodes avoids a pinned node in line`, { todo }, () => {
      const r = render(`direction: ${dir}\ncurve: ${curve}\nb\na -> c\nlayout {\n  ${pins}\n}\n`);
      assert.deepEqual(r.diagnostics, []);
      const e = edge(r, 'a', 'c');
      const [a, b, c] = ['a', 'b', 'c'].map((id) => r.layout.nodes.get(id)!);
      // the blocker sits on the straight line between the ends
      assert.ok(segHits({ x: a.x + a.w / 2, y: a.y + a.h / 2 }, { x: c.x + c.w / 2, y: c.y + c.h / 2 }, b, 3));
      assert.ok(!crosses(e, b), `a -> c runs through b: ${JSON.stringify(e.samples)}`);
    });
  }
}

test('edge ends sit on the side of the node they name', () => {
  for (const dir of DIRS) {
    for (const curve of CURVES) {
      const r = render(`direction: ${dir}\ncurve: ${curve}\na -> b\na -> c\nb -> d\nc -> d\n`);
      for (const e of r.layout.edges) {
        const ends: [Point, string][] = [
          [e.start, e.decl.from],
          [e.end, e.decl.to],
        ];
        ends.forEach(([p, id], i) => {
          const n = r.layout.nodes.get(id)!;
          const at = { left: p.x - n.x, right: n.x + n.w - p.x, top: p.y - n.y, bottom: n.y + n.h - p.y }[e.sides[i]];
          assert.ok(Math.abs(at) < 1, `${dir} ${curve} ${e.key} end ${i} is ${at}px off its ${e.sides[i]} side`);
        });
        // the path starts and ends at those ports
        assert.ok(Math.hypot(e.samples[0].x - e.start.x, e.samples[0].y - e.start.y) < 1);
        assert.ok(Math.hypot(e.samples.at(-1)!.x - e.end.x, e.samples.at(-1)!.y - e.end.y) < 1);
      }
    }
  }
});
