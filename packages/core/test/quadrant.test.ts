import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, render, setPartTone } from '../src/index.ts';
import { use } from '../src/core/plugin.ts';
import { quadrant, quadrantKind } from '../src/plugins/quadrant.ts';

use(quadrant);

const SRC = `quadrant prio "Priorities" {
  x-axis Low effort -> High effort
  y-axis Low value -> High value
  q1: Quick wins
  q2 [green]: Big bets
  q3: Fill-ins
  q4: Money pit
  Search [green]: 0.25, 0.8
  Billing: 0.7, 0.65
  Search: 0.1, 0.1
}
`;

const data = (src: string) => parse(src).panels[0].data as any;

test('quadrant: parses axes, quadrants and points', () => {
  const d = parse(SRC);
  assert.deepEqual(d.diagnostics, []);
  const q = d.panels[0].data as any;
  assert.deepEqual(q.x, ['Low effort', 'High effort']);
  assert.deepEqual(q.y, ['Low value', 'High value']);
  assert.equal(q.q[1].text, 'Big bets');
  assert.equal(q.q[1].tone, 'green');
  assert.deepEqual(
    q.points.map((p: any) => [p.id, p.x, p.y]),
    [
      ['search', 0.25, 0.8],
      ['billing', 0.7, 0.65],
      ['p3', 0.1, 0.1],
    ],
  );
});

test('quadrant: percent scale and out-of-range warning', () => {
  const q = data('quadrant q {\n  A: 25, 80\n  B: 70, 65\n}\n');
  assert.deepEqual(
    q.points.map((p: any) => [p.x, p.y]),
    [
      [0.25, 0.8],
      [0.7, 0.65],
    ],
  );
  const d = parse('quadrant q {\n  A: 50, 140\n  B: 20, 30\n}\n');
  assert.ok(d.diagnostics.length > 0);
});

test('quadrant: parts and restyle', () => {
  const parts = quadrantKind.parts!(data(SRC));
  assert.deepEqual(
    parts.map((p) => p.id),
    ['q1', 'q2', 'q3', 'q4', 'search', 'billing', 'p3'],
  );
  let out = setPartTone(SRC, 'prio', 'billing', '#ff0000');
  assert.match(out, /Billing \[#ff0000\]: 0\.7, 0\.65/);
  out = setPartTone(out, 'prio', 'q3', 'amber');
  assert.match(out, /q3 \[amber\]: Fill-ins/);
  out = setPartTone(out, 'prio', 'search', null);
  assert.match(out, /^ {2}Search: 0\.25, 0\.8$/m);
  const noQ = 'quadrant q {\n  A: 0.2, 0.2\n}\n';
  assert.match(setPartTone(noQ, 'q', 'q1', 'red'), /q1 \[red\]:/);
});

test('quadrant: renders end to end and drags points', () => {
  const r = render(SRC + 'layout {\n  prio:search 12 -8\n  prio:size 40 40\n}\n');
  assert.equal(r.diagnostics.filter((x) => x.severity === 'error').length, 0);
  assert.match(r.svg, /^<svg/);
  assert.match(r.svg, /Quick wins/);
  assert.match(r.svg, /Billing/);
});
