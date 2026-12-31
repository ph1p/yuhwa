import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, parse, render, setPartTone } from '../src/index.ts';
import { panelHandles } from '../src/core/edit/editing.ts';
import { sequenceEditing } from '../src/plugins/sequence.ts';

const data = (src: string) => parse(src).panels[0].data as any;

test('sequence: an id never ends in "-", so a-->b without spaces is a dashed reply', () => {
  const d = parse('sequence s {\n  a-->b: hi\n  a-b->c: ok\n}\n');
  assert.deepEqual(d.diagnostics, []);
  const s = d.panels[0].data as any;
  assert.deepEqual(
    s.parts.map((p: any) => p.id),
    ['a', 'b', 'a-b', 'c'],
  );
  assert.deepEqual(
    s.steps.map((st: any) => [st.from, st.line, st.to]),
    [
      ['a', 'dashed', 'b'],
      ['a-b', 'solid', 'c'],
    ],
  );
  // a dash too many is not quietly folded into an id
  assert.match(render('sequence s {\n  a--->b\n}\n').diagnostics[0]?.message ?? '', /cannot read/);
});

test('sequence: long notes are measured on the left too and never start below 0', () => {
  const long = 'a fairly long note that is much wider than the participant box';
  const src = `sequence s {\n  a -> b: hi\n  note a: ${long}\n  note a, b: ${long} ${long}\n}\n`;
  const r = render(src);
  assert.deepEqual(r.diagnostics, []);
  const p = r.layout.panels[0];
  const svg = r.svg.slice(r.svg.indexOf('data-panel="s"'));
  const notes = [...svg.matchAll(/<rect x="(-?[\d.]+)" y="[^"]*" width="([\d.]+)" height="[^"]*" rx="4"/g)].map(
    (m) => ({
      x: +m[1],
      w: +m[2],
    }),
  );
  assert.equal(notes.length, 2);
  for (const n of notes) {
    assert.ok(n.x >= p.box.x - 0.01, `note at ${n.x} starts left of the panel at ${p.box.x}`);
    assert.ok(n.x + n.w <= p.box.x + p.box.w + 0.01, 'note sticks out on the right');
  }
  // a note over several participants starts 20px left of the first lifeline
  const life = [...svg.matchAll(/<path d="M(-?[\d.]+),[^"]*V/g)].map((m) => +m[1]);
  assert.ok(Math.abs(notes[1].x - (life[0] - 20)) < 0.01);
  // the handle sits where render draws the note
  const handles = panelHandles(p).filter((h) => h.part.startsWith('note'));
  assert.deepEqual(
    handles.map((h) => Math.round(h.x + 9)),
    notes.map((n) => Math.round(n.x)),
  );
});

test('sequence: a participant named like a row does not shadow that row', () => {
  const src = 'sequence s {\n  participant m1\n  m1 -> b: hi\n  note b: x\n}\n';
  // the first lifeline has no handle; m1 here is the message row
  assert.deepEqual(
    panelHandles(render(src).layout.panels[0])
      .map((h) => h.part)
      .sort(),
    ['b', 'm1', 'note1'],
  );
  assert.equal(data(src).parts[0].key, 'p-m1');
  // m1 is the message, p-m1 the participant
  assert.match(setPartTone(src, 's', 'm1', 'red'), /\n {2}participant m1\n {2}m1 -> b: hi \[red\]\n/);
  assert.match(setPartTone(src, 's', 'p-m1', 'red'), /participant m1 \[red\]\n {2}m1 -> b: hi\n/);
  // row offsets in saved layouts still reach the rows when nothing collides
  const plain = 'sequence s {\n  a -> b: hi\n  b -> a: ok\n}\n';
  const h = (s: string) => render(s).layout.panels[0].box.h;
  assert.equal(h(plain + 'layout {\n  s m2 by 30\n}\n'), h(plain) + 30);
  assert.equal(h(src + 'layout {\n  s m1 by 30\n}\n'), h(src) + 30);
  const w = (s: string) => render(s).layout.panels[0].box.w;
  assert.equal(w(src + 'layout {\n  s b by 40\n}\n'), w(src) + 40);
});

test('sequence: a participant list takes labels and props per item', () => {
  const src = 'sequence s {\n  participant u "User" [blue], api "Billing API", db\n  u -> api: pay\n}\n';
  const d = parse(src);
  assert.deepEqual(d.diagnostics, []);
  const svg = render(src).svg;
  assert.match(svg, /Billing API/);
  assert.match(svg, />User</);
});

const SEQ = `sequence s {
  numbered: true
  participant api "API" [blue]   // declared
  actor user "Customer"
  user -> api: hi
  api -> db: find   // lookup
  db --> api: row [red]
  note api: checks
  --- later ---
}
`;

const ed = (edit: Parameters<typeof editPart>[2], src = SEQ) => editPart(src, 's', edit);
const set = (id: string, key: string, value: string | null, src = SEQ) => ed({ op: 'set', id, key, value }, src).source;
const ok = (src: string) => assert.deepEqual(parse(src).diagnostics, [], src);

test('sequence: parts carry fields, values and actions', async () => {
  const { sequenceKind } = await import('../src/plugins/sequence.ts');
  const ps = sequenceEditing.parts!(data(SEQ));
  const by = new Map(ps.map((p) => [p.id, p]));
  assert.deepEqual(
    ps.map((p) => p.id),
    ['api', 'user', 'db', 'm1', 'm2', 'm3', 'note1', 'd1'],
  );
  assert.deepEqual(by.get('user')!.values, { text: 'Customer', type: 'actor' });
  assert.deepEqual(by.get('api')!.actions, ['down', 'add']);
  assert.deepEqual(by.get('db')!.actions, ['up', 'add']);
  assert.deepEqual(by.get('m2')!.values, { text: 'find', arrow: '->', from: 'api', to: 'db' });
  assert.deepEqual(by.get('m2')!.fields!.from, ['api', 'user', 'db']);
  // Mermaid's ->> and -->> are aliases, not choices
  assert.deepEqual(by.get('m2')!.fields!.arrow, ['->', '-->', '..>', '=>']);
  assert.deepEqual(by.get('m1')!.actions, ['down', 'remove', 'add']);
  assert.deepEqual(by.get('note1')!.values, { text: 'checks', over: 'api', to: '' });
  assert.deepEqual(by.get('d1')!.actions, ['up', 'remove']);
  assert.equal(by.get('d1')!.color, false);
  assert.equal(sequenceEditing.adds, 'participant');
  for (const k of Object.keys(sequenceKind.options!)) {
    assert.ok(sequenceKind.help?.[k], `help for ${k}`);
  }
});

test('sequence: edits participants', () => {
  assert.match(set('api', 'text', 'Gateway'), /participant api "Gateway" \[blue\] +\/\/ declared/);
  assert.match(set('api', 'text', null), /participant api \[blue\] +\/\/ declared/);
  assert.match(set('db', 'text', 'Postgres'), /\n {2}participant db "Postgres"\n {2}api -> db: find/);
  assert.match(set('user', 'type', 'participant'), /participant user "Customer"/);
  assert.match(set('db', 'type', 'actor'), /\n {2}actor db\n {2}api -> db/);
  assert.match(set('api', 'color', 'green'), /participant api "API" \[green\]/);
  const list = 'sequence s {\n  participant a "A" [red], b\n  a -> b: hi\n}\n';
  assert.match(set('b', 'text', 'Bee', list), /participant a "A" \[red\], b "Bee"\n/);
  assert.match(set('a', 'text', null, list), /participant a \[red\], b\n/);
  for (const src of [
    set('api', 'text', 'Gateway'),
    set('db', 'text', 'P'),
    set('db', 'type', 'actor'),
    set('b', 'text', 'Bee', list),
  ]) {
    ok(src);
  }
});

test('sequence: participants move, are added and removed only when unused', () => {
  const order = (src: string) => data(src).parts.map((p: any) => p.id);
  const down = ed({ op: 'down', id: 'api' });
  assert.equal(down.id, 'api');
  assert.deepEqual(order(down.source), ['user', 'api', 'db']);
  assert.match(down.source, /actor user "Customer"\n {2}participant api "API" \[blue\] +\/\/ declared\n/);
  const up = ed({ op: 'up', id: 'db' });
  assert.deepEqual(order(up.source), ['api', 'db', 'user']);
  assert.match(up.source, /\[blue\] +\/\/ declared\n {2}participant db\n {2}actor user/);
  const list = 'sequence s {\n  participant a "A", b [red], c\n  a -> c\n}\n';
  assert.deepEqual(order(ed({ op: 'down', id: 'a' }, list).source), ['b', 'a', 'c']);
  assert.match(ed({ op: 'down', id: 'a' }, list).source, /participant b \[red\], a "A", c/);
  const msg = 'sequence s {\n  a -> b: hi\n}\n';
  assert.match(ed({ op: 'up', id: 'b' }, msg).source, /\n {2}participant b\n {2}a -> b: hi/);
  ok(ed({ op: 'up', id: 'b' }, msg).source);

  // a participant a message names is not removed
  assert.equal(ed({ op: 'remove', id: 'db' }).source, SEQ);
  const added = ed({ op: 'add' });
  assert.equal(added.id, 'p1');
  assert.match(added.source, /--- later ---\n {2}participant p1\n\}/);
  ok(added.source);
  assert.deepEqual(order(added.source), ['api', 'user', 'db', 'p1']);
  const decl = 'sequence s {\n  participant a\n  actor x "X"\n  participant b, c\n  a -> b\n}\n';
  const d2 = ed({ op: 'add' }, decl);
  assert.match(d2.source, /participant b, c\n {2}participant p1\n {2}a -> b/);
  assert.match(ed({ op: 'remove', id: 'c' }, decl).source, /participant b\n/);
  assert.doesNotMatch(ed({ op: 'remove', id: 'x' }, decl).source, /actor/);
  const fromApi = ed({ op: 'add', id: 'api' });
  assert.equal(fromApi.id, 'm4');
  assert.match(fromApi.source, /--- later ---\n {2}api -> user: message\n/);
  ok(fromApi.source);
});

test('sequence: edits messages', () => {
  assert.match(set('m2', 'text', 'select *'), /api -> db: select \* +\/\/ lookup/);
  assert.match(set('m2', 'text', null), /\n {2}api -> db +\/\/ lookup/);
  assert.match(set('m3', 'text', null), /db --> api: \[red\]/);
  assert.match(set('m3', 'text', 'rows'), /db --> api: rows \[red\]/);
  assert.match(set('m1', 'text', 'see [1]'), /user -> api: "see \[1\]"/);
  assert.equal(data(set('m1', 'text', 'see [red]')).steps[0].text, 'see [red]');
  const text = String.raw`Save "report.csv" to C:\temp [red]`;
  assert.equal(data(set('m1', 'text', text)).steps[0].text, text);
  assert.match(set('m2', 'arrow', '=>'), /api => db: find/);
  assert.equal(set('m2', 'arrow', '<-'), SEQ);
  assert.match(set('m3', 'from', 'user'), /user --> api: row \[red\]/);
  assert.match(set('m3', 'to', 'db'), /db --> db: row \[red\]/);
  assert.equal(set('m3', 'to', 'nobody'), SEQ);
  assert.match(set('m3', 'color', null), /db --> api: row\n/);
  const r = ed({ op: 'up', id: 'm3' });
  assert.equal(r.id, 'm2');
  assert.match(r.source, /db --> api: row \[red\]\n {2}api -> db: find +\/\/ lookup\n/);
  assert.equal(ed({ op: 'down', id: 'm2' }).source, r.source);
  assert.doesNotMatch(ed({ op: 'remove', id: 'm2' }).source, /find/);
  const add = ed({ op: 'add', id: 'm1' });
  assert.equal(add.id, 'm2');
  assert.match(add.source, /user -> api: hi\n {2}user -> api: message\n/);
  for (const src of [r.source, add.source, set('m3', 'text', null), set('m2', 'arrow', '..>')]) {
    ok(src);
  }
});

test('sequence: edits notes and dividers', () => {
  assert.match(set('note1', 'text', 'hash'), /note api: hash\n/);
  assert.equal(set('note1', 'text', 'slow [red]'), SEQ, 'a trailing color would be read as props');
  for (const text of ['"Report received"', 'Response // served from cache']) {
    assert.equal(data(set('note1', 'text', text)).steps[3].text, text);
  }
  assert.match(set('note1', 'over', 'db'), /note db: checks/);
  assert.match(set('note1', 'to', 'db'), /note api, db: checks/);
  const wide = set('note1', 'to', 'db');
  assert.match(set('note1', 'to', '', wide), /note api: checks/);
  assert.match(set('note1', 'over', 'user', wide), /note user, db: checks/);
  assert.match(set('note1', 'color', 'red'), /note api: checks \[red\]/);
  assert.match(set('note1', 'text', '', set('note1', 'color', 'red')), /note api: \[red\]/);
  const up = ed({ op: 'up', id: 'note1' });
  assert.equal(up.id, 'note1');
  assert.match(up.source, /note api: checks\n {2}db --> api/);
  assert.match(set('d1', 'text', 'after'), /--- after ---\n/);
  assert.match(set('d1', 'text', null), /\n {2}---\n/);
  assert.doesNotMatch(ed({ op: 'remove', id: 'd1' }).source, /later/);
  assert.match(ed({ op: 'up', id: 'd1' }).source, /--- later ---\n {2}note api/);
  for (const src of [
    wide,
    up.source,
    set('d1', 'text', null),
    set('note1', 'text', '', set('note1', 'color', 'red')),
  ]) {
    ok(src);
  }
});

test('sequence: Mermaid ->> and -->> read as -> and -->', () => {
  const d = parse('sequence s {\n  a ->> b: hi\n  b -->> a: ok\n}\n');
  assert.deepEqual(d.diagnostics, []);
  assert.deepEqual(
    data('sequence s {\n  a ->> b: hi\n  b -->> a: ok\n}\n').steps.map((st: any) => [st.from, st.line, st.to, st.text]),
    [
      ['a', 'solid', 'b', 'hi'],
      ['b', 'dashed', 'a', 'ok'],
    ],
  );
  // editing the arrow replaces the alias whole
  assert.equal(set('m1', 'arrow', '..>', 'sequence s {\n  a ->> b: hi\n}\n'), 'sequence s {\n  a ..> b: hi\n}\n');
});

test('sequence: participants, lists, messages, notes', () => {
  const d = parse(
    'sequence s {\n  numbered: true\n  actor u "User"\n  participant a, b\n  u -> a: hi\n  a --> u: ok\n  note a, b: both\n  --- part ---\n}\n',
  );
  assert.deepEqual(d.diagnostics, []);
  const seq = d.panels[0].data as { parts: { id: string; actor: boolean }[]; steps: { kind: string }[] };
  assert.deepEqual(
    seq.parts.map((p) => p.id),
    ['u', 'a', 'b'],
  );
  assert.equal(seq.parts[0].actor, true);
  assert.deepEqual(
    seq.steps.map((s) => s.kind),
    ['msg', 'msg', 'note', 'divider'],
  );
});

test('sequence: message props, lifelines and restyle keep the rest', () => {
  const src =
    'sequence s {\n  lifeline: #ff0000\n  lifeline-style: dotted\n  a -> b: hi [green, stroke-width: 3, style: dotted, head: open]\n  b -> a: ok [x]\n}\n';
  const r = render(src);
  assert.deepEqual(r.diagnostics, []);
  assert.match(r.svg, /<path d="M[^"]*V[^"]*" stroke="#ff0000"[^>]*stroke-dasharray="0\.1 /);
  assert.match(r.svg, /stroke-width="3" stroke-dasharray="0\.3 /);
  // an open head is a polyline, not a filled triangle
  assert.match(r.svg, /<path d="M[^"]*L[^"]*L[^"]*" fill="none"/);
  // a bracket that is not message props stays text
  assert.match(r.svg, />ok \[x\]</);
  assert.match(setPartTone(src, 's', 'm1', 'blue'), /hi \[blue, stroke-width: 3, style: dotted, head: open\]/);
});
