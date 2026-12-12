import assert from 'node:assert/strict';
import { test } from 'node:test';
import { editPart, parse, render, writePanelDrag, type PartEdit } from '../src/index.ts';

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

const RICH = `storymap shop "Online shop" {
  persona: Busy parent
  goal: Order in two minutes
  release MVP [yellow]
    The essential flow
  release Later [green]
  activity Find
    Browse
      Browse categories [release: MVP]
      Filter by price [release: Later]
    Search
      Search by name [release: MVP]
  activity Buy
    Checkout
      Pay by card [release: MVP]
      Gift wrap
  idea Voice search
  idea AR preview [owner: ana]
}
`;

test('storymap draws the journey, section labels, release notes, counts and an ideas row', () => {
  const { svg, diagnostics } = render(RICH);
  assert.deepEqual(diagnostics, []);
  for (const text of [
    'USER JOURNEY',
    'ACTIVITIES',
    'STEPS',
    'The essential flow',
    '3 stories',
    '1 story',
    'Ideas',
    'Voice search',
    'AR preview',
  ]) {
    assert.ok(svg.includes(`>${text}<`), `missing ${text}`);
  }
  assert.match(svg, /Persona: Busy parent {2}· {2}Goal: Order in two minutes/);

  const plain = render(
    RICH.replace('  persona: Busy parent\n', '  journey: hide\n  labels: hide\n  counts: hide\n'),
  ).svg;
  for (const text of ['USER JOURNEY', 'ACTIVITIES', '3 stories', 'Persona:']) {
    assert.ok(!plain.includes(text), `still drawn: ${text}`);
  }
  assert.match(plain, /Goal: Order in two minutes/);
});

test('storymap editor edits release notes and ideas', () => {
  const noted = editPart(RICH, 'shop', { op: 'set', id: 'r2', key: 'note', value: 'Polish' });
  assert.match(noted.source, /release Later \[green\]\n {4}Polish\n/);
  const cleared = editPart(RICH, 'shop', { op: 'set', id: 'r1', key: 'note', value: '' });
  assert.match(cleared.source, /release MVP \[yellow\]\n {2}release Later/);
  const renamed = editPart(RICH, 'shop', { op: 'set', id: 'i2', key: 'text', value: 'AR try-on' });
  assert.match(renamed.source, /idea AR try-on \[owner: ana\]/);
  assert.equal(renamed.id, 'i2');
  const moved = editPart(RICH, 'shop', { op: 'up', id: 'i2' });
  assert.match(moved.source, /idea AR preview[^\n]*\n {2}idea Voice search/);
  for (const change of [noted, cleared, renamed, moved]) {
    assert.deepEqual(parse(change.source).diagnostics, []);
  }
});

/** the source after story `part` of the first panel is dragged by `dx`/`dy` in an editor */
function dragStory(source: string, part: string, dx: number, dy: number) {
  const { diagram, layout } = render(source);
  const panel = layout.panels[0];
  const handle = panel.handles.find((candidate) => candidate.part === part);
  assert.ok(handle?.areas?.length, `no grab area for ${part}`);
  (diagram.layout.panels ??= {})[panel.decl.id] = { parts: { [part]: { x: dx, y: dy } } };
  return writePanelDrag(source, diagram, panel.decl.id, handle);
}

test('storymap: a dragged story moves into the step and release it is dropped on', () => {
  const panel = render(RICH).layout.panels[0];
  const area = (part: string) => panel.handles.find((handle) => handle.part === part)!.areas![0];
  const card = area('k1');
  const later = area('k2');
  const search = area('k3');
  // down a row: Browse categories joins Later, after Filter by price
  assert.match(
    dragStory(RICH, 'k1', 0, later.y - card.y + 4),
    /Filter by price \[release: Later\]\n {6}Browse categories \[release: Later\]\n {4}Search/,
  );
  // across a column: it moves under Search and keeps its release
  assert.match(
    dragStory(RICH, 'k1', search.x - card.x, 0),
    /Search\n {6}Browse categories \[release: MVP\]\n {6}Search by name/,
  );
  // the backlog story dropped in the MVP row gets the release
  const gift = area('k5');
  const pay = area('k4');
  assert.match(dragStory(RICH, 'k5', 0, pay.y - gift.y - pay.h / 2), /Gift wrap \[release: MVP\]\n {6}Pay by card/);
  // a nudge changes nothing and writes no layout block
  assert.equal(dragStory(RICH, 'k1', 0, 2), RICH);
});
