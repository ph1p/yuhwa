import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  editPart,
  parse,
  render,
  setPartTone,
  writePanelDrag,
  type Box,
  type PartEdit,
  renderText,
} from '../src/index.ts';
import { use } from '../src/core/plugin.ts';
import { kanbanEditing, kanban, kanbanKind } from '../src/plugins/kanban.ts';
import { panelHandles } from '../src/core/edit/editing.ts';

use(kanban);

const SRC = `kanban sprint "Sprint 12" {
  Todo [gray]
    Write docs [owner: ana, priority: high]
    **Fix** login [red]
  Doing [blue, limit: 1]
    API v2 [ticket: MER-12]
      needs the new auth flow
    {chip | chip} cache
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
  assert.equal(cols[1].cards[1].text, '{chip | chip} cache');
});

test('kanban: warns on a card without a column and a bad priority', () => {
  const msgs = parse('kanban k {\n    orphan\n  Todo\n    a [priority: urgent]\n}\n')
    .diagnostics.map((x) => x.message)
    .join('\n');
  assert.match(msgs, /no column above it/);
  assert.match(msgs, /priority "urgent"/);
});

test('kanban: parts and restyle', () => {
  const parts = kanbanEditing.parts!(data(SRC));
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
  assert.match(out, /Write docs \[teal, owner: ana, priority: high\]/);
  out = setPartTone(out, 'sprint', 'doing', 'amber');
  assert.match(out, /Doing \[amber, limit: 1\]/);
  out = setPartTone(out, 'sprint', 'k2', null);
  assert.match(out, /\*\*Fix\*\* login$/m);
  out = setPartTone(out, 'sprint', 'k4', 'pink');
  assert.match(out, /\{chip \| chip\} cache \[pink\]/);
  const cols = data(out);
  assert.equal(cols[1].cards[1].tone, 'pink');
  assert.equal(cols[1].cards[0].details.length, 1);
});

test('kanban: renders end to end, flags WIP over limit', () => {
  const r = render(SRC + 'layout {\n  sprint done by 30\n}\n');
  assert.equal(r.diagnostics.filter((x) => x.severity === 'error').length, 0);
  assert.match(r.svg, />2\/1</);
  assert.match(r.svg, /@ana/);
  assert.match(r.svg, /MER-12/);
});

test('kanban: color reads bare and as color:', () => {
  const cols = data('kanban k {\n  A [color: teal]\n    x [color: red]\n    y [#123456]\n}\n');
  assert.equal(cols[0].tone, 'teal');
  assert.equal(cols[0].cards[0].tone, 'red');
  assert.equal(cols[0].cards[1].tone, '#123456');
  assert.deepEqual(cols[0].cards[0].chips, []);
  const out = setPartTone('kanban k {\n  A\n    x [color: red, owner: bo]\n}\n', 'k', 'k1', 'blue');
  assert.match(out, /x \[blue, owner: bo\]/);
  assert.doesNotMatch(out, /tone/);
});

test('kanban: editPart sets fields, moves, adds and removes', () => {
  const e = (edit: PartEdit, src = SRC) => editPart(src, 'sprint', edit).source;
  const id = (edit: PartEdit) => editPart(SRC, 'sprint', edit).id;
  const body = (s: string) => s.split('\n').slice(1, -2);
  // fields on cards and columns
  assert.match(e({ op: 'set', id: 'k2', key: 'priority', value: 'low' }), /\*\*Fix\*\* login \[red, priority: low\]/);
  assert.match(e({ op: 'set', id: 'k1', key: 'owner', value: null }), /Write docs \[priority: high\]\n/);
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
    '    API v2 [ticket: MER-12]',
    '      needs the new auth flow',
  ]);
  // order within a column, and of columns
  assert.deepEqual(body(e({ op: 'down', id: 'k1' })).slice(1, 3), [
    '    **Fix** login [red]',
    '    Write docs [owner: ana, priority: high]',
  ]);
  assert.equal(e({ op: 'up', id: 'k1' }), SRC);
  assert.equal(body(e({ op: 'up', id: 'doing' }))[0], '  Doing [blue, limit: 1]');
  assert.equal(body(e({ op: 'down', id: 'done' })).length, body(SRC).length);
  // add and remove
  assert.match(e({ op: 'add', id: 'done' }), / {2}Done \[green\]\n {4}New card\n\}/);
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
  const k1 = kanbanEditing.parts!(parse(SRC).panels[0].data as never).find((p) => p.id === 'k1')!;
  assert.deepEqual(k1.values, { text: 'Write docs', column: 'todo', owner: 'ana', priority: 'high' });
  assert.deepEqual(k1.fields!.column, ['todo', 'doing', 'done']);
});

test('kanban: a blank or invalid limit warns and sets none', () => {
  for (const v of ['', ' ', 'abc', '-1']) {
    const src = `kanban k {\n  Todo [limit: ${v}]\n    a\n}\n`;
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
  const src = 'kanban k {\n  Todo\n    b\n  Done\n}\n';
  const set = (id: string, value: string) => editPart(src, 'k', { op: 'set', id, key: 'text', value });
  // a trailing bracket would become the card's props
  assert.equal(set('k1', 'b [red]').source, src);
  assert.equal(set('k1', 'two\nlines').source, src);
  // plain text still goes through
  assert.deepEqual(set('k1', 'c [draft'), { source: src.replace('    b', '    c [draft'), id: 'k1' });
  assert.deepEqual(set('todo', 'Next up'), { source: src.replace('Todo', 'Next up'), id: 'next-up' });
});

test('kanban: cards: compact and counts: hide header options', () => {
  const head = (props: string) => SRC.replace('"Sprint 12" {', `"Sprint 12" {\n  ${props}`);
  const compact = render(head('cards: compact'));
  assert.deepEqual(compact.diagnostics, []);
  assert.doesNotMatch(compact.svg, /@ana|MER-12|needs the new auth flow/);
  assert.match(compact.svg, /API v2/);
  const h = (svg: string) => Number(svg.match(/height="([\d.]+)"/)![1]);
  assert.ok(h(compact.svg) < h(render(SRC).svg));
  const bare = render(head('counts: hide'));
  assert.deepEqual(bare.diagnostics, []);
  assert.doesNotMatch(bare.svg, />2\/1</);
  assert.match(bare.svg, /stroke-width="2"/, 'a column over its limit still turns red');
  assert.ok(Object.keys(kanbanKind.options!).every((k) => kanbanKind.help?.[k]));
});

test('kanban: a dragged card moves to the column and place it is dropped on', () => {
  const src =
    'kanban sprint "Sprint" {\n  Todo\n    Write docs [owner: ana]\n      a detail\n    Fix login\n  Doing\n    API v2\n  Done\n}\n';
  const drag = (part: string, to: (areas: Record<string, Box>) => { x: number; y: number }) => {
    const { diagram, layout } = render(src);
    const panel = layout.panels[0];
    const areas = Object.fromEntries(
      panelHandles(panel)
        .filter((handle) => handle.areas)
        .map((handle) => [handle.part, handle.areas![0]]),
    );
    const handle = panelHandles(panel).find((candidate) => candidate.part === part)!;
    diagram.layout.panels = { sprint: { parts: { [part]: to(areas) } } };
    return writePanelDrag(src, diagram, 'sprint', handle);
  };
  assert.deepEqual(
    panelHandles(render(src).layout.panels[0])
      .filter((handle) => handle.areas)
      .map((handle) => handle.part),
    ['k1', 'k2', 'k3'],
  );
  // Write docs, with its detail, to the empty Done column
  const done = drag('k1', ({ k1, k3 }) => ({ x: 2 * (k3.x - k1.x), y: 0 }));
  assert.equal(
    done,
    src
      .replace('    Write docs [owner: ana]\n      a detail\n', '')
      .replace('  Done\n', '  Done\n    Write docs [owner: ana]\n      a detail\n'),
  );
  // API v2 to the top of Todo
  assert.match(
    drag('k3', ({ k1, k3 }) => ({ x: k1.x - k3.x, y: k1.y - k3.y - 4 })),
    /Todo\n {4}API v2\n {4}Write docs/,
  );
  // a nudge changes nothing and writes no layout block
  assert.equal(
    drag('k1', () => ({ x: 0, y: 3 })),
    src,
  );
});

test('kanban: a dragged card keeps its own trailing comment', () => {
  const src = 'kanban sprint {\n  Todo\n    Write docs  // urgent\n    Fix login\n  Done // shipped\n}\n';
  const { diagram, layout } = render(src);
  const handles = panelHandles(layout.panels[0]);
  const areaOf = (part: string) => handles.find((handle) => handle.part === part)!.areas![0];
  const [first, second] = [areaOf('k1'), areaOf('k2')];
  const handle = handles.find((candidate) => candidate.part === 'k1')!;
  diagram.layout.panels = { sprint: { parts: { k1: { x: 0, y: second.y + second.h - first.y + 4 } } } };
  assert.equal(
    writePanelDrag(src, diagram, 'sprint', handle),
    'kanban sprint {\n  Todo\n    Fix login\n    Write docs  // urgent\n  Done // shipped\n}\n',
  );
});

test('kanban: text form lists columns with counts, cards with chips and details', () => {
  const src = `kanban sprint "Sprint 12" {
  Todo
    Write **docs** [owner: ana, priority: high]
  Doing [limit: 1]
    API v2 [ticket: MER-12]
      needs the new auth flow
    Cache
}`;
  assert.deepEqual(renderText(src).text.trimEnd().split('\n'), [
    'Sprint 12',
    'Todo (1)',
    '  • Write docs [@ana, high]',
    'Doing (2/1) OVER LIMIT',
    '  • API v2 [MER-12]',
    '      needs the new auth flow',
    '  • Cache',
  ]);
  assert.match(renderText(src, { ascii: true }).text, /^[\x20-\x7e\n]*$/);
});
