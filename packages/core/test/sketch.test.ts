import assert from 'node:assert/strict';
import { test } from 'node:test';
import { render } from '../src/index.ts';

test('look: sketch puts one wobble filter on each layer, with the text unfiltered on top', () => {
  const r = render('look: sketch\ngroup g {\n  A [link: "https://x.dev", shadow]\n}\nA -> B: go\n', { idPrefix: 'x' });
  assert.deepEqual(r.diagnostics, []);
  assert.match(r.svg, /<filter id="x-sk"[^>]*><feTurbulence/);
  // a filter attribute per layer, no stylesheet: static renderers draw it as browsers do
  assert.equal(r.svg.match(/filter="url\(#x-sk\)"/g)?.length, 3);
  assert.doesNotMatch(r.svg, /<style>/);
  assert.doesNotMatch(r.svg, /x-sh/, 'the wobble replaces the drop shadow');
  for (const layer of ['groups', 'edges', 'nodes']) {
    const shapes = r.svg.match(
      new RegExp(`<g class="${layer}" filter="url\\(#x-sk\\)">(.*?)<g class="(?:${layer}-crisp|edges|nodes|labels)"`),
    )?.[1];
    assert.ok(shapes, layer);
    assert.doesNotMatch(shapes, /<text/, `${layer}: no text under the filter`);
  }
  const crisp = r.svg.match(/<g class="nodes-crisp" pointer-events="none">(.*?)<\/g><g class="labels"/)?.[1] ?? '';
  assert.match(crisp, /<a href="https:\/\/x.dev"[^>]*><g><text/, 'the link wraps the text too');
  assert.doesNotMatch(crisp, /<(path|rect)\b|data-node/);
  // edge labels stay crisp, outside any filter
  assert.match(r.svg, /<g class="labels"><g data-edge-label/);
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
  assert.match(r.svg, /filter="url\(#x-sk\)"/);
});
