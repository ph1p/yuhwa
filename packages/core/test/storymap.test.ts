import assert from 'node:assert/strict';
import { test } from 'node:test';
import { editPart, parse, render, type PartEdit } from '../src/index.ts';

const SRC = `storymap shop "Online shop" {
  release First
  release Next

  activity Find a product [blue]
    Browse
      Browse categories [release: First, owner: ana]
        Show product counts
      Save favorites
    Compare
      View details [release: First]
  activity Buy
    Checkout
      Pay by card [release: Next, ticket: SHOP-12]
}
`;

test('storymap aligns stories by release across steps and puts unassigned stories in Backlog', () => {
  const { svg, diagnostics } = render(SRC);
  assert.deepEqual(diagnostics, []);
  const position = (label: string) => {
    const match = [...svg.matchAll(/<text x="([\d.-]+)" y="([\d.-]+)"[^>]*>(.*?)<\/text>/g)].find(
      ([, , , text]) => text.replace(/<[^>]+>/g, '') === label,
    );
    assert.ok(match, `missing SVG label: ${label}`);
    return { x: Number(match[1]), y: Number(match[2]) };
  };
  assert.ok(position('Find a product').y < position('Browse').y);
  assert.ok(position('Browse').x < position('Compare').x);
  assert.ok(position('Compare').x < position('Checkout').x);
  assert.equal(position('Browse categories').y, position('View details').y);
  assert.ok(position('View details').y < position('Pay by card').y);
  assert.ok(position('Pay by card').y < position('Save favorites').y);
  assert.ok(position('Next').y < position('Backlog').y);
  assert.match(svg, /@ana|SHOP-12/);
  assert.doesNotMatch(svg, /release: First/);

  const compact = render(SRC.replace('  release First', '  cards: compact\n  release First')).svg;
  assert.match(compact, /Browse categories/);
  assert.doesNotMatch(compact, /@ana|SHOP-12|Show product counts/);
});

test('storymap diagnoses duplicate and missing release names while keeping the stories visible', () => {
  const { svg, diagnostics } = render(SRC.replace('release Next', 'release First'));
  assert.deepEqual(
    diagnostics.map((d) => d.message),
    ['storymap: duplicate release “First”', 'storymap: unknown release “Next”'],
  );
  assert.match(svg, /Pay by card/);
  assert.match(svg, /Backlog/);
});

test('storymap editor edits release assignments and keeps stories attached to steps', () => {
  let source = SRC;
  const edit = (action: PartEdit) => {
    const change = editPart(source, 'shop', action);
    assert.notEqual(change.source, source);
    source = change.source;
    return change.id;
  };
  const set = (id: string, key: string, value: string) => edit({ op: 'set', id, key, value });
  assert.equal(set('r1', 'text', 'Release 1'), 'r1');
  assert.match(source, /Browse categories \[release: Release 1, owner: ana\]/);
  assert.match(source, /View details \[release: Release 1\]/);
  assert.equal(set('k2', 'release', 'Release 1'), 'k2');
  assert.match(source, /Save favorites \[release: Release 1\]/);
  assert.equal(edit({ op: 'down', id: 's1' }), 's2');
  assert.match(source, /Compare\n +View details[^\n]*\n +Browse\n +Browse categories[^\n]*\n +Show product counts/);
  assert.equal(edit({ op: 'add', id: 's2' }), 'k4');
  assert.match(source, /Save favorites[^\n]*\n {6}New story/);
  edit({ op: 'remove', id: 'r1' });
  assert.doesNotMatch(source, /Release 1/);
  assert.match(source, /Pay by card \[release: Next/);
  assert.deepEqual(parse(source).diagnostics, []);
});
