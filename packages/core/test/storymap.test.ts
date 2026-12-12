import assert from 'node:assert/strict';
import { test } from 'node:test';
import { editPart, parse, render, writePanelDrag, type PartEdit, renderText } from '../src/index.ts';
import { panelHandles } from '../src/core/edit/editing.ts';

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
  assert.match(svg, />PERSONA<\/text><text[^>]*>Busy parent</);
  assert.match(svg, />GOAL<\/text><text[^>]*>Order in two minutes</);

  const plain = render(
    RICH.replace('  persona: Busy parent\n', '  journey: hide\n  labels: hide\n  counts: hide\n'),
  ).svg;
  for (const text of ['USER JOURNEY', 'ACTIVITIES', '3 stories', 'PERSONA']) {
    assert.ok(!plain.includes(text), `still drawn: ${text}`);
  }
  assert.match(plain, />GOAL<\/text><text[^>]*>Order in two minutes</);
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

/** the source after part `part` of the first panel is dragged by `dx`/`dy` in an editor (a one-axis drag by `dx`) */
function dragStory(source: string, part: string, dx: number, dy: number) {
  const { diagram, layout } = render(source);
  const panel = layout.panels[0];
  const handle = panelHandles(panel).find((candidate) => candidate.part === part);
  assert.ok(handle?.areas?.length, `no grab area for ${part}`);
  (diagram.layout.panels ??= {})[panel.decl.id] = { parts: { [part]: { x: dx, y: dy } } };
  return writePanelDrag(source, diagram, panel.decl.id, handle);
}

test('storymap: a dragged story moves into the step and release it is dropped on', () => {
  const panel = render(RICH).layout.panels[0];
  const area = (part: string) => panelHandles(panel).find((handle) => handle.part === part)!.areas![0];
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

test('storymap: rows, activities and steps drag into a new order', () => {
  const panel = render(RICH).layout.panels[0];
  const area = (part: string) => panelHandles(panel).find((handle) => handle.part === part)!.areas![0];
  // the Later row dragged above MVP: its line block moves first
  const mvp = area('r1');
  const later = area('r2');
  assert.match(
    dragStory(RICH, 'r2', mvp.y - later.y - 4, 0),
    /release Later \[green\]\n {2}release MVP \[yellow\]\n {4}The essential flow/,
  );
  // the Buy activity dragged before Find
  const find = area('a1');
  const buy = area('a2');
  assert.match(dragStory(RICH, 'a2', find.x - buy.x - 4, 0), /activity Buy\n[^]*activity Find/);
  // the Search step dragged before Browse, and into Buy after Checkout
  const browse = area('s1');
  const search = area('s2');
  const checkout = area('s3');
  assert.match(dragStory(RICH, 's2', browse.x - search.x - 4, 0), /activity Find\n {4}Search\n[^]*\n {4}Browse\n/);
  assert.match(
    dragStory(RICH, 's2', checkout.x - search.x + checkout.w / 2 + 4, 0),
    /Gift wrap\n {4}Search\n {6}Search by name \[release: MVP\]\n {2}idea Voice search/,
  );
  // a nudge changes nothing
  assert.equal(dragStory(RICH, 'r1', 2, 0), RICH);
  assert.equal(dragStory(RICH, 's1', 2, 0), RICH);
});

test('storymap: an idea dropped in a cell becomes a story, a story dropped on the ideas row an idea', () => {
  const panel = render(RICH).layout.panels[0];
  const area = (part: string) => panelHandles(panel).find((handle) => handle.part === part)!.areas![0];
  const idea = area('i1');
  const pay = area('k4');
  const toStory = dragStory(RICH, 'i1', pay.x - idea.x, pay.y - idea.y + pay.h);
  assert.match(toStory, /Pay by card \[release: MVP\]\n {6}Voice search \[release: MVP\]\n/);
  assert.doesNotMatch(toStory, /idea Voice search/);
  const gift = area('k5');
  const toIdea = dragStory(RICH, 'k5', idea.x - gift.x, idea.y - gift.y);
  // dropped on Voice search, it goes before it, where the preview shows it
  assert.match(toIdea, /Pay by card \[release: MVP\]\n {2}idea Gift wrap\n {2}idea Voice search\n/);
  for (const source of [toStory, toIdea]) {
    assert.deepEqual(parse(source).diagnostics, []);
  }
});

const LANES = `storymap shop {
  release MVP
  lane Tech debt [red]
    Keep it fast
  activity Find
    Browse
      Browse categories [release: MVP]
      Cache the catalog [lane: Tech debt]
      Prefetch images [lane: Nope]
}
`;

test('storymap: lane rows hold stories that name them and edit like releases', () => {
  const { svg, diagnostics } = render(LANES);
  assert.deepEqual(
    diagnostics.map((diagnostic) => diagnostic.message),
    ['storymap: unknown lane “Nope”'],
  );
  for (const text of ['Tech debt', 'Keep it fast', 'Cache the catalog', 'Backlog']) {
    assert.ok(svg.includes(`>${text}<`), `missing ${text}`);
  }
  assert.doesNotMatch(svg, /lane: Tech debt/);
  // a story set into a lane loses its release, and the reverse
  const laned = editPart(LANES, 'shop', { op: 'set', id: 'k1', key: 'lane', value: 'Tech debt' });
  assert.match(laned.source, /Browse categories \[lane: Tech debt\]/);
  const released = editPart(LANES, 'shop', { op: 'set', id: 'k2', key: 'release', value: 'MVP' });
  assert.match(released.source, /Cache the catalog \[release: MVP\]/);
  // renaming the lane follows its stories, an unknown lane is refused
  const renamed = editPart(LANES, 'shop', { op: 'set', id: 'r2', key: 'text', value: 'Platform' });
  assert.match(renamed.source, /lane Platform \[red\][^]*Cache the catalog \[lane: Platform\]/);
  assert.equal(editPart(LANES, 'shop', { op: 'set', id: 'k1', key: 'lane', value: 'Nope' }).source, LANES);
  // clearing the release a lane story doesn't have keeps its lane
  const kept = editPart(LANES, 'shop', { op: 'set', id: 'k2', key: 'release', value: '' });
  assert.match(kept.source, /Cache the catalog \[lane: Tech debt\]/);
  // a story dragged into the lane row takes the lane in place of its release
  const panel = render(LANES).layout.panels[0];
  const area = (part: string) => panelHandles(panel).find((handle) => handle.part === part)!.areas![0];
  const browse = area('k1');
  const cache = area('k2');
  assert.match(
    dragStory(LANES, 'k1', 0, cache.y - browse.y + cache.h),
    /Cache the catalog \[lane: Tech debt\]\n {6}Browse categories \[lane: Tech debt\]/,
  );
  // a release and a lane can't share a name
  assert.match(
    parse(LANES.replace('lane Tech debt', 'lane MVP'))
      .diagnostics.map((diagnostic) => diagnostic.message)
      .join(),
    /duplicate lane “MVP”/,
  );
  assert.match(
    parse(LANES.replace('[release: MVP]', '[release: MVP, lane: Tech debt]'))
      .diagnostics.map((diagnostic) => diagnostic.message)
      .join(),
    /give it a release or a lane, not both/,
  );
});

test('storymap: a moved story whose name starts with "idea" keeps it', () => {
  const source = RICH.replace('Browse categories', 'idea board');
  const panel = render(source).layout.panels[0];
  const area = (part: string) => panelHandles(panel).find((handle) => handle.part === part)!.areas![0];
  const card = area('k1');
  const search = area('k3');
  assert.match(dragStory(source, 'k1', search.x - card.x, 0), /Search\n {6}idea board \[release: MVP\]/);
});

const NO_BACKLOG = `storymap shop {
  release MVP
  activity Find
    Browse
      Browse categories [release: MVP]
      Filter [release: MVP]
}
`;

test('storymap: a story drops on the backlog or ideas row even while they are empty and hidden', () => {
  const still = render(NO_BACKLOG);
  assert.doesNotMatch(still.svg, />Backlog</);
  assert.doesNotMatch(still.svg, />Ideas</);
  const panel = still.layout.panels[0];
  const card = panelHandles(panel).find((handle) => handle.part === 'k1')!.areas![0];
  const below = panel.box.h - card.y;
  // just under the last row: the backlog, which drops the release
  assert.match(dragStory(NO_BACKLOG, 'k1', 0, below - card.h / 2), /Filter \[release: MVP\]\n {6}Browse categories\n/);
  // further down: the ideas row
  assert.match(
    dragStory(NO_BACKLOG, 'k1', 0, below + 3 * card.h),
    /Filter \[release: MVP\]\n {2}idea Browse categories\n/,
  );
  // while a story is dragged, both rows are drawn to drop on
  const dragging = render(`${NO_BACKLOG}layout {\n  shop k1 by 0 ${below}\n}\n`);
  assert.match(dragging.svg, />Backlog</);
  assert.match(dragging.svg, />Ideas</);
  assert.ok(dragging.layout.panels[0].box.h > panel.box.h);
});

test('storymap: text form shows persona, backbone, rows by step, backlog and ideas', () => {
  const src = `storymap shop "Shop" {
  persona: Parent
  goal: Order fast
  release MVP
    The flow
  activity Find
    Browse
      Browse by category [release: MVP, owner: ana]
      Save favorites
  idea Voice search
}`;
  assert.deepEqual(renderText(src).text.trimEnd().split('\n'), [
    'Shop',
    'Persona: Parent',
    'Goal: Order fast',
    '',
    'Find › Browse',
    '',
    'MVP (The flow)',
    '  Browse: Browse by category [@ana]',
    '',
    'Backlog',
    '  Browse: Save favorites',
    '',
    'Ideas',
    '  Voice search',
  ]);
  const ascii = renderText(src, { ascii: true }).text;
  assert.match(ascii, /^[\x20-\x7e\n]*$/);
  assert.match(ascii, /Find > Browse/);
});
