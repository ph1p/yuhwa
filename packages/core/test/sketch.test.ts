import assert from 'node:assert/strict';
import { test } from 'node:test';
import { render } from '../src/index.ts';
import { displace, flattenPath, sketchMarkup } from '../src/core/sketch.ts';

test('look: sketch redraws shapes as wobbled paths, with no filter and the text in place', () => {
  const r = render('look: sketch\ngroup g {\n  A [link: "https://x.dev", shadow]\n}\nA -> B: go\n', { idPrefix: 'x' });
  assert.deepEqual(r.diagnostics, []);
  // no filter at all: Safari draws filtered content at 1x, so it blurred when zoomed
  assert.doesNotMatch(r.svg, /<filter|filter="/);
  assert.doesNotMatch(r.svg, /<style>/);
  assert.doesNotMatch(r.svg, /x-sh/, 'the wobble replaces the drop shadow');
  for (const layer of ['groups', 'edges', 'nodes']) {
    const body = r.svg.match(new RegExp(`<g class="${layer}">(.*?)<g class="(?:edges|nodes|labels)"`))?.[1];
    assert.ok(body, layer);
    assert.doesNotMatch(body, /<(rect|line|circle|ellipse|polyline|polygon)\b/, `${layer}: every shape is a path`);
    assert.match(body, /<path d="M[^"]*C/, `${layer}: drawn as curves`);
  }
  // the text stays where it was, inside its node and link, drawn once
  assert.match(r.svg, /<a href="https:\/\/x.dev"[^>]*><g data-node="A"><path [^>]*\/><text/);
  assert.equal(r.svg.match(/>A<\/tspan>|>A<\/text>/g)?.length, 1);
  assert.match(r.svg, /<g class="labels"><g data-edge-label/);
});

test('look: sketch is the same on every render, and joined lines stay joined', () => {
  const src = 'look: sketch\nA -> B -> C';
  assert.equal(render(src, { idPrefix: 'x' }).svg, render(src, { idPrefix: 'x' }).svg);
  // the field depends on the point alone, so the same point moves the same way in any shape
  const first = displace(120, 40);
  const again = displace(120, 40);
  assert.deepEqual(first, again);
  assert.ok(Math.hypot(first.x - 120, first.y - 40) <= 2.5 * Math.SQRT2 + 1e-9);
});

test('sketch path reading: relative commands, compact arc flags, smooth curves', () => {
  const box = flattenPath('M0 0h10v10h-10z');
  assert.equal(box?.length, 1);
  assert.equal(box![0].closed, true);
  assert.deepEqual(
    box![0].knots.filter((knot) => knot.corner).map(({ x, y }) => [x, y]),
    [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ],
  );
  // "a5 5 0 01 10 0" and "a5 5 0 0110 0" are the same arc
  const spaced = flattenPath('M0 0a5 5 0 0 1 10 0');
  const compact = flattenPath('M0 0a5 5 0 0110 0');
  assert.deepEqual(compact, spaced);
  const end = spaced![0].knots.at(-1)!;
  assert.deepEqual([end.x, end.y], [10, 0]);
  // the arc bulges upward (sweep 1 from left to right in SVG's y-down space)
  assert.ok(spaced![0].knots.some((knot) => knot.y < -4));
  const curve = flattenPath('M0 0C0 10 10 10 10 0S20 -10 20 0');
  assert.deepEqual([curve![0].knots.at(-1)!.x, curve![0].knots.at(-1)!.y], [20, 0]);
  assert.equal(flattenPath('M0 0 L'), null, 'broken data is left alone');
});

test('look: sketch keeps shapes it cannot read, and leaves definitions alone', () => {
  const out = sketchMarkup(
    '<defs><marker id="m"><path d="M0 0L5 5"/></marker></defs><path d="M0 0 L"/><g transform="translate(100 0)"><line x1="0" y1="0" x2="50" y2="0"/></g>',
  );
  assert.match(out, /<marker id="m"><path d="M0 0L5 5"\/><\/marker>/);
  assert.match(out, /<path d="M0 0 L"\/>/);
  // inside a translated group the line is read where it is drawn: x 100..150
  const line = out.match(/translate\(100 0\)"><path d="M([-\d.]+) /)?.[1];
  assert.ok(line !== undefined && Math.abs(Number(line) - (displace(100, 0).x - 100)) < 0.06);
});

test('look: clean and no look draw no filter', () => {
  for (const src of ['A -> B', 'look: clean\nA -> B']) {
    const r = render(src, { idPrefix: 'x' });
    assert.deepEqual(r.diagnostics, []);
    assert.doesNotMatch(r.svg, /x-sk/);
  }
});

test('look takes only known values', () => {
  const r = render('look: wobbly\nA -> B');
  assert.ok(r.diagnostics.some((d) => d.severity === 'warning' && /look/.test(d.message)));
});

test('look: sketch works with theme: paper, midnight', () => {
  const r = render('look: sketch\ntheme: paper, midnight\nA -> B', { idPrefix: 'x' });
  assert.deepEqual(r.diagnostics, []);
  assert.match(r.svg, /prefers-color-scheme: dark/);
  assert.doesNotMatch(r.svg, /filter="/);
  assert.match(r.svg, /<g class="nodes"><g data-node="A"[^>]*><path d="M[^"]*C/);
});
