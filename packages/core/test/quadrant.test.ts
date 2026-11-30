import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, render, setPartTone, writePanelDrag } from '../src/index.ts';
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

function dragPart(src: string, part: string, x: number, y: number): string {
  const { diagram, layout } = render(src);
  const panel = layout.panels[0];
  const handle = panel.handles.find((h) => h.part === part)!;
  const parts = (((diagram.layout.panels ??= {})[panel.decl.id] ??= {}).parts ??= {});
  parts[part] = { x, y };
  return writePanelDrag(src, diagram, panel.decl.id, handle);
}

test('drag updates the existing point and removes only its old layout override', () => {
  const src =
    SRC.replace('  x-axis', '  // axes\n\n  x-axis').replace('0.1, 0.1', '0.1, 0.1 [red] // duplicate name') +
    'layout {\n  prio:p3 12 -8\n  prio:size 40 40\n}\n';
  const edited = dragPart(src, 'p3', 10000, -10000);
  assert.equal(edited, src.replace('0.1, 0.1', '1, 1').replace('  prio:p3 12 -8\n', ''));
});

test('point drags preserve the percent scale, and size drags still use layout', () => {
  const src = 'quadrant q {\n  A [red]: 20%, 60%\n  B: 40, 30\n}\n';
  assert.equal(dragPart(src, 'a', -10000, -10000), src.replace('20%, 60%', '0%, 100%'));
  assert.match(dragPart(src, 'size', 20, 20), /q:size 20 20/);
});

test('dropping the last large percentage at zero preserves other points', () => {
  const src = 'quadrant q {\n  A: 20, 60\n  B: 0.5, 1\n}\n';
  const after = data(dragPart(src, 'a', -10000, 10000));
  assert.deepEqual(
    after.points.map((p: { x: number; y: number }) => [p.x, p.y]),
    [
      [0, 0],
      [0.005, 0.01],
    ],
  );
});

test('moving a point on a resized plot reproduces the preview after reloading', () => {
  const preview = SRC + 'layout {\n  prio:search 32 -18\n  prio:size 90 30\n}\n';
  const position = (src: string) => render(src).layout.panels[0].handles.find((h) => h.part === 'search')!;
  const edited = dragPart(preview, 'search', 32, -18);
  const before = position(preview);
  const after = position(edited);
  assert.ok(Math.abs(before.x - after.x) < 0.01 && Math.abs(before.y - after.y) < 0.01);
  assert.doesNotMatch(edited, /prio:search/);
});

test('quadrant: recolouring finds the point line even after a "#" point', () => {
  const src = 'quadrant q {\n  #1 bug: 0.2, 0.3\n  other: 0.5, 0.5\n}\n';
  assert.equal(data(src).points.length, 2);
  assert.equal(setPartTone(src, 'q', 'other', 'red'), 'quadrant q {\n  #1 bug: 0.2, 0.3\n  other [red]: 0.5, 0.5\n}\n');
  assert.match(setPartTone(src, 'q', '1-bug', 'red'), /#1 bug \[red\]: 0\.2, 0\.3\n {2}other: 0\.5/);
});

test('quadrant: label placement scales to thousands of points', () => {
  // the default plot size, so the labels pile up on each other
  const pts = Array.from({ length: 8000 }, (_, i) => `P${i}: ${((i * 37) % 1000) / 1000}, ${((i * 91) % 1000) / 1000}`);
  const src = `quadrant q {\n${pts.join('\n')}\n}\n`;
  assert.deepEqual(render(src).diagnostics, []);
  // about 1.4s when every candidate checked every nearby label, about 150ms now;
  // the fastest of three runs keeps a busy machine (pnpm check) from failing it
  const ms = Math.min(
    ...[0, 1, 2].map(() => {
      const t = performance.now();
      render(src);
      return performance.now() - t;
    }),
  );
  assert.ok(ms < 700, `${Math.round(ms)}ms`);
});
