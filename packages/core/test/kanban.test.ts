import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, parse, render, setPartTone, type PartEdit } from '../src/index.ts';
import { use } from '../src/core/plugin.ts';
import { kanban, kanbanKind } from '../src/plugins/kanban.ts';

use(kanban);

const SRC = `kanban sprint "Sprint 12" {
  Todo [gray]
    - Write docs [owner: ana, priority: high]
    - **Fix** login [red]
  Doing [blue, limit: 1]
    - API v2 [ticket: MER-12]
      needs the new auth flow
    - [[chip]] cache
  Done [green]
}
`;

const data = (src: string) => parse(src).panels[0].data as any;

test('kanban: parses columns, cards, chips and details', () => {
  const d = parse(SRC);
  assert.deepEqual(d.diagnostics, []);
  const cols = d.panels[0].data as any;
  assert.deepEqual(
    cols.map((c: any) => [c.id, c.title, c.tone, c.cards.length]),
    [
      ['todo', 'Todo', 'gray', 2],
      ['doing', 'Doing', 'blue', 2],
      ['done', 'Done', 'green', 0],
    ],
  );
  assert.equal(cols[1].limit, 1);
  assert.deepEqual(
    cols[0].cards[0].chips.map((c: any) => [c.text, c.tone]),
    [
      ['@ana', undefined],
      ['high', 'red'],
    ],
  );
  assert.equal(cols[0].cards[1].tone, 'red');
  assert.equal(cols[0].cards[1].text, '**Fix** login');
  assert.deepEqual(cols[1].cards[0].details, ['needs the new auth flow']);
  assert.equal(cols[1].cards[1].text, '[[chip]] cache');
});

test('kanban: warns on a card without a column and a bad priority', () => {
  const msgs = parse('kanban k {\n  - orphan\n  Todo\n    - a [priority: urgent]\n}\n')
    .diagnostics.map((x) => x.message)
    .join('\n');
  assert.match(msgs, /needs a column/);
  assert.match(msgs, /priority "urgent"/);
});

test('kanban: parts and restyle', () => {
  const parts = kanbanKind.parts!(data(SRC));
  assert.deepEqual(
    parts.map((p) => [p.id, p.kind]),
    [
      ['todo', 'column'],
      ['k1', 'card'],
      ['k2', 'card'],
      ['doing', 'column'],
      ['k3', 'card'],
      ['k4', 'card'],
      ['done', 'column'],
    ],
  );
  let out = setPartTone(SRC, 'sprint', 'k1', 'teal');
  assert.match(out, /- Write docs \[teal, owner: ana, priority: high\]/);
  out = setPartTone(out, 'sprint', 'doing', 'amber');
  assert.match(out, /Doing \[amber, limit: 1\]/);
  out = setPartTone(out, 'sprint', 'k2', null);
  assert.match(out, /- \*\*Fix\*\* login$/m);
  out = setPartTone(out, 'sprint', 'k4', 'pink');
  assert.match(out, /- \[\[chip\]\] cache \[pink\]/);
  const cols = data(out);
  assert.equal(cols[1].cards[1].tone, 'pink');
  assert.equal(cols[1].cards[0].details.length, 1);
});

test('kanban: renders end to end, flags WIP over limit', () => {
  const r = render(SRC + 'layout {\n  sprint:done 30\n}\n');
  assert.equal(r.diagnostics.filter((x) => x.severity === 'error').length, 0);
  assert.match(r.svg, /^<svg/);
  assert.match(r.svg, />2\/1</);
  assert.match(r.svg, /@ana/);
  assert.match(r.svg, /MER-12/);
});

test('kanban: color reads bare, color: and legacy tone:', () => {
  const cols = data('kanban k {\n  A [color: teal]\n    - x [tone: red]\n    - y [#123456]\n}\n');
  assert.equal(cols[0].tone, 'teal');
  assert.equal(cols[0].cards[0].tone, 'red');
  assert.equal(cols[0].cards[1].tone, '#123456');
  assert.deepEqual(cols[0].cards[0].chips, []);
  const out = setPartTone('kanban k {\n  A\n    - x [tone: red, owner: bo]\n}\n', 'k', 'k1', 'blue');
  assert.match(out, /- x \[blue, owner: bo\]/);
  assert.doesNotMatch(out, /tone/);
});

test('kanban: editPart sets fields, moves, adds and removes', () => {
  const e = (edit: PartEdit, src = SRC) => editPart(src, 'sprint', edit).source;
  const id = (edit: PartEdit) => editPart(SRC, 'sprint', edit).id;
  const body = (s: string) => s.split('\n').slice(1, -2);
  // fields on cards and columns
  assert.match(e({ op: 'set', id: 'k2', key: 'priority', value: 'low' }), /- \*\*Fix\*\* login \[red, priority: low\]/);
  assert.match(e({ op: 'set', id: 'k1', key: 'owner', value: null }), /- Write docs \[priority: high\]\n/);
  assert.match(
    e({ op: 'set', id: 'doing', key: 'text', value: 'In progress' }),
    /\n {2}In progress \[blue, limit: 1\]\n/,
  );
  assert.match(e({ op: 'set', id: 'doing', key: 'limit', value: '3' }), /Doing \[blue, limit: 3\]/);
  assert.equal(e({ op: 'set', id: 'k1', key: 'nope', value: 'x' }), SRC);
  // a card moves with its details, re-indented under the target column
  const moved = e({ op: 'set', id: 'k3', key: 'column', value: 'done' });
  assert.deepEqual(body(moved).slice(-3), [
    '  Done [green]',
    '    - API v2 [ticket: MER-12]',
    '      needs the new auth flow',
  ]);
  // order within a column, and of columns
  assert.deepEqual(body(e({ op: 'down', id: 'k1' })).slice(1, 3), [
    '    - **Fix** login [red]',
    '    - Write docs [owner: ana, priority: high]',
  ]);
  assert.equal(e({ op: 'up', id: 'k1' }), SRC);
  assert.equal(body(e({ op: 'up', id: 'doing' }))[0], '  Doing [blue, limit: 1]');
  assert.equal(body(e({ op: 'down', id: 'done' })).length, body(SRC).length);
  // add and remove
  assert.match(e({ op: 'add', id: 'done' }), / {2}Done \[green\]\n {4}- New card\n\}/);
  assert.match(e({ op: 'add' }), / {2}Done \[green\]\n {2}New column\n\}/);
  assert.ok(!e({ op: 'remove', id: 'doing' }).includes('API v2'));
  assert.ok(!e({ op: 'remove', id: 'k3' }).includes('needs the new auth flow'));
  // the edited part's id afterwards: numbered ids follow position
  assert.equal(id({ op: 'down', id: 'k1' }), 'k2');
  assert.equal(id({ op: 'set', id: 'k3', key: 'column', value: 'done' }), 'k4');
  assert.equal(id({ op: 'set', id: 'k1', key: 'column', value: 'done' }), 'k4');
  assert.equal(id({ op: 'set', id: 'doing', key: 'text', value: 'In progress' }), 'in-progress');
  assert.equal(id({ op: 'add', id: 'todo' }), 'k3');
  assert.equal(id({ op: 'add' }), 'new-column');
  assert.equal(id({ op: 'remove', id: 'k1' }), undefined);
  assert.equal(id({ op: 'up', id: 'k1' }), undefined);
  // parts describe what an editor can set
  const k1 = kanbanKind.parts!(parse(SRC).panels[0].data as never).find((p) => p.id === 'k1')!;
  assert.deepEqual(k1.values, { text: 'Write docs', column: 'todo', owner: 'ana', priority: 'high' });
  assert.deepEqual(k1.fields!.column, ['todo', 'doing', 'done']);
});

test('kanban: a blank or invalid limit warns and sets none', () => {
  for (const v of ['', ' ', 'abc', '-1']) {
    const src = `kanban k {\n  Todo [limit: ${v}]\n    - a\n}\n`;
    const d = parse(src);
    assert.equal(data(src)[0].limit, undefined, v);
    assert.match(d.diagnostics[0]?.message ?? '', /limit expects a number/, v);
    assert.doesNotMatch(render(src).svg, />1\/0</);
  }
  assert.equal(data('kanban k {\n  Todo [limit: 0]\n}\n')[0].limit, 0);
  // the editor cannot write one either
  assert.equal(
    editPart('kanban k {\n  Todo\n}\n', 'k', { op: 'set', id: 'todo', key: 'limit', value: 'x' }).id,
    undefined,
  );
});

test('kanban: text that would read back as something else is refused', () => {
  const src = 'kanban k {\n  Todo\n    - b\n  Done\n}\n';
  const set = (id: string, value: string) => editPart(src, 'k', { op: 'set', id, key: 'text', value });
  // a column title starting with "- " would turn the column into a card
  assert.equal(set('todo', '- x').source, src);
  assert.equal(set('todo', '* x').source, src);
  // a trailing bracket would become the card's props
  assert.equal(set('k1', 'b [red]').source, src);
  assert.equal(set('k1', 'two\nlines').source, src);
  // plain text still goes through
  assert.deepEqual(set('k1', 'c [draft'), { source: src.replace('- b', '- c [draft'), id: 'k1' });
  assert.deepEqual(set('todo', 'Next up'), { source: src.replace('Todo', 'Next up'), id: 'next-up' });
});

test('kanban: cards: compact and counts: none header options', () => {
  const head = (props: string) => SRC.replace('"Sprint 12" {', `"Sprint 12" [${props}] {`);
  const compact = render(head('cards: compact'));
  assert.deepEqual(compact.diagnostics, []);
  assert.doesNotMatch(compact.svg, /@ana|MER-12|needs the new auth flow/);
  assert.match(compact.svg, /API v2/);
  const h = (svg: string) => Number(svg.match(/height="([\d.]+)"/)![1]);
  assert.ok(h(compact.svg) < h(render(SRC).svg));
  const bare = render(head('counts: none'));
  assert.deepEqual(bare.diagnostics, []);
  assert.doesNotMatch(bare.svg, />2\/1</);
  assert.match(bare.svg, /stroke-width="2"/, 'a column over its limit still turns red');
  assert.ok(Object.keys(kanbanKind.options!).every((k) => kanbanKind.help?.[k]));
});
