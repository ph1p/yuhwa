import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, parse, setPartTone, type PartEdit } from '../src/index.ts';
import { timelineEditing, timelineKind } from '../src/plugins/timeline.ts';
import { renderText } from '../src/index.ts';

const SRC = `timeline roadmap "Roadmap" {
  2025: Private beta
    - 40 design partners
    // a comment
  Q2 [green]: **Launch**
  2026 Q4: EU region [amber]
}
`;

const ed = (edit: PartEdit, src = SRC) => editPart(src, 'roadmap', edit);
const set = (id: string, key: string, value: string | null, src = SRC) => ed({ op: 'set', id, key, value }, src).source;
const parts = (src: string) => timelineEditing.parts!(parse(src).panels[0].data as any);

test('timeline: parts carry when, text and moves', () => {
  const list = parts(SRC);
  assert.deepEqual(
    list.map((p) => p.id),
    ['2025', 'Q2', 'e3'],
  );
  assert.deepEqual(list[1].values, { when: 'Q2', text: '**Launch**' });
  assert.deepEqual(list[0].actions, ['down', 'remove']);
  assert.deepEqual(list[1].actions, ['up', 'down', 'remove']);
  assert.deepEqual(list[2].actions, ['up', 'remove']);
  assert.equal(timelineEditing.adds, 'event');
  assert.ok(Object.keys(timelineKind.options!).every((k) => timelineKind.help?.[k]));
});

test('timeline: sets when, text and color in place', () => {
  const r = ed({ op: 'set', id: 'Q2', key: 'when', value: '2025 Q2' });
  assert.equal(r.source, SRC.replace('  Q2 [green]', '  2025 Q2 [green]'));
  assert.equal(r.id, 'e2');
  assert.equal(set('e3', 'text', 'EU and US'), SRC.replace('EU region [amber]', 'EU and US [amber]'));
  assert.equal(set('2025', 'text', 'Beta'), SRC.replace('Private beta', 'Beta'));
  assert.equal(set('Q2', 'color', 'red'), SRC.replace('[green]', '[red]'));
  assert.equal(set('Q2', 'color', null), SRC.replace(' [green]', ''));
  assert.equal(set('e3', 'color', 'teal'), SRC.replace('[amber]', '[teal]'));
  assert.equal(set('2025', 'color', 'blue'), SRC.replace('2025:', '2025 [blue]:'));
  // values that would read back as something else are refused
  assert.equal(set('2025', 'when', 'a: b'), SRC);
  assert.equal(set('2025', 'text', 'Beta [red]'), SRC);
  assert.equal(set('2025', 'text', ''), SRC);
});

test('timeline: moves an event with its details; lines between stay put', () => {
  const r = ed({ op: 'down', id: '2025' });
  assert.equal(
    r.source,
    `timeline roadmap "Roadmap" {
  Q2 [green]: **Launch**
    // a comment
  2025: Private beta
    - 40 design partners
  2026 Q4: EU region [amber]
}
`,
  );
  assert.equal(r.id, '2025');
  assert.equal(ed({ op: 'up', id: '2025' }, r.source).source, SRC);
  const up = ed({ op: 'up', id: 'e3' });
  assert.equal(up.id, 'e2');
  assert.match(up.source, /2026 Q4: EU region \[amber\]\n {2}Q2/);
  assert.equal(ed({ op: 'up', id: '2025' }).source, SRC);
  assert.equal(ed({ op: 'down', id: 'e3' }).source, SRC);
});

test('timeline: removes an event with its details and adds one', () => {
  const out = ed({ op: 'remove', id: '2025' }).source;
  assert.doesNotMatch(out, /Private beta|design partners/);
  assert.match(out, /\/\/ a comment/);
  assert.deepEqual(parse(out).diagnostics, []);
  const r = ed({ op: 'add' });
  assert.match(r.source, /EU region \[amber\]\n {2}Next: New event\n\}/);
  assert.equal(r.id, 'Next');
  const y = ed({ op: 'add' }, 'timeline roadmap {\n  2024: A\n}\n');
  assert.equal(y.source, 'timeline roadmap {\n  2024: A\n  2025: New event\n}\n');
  assert.equal(ed({ op: 'add' }, 'timeline roadmap {\n}\n').source, 'timeline roadmap {\n  Next: New event\n}\n');
  assert.deepEqual(parse(r.source).diagnostics, []);
});

test('timeline recolor skips a line that only looks like an event before props come off', () => {
  const src = 'timeline t {\n  a: [red]\n  b: Launch\n  c: Ship\n}\n';
  const out = setPartTone(src, 't', 'b', 'green');
  assert.match(out, /\n  a: \[red\]\n/);
  assert.match(out, /\n  b \[green\]: Launch\n/);
  assert.match(out, /\n  c: Ship\n/);
});

test('timeline: text form lists events with their details', () => {
  const source = 'timeline t {\n  2025 Q1: Beta\n    40 **partners**\n  Q2 [green]: Launch\n}';
  assert.deepEqual(renderText(source).text.trimEnd().split('\n'), [
    '2025 Q1  ● Beta',
    '           · 40 partners',
    'Q2       ● Launch',
  ]);
  const ascii = renderText(source, { ascii: true }).text;
  assert.match(ascii, /^[\x20-\x7e\n]*$/);
  assert.match(ascii, /Q2 {7}\* Launch/);
});
