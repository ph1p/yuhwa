import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, fromMermaid, parse, render, setPartTone, writePanelDrag } from '../src/index.ts';
import { use } from '../src/core/plugin.ts';
import { journeyEditing, journey, journeyKind } from '../src/plugins/journey.ts';
import { panelHandles } from '../src/core/edit/editing.ts';

use(journey);

const SRC = `journey day "My working day" {
  --- Go to work ---
    Make tea: 5 by Me
    Go upstairs: 3 by Me, Cat
  --- Go home [green] ---
    Sit down [red]: 4
}
`;

const data = (src: string) => parse(src).panels[0].data as any;
const inner = (src: string) => src.slice(src.indexOf('{\n') + 2, src.lastIndexOf('}'));

test('journey: parses sections, tasks, scores and actors', () => {
  const d = parse(SRC);
  assert.deepEqual(d.diagnostics, []);
  const j = data(SRC);
  assert.deepEqual(
    j.sections.map((s: any) => [s.id, s.name, s.tone]),
    [
      ['s1', 'Go to work', undefined],
      ['s2', 'Go home', 'green'],
    ],
  );
  assert.deepEqual(
    j.tasks.map((t: any) => [t.id, t.label, t.score, t.actors, t.tone, t.section]),
    [
      ['t1', 'Make tea', 5, ['Me'], undefined, 0],
      ['t2', 'Go upstairs', 3, ['Me', 'Cat'], undefined, 0],
      ['t3', 'Sit down', 4, [], 'red', 1],
    ],
  );
  assert.deepEqual(j.actors, ['Me', 'Cat']);
  assert.equal(j.legend, 'bottom');
  assert.equal(j.faces, true);
});

test('journey: quoted labels and actors, tasks above any section', () => {
  const j = data(`journey j {
  "Pay: card": 2 by "Smith, J", Me
  Plain: 1
}`);
  assert.deepEqual(
    j.tasks.map((t: any) => [t.label, t.actors, t.section]),
    [
      ['Pay: card', ['Smith, J', 'Me'], -1],
      ['Plain', [], -1],
    ],
  );
});

test('journey: warns on bad scores, unreadable lines and empty sections', () => {
  const d = parse(`journey j {
  --- ---
  A: 9
  B: 0 by Me
  C: x
  D
  title Day
}`);
  const msgs = d.diagnostics.map((x) => x.message);
  assert.ok(msgs.some((m) => /section needs a name/.test(m)));
  assert.ok(msgs.some((m) => /score 9 is outside 1–5/.test(m)));
  assert.ok(msgs.some((m) => /score 0 is outside 1–5/.test(m)));
  assert.ok(msgs.some((m) => /"C" needs a score/.test(m)));
  assert.ok(msgs.some((m) => /cannot read "D"/.test(m)));
  assert.ok(msgs.some((m) => /title in the panel header/.test(m)));
  assert.ok(d.diagnostics.every((x) => x.severity === 'warning'));
  const j = d.panels[0].data as any;
  assert.deepEqual(
    j.tasks.map((t: any) => [t.label, t.score]),
    [
      ['A', 5],
      ['B', 1],
    ],
  );
});

test('journey: header props', () => {
  const j = data('journey j {\n  legend: right\n  faces: hide\n  A: 3\n}');
  assert.equal(j.legend, 'right');
  assert.equal(j.faces, false);
  assert.ok(journeyKind.options?.legend.includes('none'));
});

test('journey: renders faces, bands, actors and legend', () => {
  const { svg, diagnostics } = render(SRC);
  assert.deepEqual(diagnostics, []);
  assert.match(svg, /Go to work/);
  assert.match(svg, /Make tea/);
  assert.match(svg, /data-part="t1"/);
  assert.match(svg, /data-part="s2"/);
  assert.match(svg, /<text[^>]*>Cat<\/text>/);
  for (const variant of [
    'theme: dark\n' + SRC,
    SRC.replace('journey day "My working day" {', 'journey day {\n  faces: hide\n  legend: right'),
    SRC.replace('journey day "My working day" {', 'journey day {\n  legend: none'),
    'journey empty {\n}\n',
  ]) {
    const r = render(variant);
    assert.ok(!r.diagnostics.some((x) => x.severity === 'error'), variant);
    assert.ok(r.svg.startsWith('<svg'));
  }
  const none = render(SRC.replace('journey day "My working day" {', 'journey day {\n  legend: none'));
  assert.doesNotMatch(none.svg, /<text[^>]*>Cat<\/text>/);
});

test('journey: Mermaid converts to a journey panel', () => {
  const { source, warnings } = fromMermaid(`journey
  title My day
  section Work
    Make tea: 5: Me
    Do work: 7: Me, Cat
  section Home
    Sit down: 4
`);
  assert.equal(
    source,
    `journey my-day "My day" {
  --- Work ---
  Make tea: 5 by Me
  Do work: 5 by Me, Cat
  --- Home ---
  Sit down: 4
}
`,
  );
  assert.equal(warnings.length, 1);
  assert.match(warnings[0].message, /clamped to 5/);
  const d = parse(source);
  assert.deepEqual(d.diagnostics, []);
  assert.equal(d.panels[0].kind, 'journey');
});

test('journey: parts list sections with their tasks', () => {
  const parts = journeyEditing.parts!(data(SRC));
  assert.deepEqual(
    parts.map((p) => [p.id, p.kind]),
    [
      ['s1', 'Go to work'],
      ['t1', 'Go to work'],
      ['t2', 'Go to work'],
      ['s2', 'Go home'],
      ['t3', 'Go home'],
    ],
  );
  const t2 = parts.find((p) => p.id === 't2')!;
  assert.deepEqual(t2.values, { text: 'Go upstairs', score: '3', actors: 'Me, Cat' });
  assert.deepEqual(t2.fields, { text: 'text', score: 'number', actors: 'text' });
});

test('journey: editPart sets text, score, actors and color', () => {
  const set = (id: string, key: string, value: string) => editPart(SRC, 'day', { op: 'set', id, key, value }).source;
  assert.match(set('t1', 'text', 'Brew coffee'), /\n {4}Brew coffee: 5 by Me\n/);
  assert.match(set('t1', 'text', 'Pay: card'), /\n {4}"Pay: card": 5 by Me\n/);
  assert.match(set('t2', 'score', '1'), /\n {4}Go upstairs: 1 by Me, Cat\n/);
  assert.match(set('t2', 'actors', 'Dog, "Smith, J"'), /Go upstairs: 3 by Dog, "Smith, J"\n/);
  assert.match(set('t2', 'actors', ''), /\n {4}Go upstairs: 3\n/);
  assert.match(set('t3', 'color', ''), /\n {4}Sit down: 4\n/);
  assert.match(set('t1', 'color', 'teal'), /\n {4}Make tea \[teal\]: 5 by Me\n/);
  assert.match(set('s1', 'text', 'Morning'), /\n {2}--- Morning ---\n/);
  assert.match(set('s2', 'color', 'amber'), /\n {2}--- Go home \[amber\] ---\n/);
  assert.match(setPartTone(SRC, 'day', 't2', 'violet'), /Go upstairs \[violet\]: 3 by Me, Cat/);
  // refused: out of range, not a number, empty text, unknown color, unknown key
  for (const [id, key, value] of [
    ['t1', 'score', '6'],
    ['t1', 'score', 'x'],
    ['t1', 'text', ''],
    ['t1', 'color', 'nope'],
    ['t1', 'when', 'today'],
    ['s1', 'text', ''],
    ['t1', 'text', 'a\nb'],
  ]) {
    assert.equal(set(id, key, value), SRC, `${id}.${key} = ${value}`);
  }
});

test('journey: editPart moves, removes and adds', () => {
  const ed = (edit: Parameters<typeof editPart>[2]) => editPart(SRC, 'day', edit);
  // a task moves past its neighbour, and across a section line
  assert.equal(
    inner(ed({ op: 'down', id: 't1' }).source),
    '  --- Go to work ---\n    Go upstairs: 3 by Me, Cat\n    Make tea: 5 by Me\n  --- Go home [green] ---\n    Sit down [red]: 4\n',
  );
  const across = ed({ op: 'down', id: 't2' });
  assert.equal(
    inner(across.source),
    '  --- Go to work ---\n    Make tea: 5 by Me\n  --- Go home [green] ---\n    Go upstairs: 3 by Me, Cat\n    Sit down [red]: 4\n',
  );
  assert.equal(across.id, 't2');
  assert.equal(ed({ op: 'down', id: 't3' }).source, SRC);
  assert.equal(ed({ op: 'up', id: 's1' }).source, SRC);
  // a section moves with its tasks
  const up = ed({ op: 'up', id: 's2' });
  assert.equal(
    inner(up.source),
    '  --- Go home [green] ---\n    Sit down [red]: 4\n  --- Go to work ---\n    Make tea: 5 by Me\n    Go upstairs: 3 by Me, Cat\n',
  );
  assert.equal(up.id, 's1');
  assert.doesNotMatch(ed({ op: 'remove', id: 't2' }).source, /Go upstairs/);
  const noSection = ed({ op: 'remove', id: 's2' }).source;
  assert.doesNotMatch(noSection, /Go home/);
  assert.equal(data(noSection).tasks.length, 3);
  // add a task to a section, or a new section
  const task = ed({ op: 'add', id: 's1' });
  assert.match(task.source, /Go upstairs: 3 by Me, Cat\n {4}New task: 3\n {2}--- Go home/);
  assert.equal(task.id, 't3');
  const sec = ed({ op: 'add' });
  assert.match(sec.source, /Sit down \[red\]: 4\n {2}--- New section ---\n {4}New task: 3\n\}/);
  assert.equal(sec.id, 's3');
  assert.deepEqual(parse(sec.source).diagnostics, []);
});

function dragPart(src: string, part: string, x: number, y: number) {
  const { diagram, layout } = render(src);
  const panel = layout.panels[0];
  const handle = panelHandles(panel).find((h) => h.part === part)!;
  const parts = (((diagram.layout.panels ??= {})[panel.decl.id] ??= {}).parts ??= {});
  parts[part] = { x, y };
  return writePanelDrag(src, diagram, panel.decl.id, handle);
}

test('journey: dragging a task writes its score', () => {
  const { layout } = render(SRC);
  const handles = panelHandles(layout.panels[0]);
  assert.deepEqual(
    handles.map((h) => h.part),
    ['t1', 't2', 't3', 'size'],
  );
  const t2 = handles.find((h) => h.part === 't2')!;
  assert.equal(t2.axis, 'y');
  // the face of a higher score sits higher
  assert.ok(handles[0].y < t2.y);
  // a one-axis offset keeps its distance in x; up is negative
  const step = t2.y - handles[0].y;
  assert.match(dragPart(SRC, 't2', -step / 2, 0), /Go upstairs: 4 by Me, Cat/);
  assert.match(dragPart(SRC, 't2', step * 10, 0), /Go upstairs: 1 by Me, Cat/);
  assert.match(dragPart(SRC, 't2', -step * 10, 0), /Go upstairs: 5 by Me, Cat/);
  const back = dragPart(SRC, 't2', step / 2, 0);
  assert.doesNotMatch(back, /layout/);
});

test('journey: the size handle stays in layout and grows the panel', () => {
  const out = dragPart(SRC, 'size', 80, 40);
  assert.match(out, /day size by 80 40/);
  const a = render(SRC).layout.panels[0];
  const b = render(out).layout.panels[0];
  assert.ok(b.box.w > a.box.w && b.box.h > a.box.h);
});

test('journey: text lists sections and tasks with their scores', () => {
  const j = data(SRC);
  assert.deepEqual(journeyKind.text!(j, { ascii: false }), [
    'Go to work',
    '  Make tea     ●●●●● 5  Me',
    '  Go upstairs  ●●●○○ 3  Me, Cat',
    'Go home',
    '  Sit down     ●●●●○ 4',
  ]);
  const ascii = journeyKind.text!(j, { ascii: true });
  assert.equal(ascii[1], '  Make tea     ##### 5  Me');
  assert.ok(ascii.every((l) => /^[\x20-\x7e]*$/.test(l)));
});

test('journey: repeated adds pick fresh names', () => {
  const once = editPart(SRC, 'day', { op: 'add' }).source;
  const twice = editPart(once, 'day', { op: 'add' }).source;
  assert.match(twice, /--- New section 2 ---\n {4}New task 2: 3\n/);
  const t = editPart(once, 'day', { op: 'add', id: 's3' }).source;
  assert.match(t, /New task: 3\n {4}New task 2: 3\n/);
});

test('journey: move actions stop at the ends', () => {
  const parts = journeyEditing.parts!(data(SRC));
  const acts = (id: string) => parts.find((p) => p.id === id)!.actions;
  assert.deepEqual(acts('s1'), ['down', 'remove', 'add']);
  assert.deepEqual(acts('s2'), ['up', 'remove', 'add']);
  assert.deepEqual(acts('t1'), ['up', 'down', 'remove']);
  assert.deepEqual(acts('t3'), ['up', 'remove']);
});

test('journey: legend swatches match the actor dots', () => {
  const { svg } = render(SRC);
  const dot = svg.match(/<circle[^>]*fill="([^"]+)"><title>Cat<\/title>/)![1];
  assert.match(svg, new RegExp(`<rect[^>]*fill="${dot}"/><text[^>]*>Cat</text>`));
});
