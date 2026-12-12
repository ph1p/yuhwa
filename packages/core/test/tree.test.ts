import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, parse, render, renderText, setPartTone, writePanelDrag } from '../src/index.ts';
import { use } from '../src/core/plugin.ts';
import { treeEditing, tree, orgchartKind } from '../src/plugins/tree.ts';
import { initials } from '../src/plugins/tree/parse.ts';
import { geometry } from '../src/plugins/tree/render.ts';
import { getTheme } from '../src/core/theme.ts';
import { approxMeasure } from '../src/core/measure.ts';

use(tree);

const data = (src: string) => parse(src).panels[0].data as any;
const warnings = (src: string) => parse(src).diagnostics.map((d) => d.message);
const ctxOf = (offsets = {}) =>
  ({ theme: getTheme('paper'), measure: approxMeasure, fs: 14, props: {}, offsets }) as any;
// the body after the panel's prop lines
const bodyOf = (src: string) => {
  const lines = src.split('\n');
  return lines.slice(parse(src).panels[0].bodyAt ?? 1, -2);
};
const quiet = () => {};

const SRC = `orgchart eng "Engineering" {
  Ada Lovelace [sub: CEO]
    Grace Hopper [sub: CTO, blue]
      Linus [sub: Platform lead]
        Ken
        Dennis
      Margaret [sub: Apollo lead]
    Alan [sub: Assistant, aside]
    Barbara [sub: CFO]
}
`;

test('orgchart: reads people, reports, roles, colors and flags', () => {
  const org = data(SRC);
  assert.deepEqual(
    org.all.map((p: any) => [p.id, p.depth, p.sub ?? null]),
    [
      ['ada-lovelace', 0, 'CEO'],
      ['grace-hopper', 1, 'CTO'],
      ['linus', 2, 'Platform lead'],
      ['ken', 3, null],
      ['dennis', 3, null],
      ['margaret', 2, 'Apollo lead'],
      ['alan', 1, 'Assistant'],
      ['barbara', 1, 'CFO'],
    ],
  );
  assert.equal(org.roots.length, 1);
  assert.equal(org.roots[0].children.length, 3);
  assert.equal(org.all[1].tone, 'blue');
  assert.equal(org.all[6].aside, true);
  assert.equal(org.wrap, 4);
  assert.equal(org.direction, 'down');
  assert.equal(org.avatars, true);
  assert.deepEqual(warnings(SRC), []);
});

test('orgchart: bullets, quoted names, dashed cards and a forest', () => {
  const org = data(`orgchart o {
  avatars: hide
  wrap: 2
  direction: right
  - "Open sub [TBD]" [dashed, sub: "Head of Sales, EMEA"]
    - Sam
  Board
}
`);
  assert.equal(org.roots.length, 2);
  assert.equal(org.all[0].name, 'Open sub [TBD]');
  assert.equal(org.all[0].sub, 'Head of Sales, EMEA');
  assert.equal(org.all[0].dashed, true);
  assert.equal(org.all[1].depth, 1);
  assert.equal(org.avatars, false);
  assert.equal(org.wrap, 2);
  assert.equal(org.direction, 'right');
});

test('orgchart: warns on inconsistent indentation and odd props', () => {
  const w = warnings(`orgchart o {
  wrap: zero
  Boss [aside]
      Deep
    Middle
  Other [mood: happy]
    Helper [aside]
      Sub
}
`);
  assert.ok(w.some((m) => m.includes('"Boss" is an aside without a parent')));
  assert.ok(w.some((m) => m.includes('"Middle" is indented inconsistently')));
  assert.ok(w.some((m) => m.includes('unknown prop "mood"')));
  assert.ok(w.some((m) => m.includes('the aside "Helper" has children')));
  assert.ok(w.some((m) => m.includes('wrap takes a whole number')));
  // an inconsistent line still reports to the closest manager above it
  const org = data('orgchart o {\n  A\n      B\n    C\n}\n');
  assert.deepEqual(
    org.roots[0].children.map((p: any) => p.name),
    ['B', 'C'],
  );
});

test('orgchart: initials', () => {
  assert.equal(initials('Ada Lovelace'), 'AL');
  assert.equal(initials('Grace Brewster Murray Hopper'), 'GH');
  assert.equal(initials('linus'), 'L');
  assert.equal(initials('**Ken**'), 'K');
});

test('orgchart: asides sit beside the stem, between the manager and its reports', () => {
  const org = orgchartKind.parse(bodyOf(SRC), {}, quiet);
  const g = geometry(org, ctxOf());
  const card = (id: string) => g.cards.get(org.all.find((p) => p.id === id)!)!;
  const ada = card('ada-lovelace');
  const alan = card('alan');
  const grace = card('grace-hopper');
  assert.ok(alan.u > ada.u, 'right of the stem');
  assert.ok(alan.v > ada.v && alan.v < grace.v, 'between the levels');
  assert.equal(card('barbara').v, grace.v);
});

test('orgchart: leaf reports past wrap stack in a column', () => {
  const src = (wrap: number) => bodyOf(`orgchart o {\n  wrap: ${wrap}\n  Boss\n    A\n    B\n    C\n    D\n    E\n}\n`);
  const props = (wrap: number) => ({ wrap: String(wrap) });
  const wide = orgchartKind.parse(src(5), props(5), quiet);
  const tall = orgchartKind.parse(src(4), props(4), quiet);
  const gw = geometry(wide, ctxOf());
  const gt = geometry(tall, ctxOf());
  const vs = (org: any, g: any) => new Set(org.all.slice(1).map((p: any) => g.cards.get(p).v));
  const us = (org: any, g: any) => new Set(org.all.slice(1).map((p: any) => g.cards.get(p).u));
  assert.equal(vs(wide, gw).size, 1, 'side by side');
  assert.equal(vs(tall, gt).size, 5, 'stacked');
  assert.equal(us(tall, gt).size, 1);
  assert.ok(gt.w < gw.w);
  assert.ok(gt.h > gw.h);
  // a report with reports of its own keeps the row
  const mixed = orgchartKind.parse(['Boss', '  A', '    A1', '  B', '  C', '  D', '  E'], { wrap: '2' }, quiet);
  const gm = geometry(mixed, ctxOf());
  assert.equal(gm.groups[0].stack.length, 0);
});

test('orgchart: direction right lays the levels out left to right', () => {
  const org = orgchartKind.parse(bodyOf(SRC), { direction: 'right' }, quiet);
  const g = geometry(org, ctxOf());
  const down = geometry(orgchartKind.parse(bodyOf(SRC), {}, quiet), ctxOf());
  assert.equal(g.bu, down.bv);
  assert.equal(g.bv, down.bu);
  assert.ok(g.w > g.h);
  const svg = render(SRC.replace('"Engineering" {', '"Engineering" {\n  direction: right')).svg;
  assert.ok(svg.includes('data-part="ken"'));
});

test('orgchart: size spreads the cards apart', () => {
  const org = orgchartKind.parse(bodyOf(SRC), {}, quiet);
  const a = geometry(org, ctxOf());
  const b = geometry(org, ctxOf({ size: { x: 100, y: 60 } }));
  assert.ok(Math.abs(b.w - a.w - 100) < 1);
  assert.ok(Math.abs(b.h - a.h - 60) < 1);
  assert.equal(b.cw, a.cw);
  const h = treeEditing.handles!(org, { x: 0, y: 0, w: a.w, h: a.h }, ctxOf()).at(-1)!;
  assert.equal(h.part, 'size');
  assert.equal(h.editPosition, undefined);
});

test('orgchart: renders end to end', () => {
  const r = render(SRC);
  assert.equal(r.diagnostics.filter((x) => x.severity === 'error').length, 0);
  for (const s of ['Engineering', 'Ada Lovelace', 'Platform lead', '>AL<', 'data-part="alan"']) {
    assert.ok(r.svg.includes(s), s);
  }
  const plain = render('orgchart o {\n  avatars: hide\n  A [dashed]\n    B\n}\n').svg;
  assert.ok(!plain.includes('<circle'));
  assert.ok(plain.includes('stroke-dasharray="5 3"'));
  const text = orgchartKind.text!(data(SRC), { ascii: true });
  assert.equal(text[0], 'Ada Lovelace (CEO)');
  assert.ok(text.includes('|   |-- Linus (Platform lead)'));
});

test('orgchart: parts and editPart', () => {
  const body = bodyOf(SRC);
  const org = orgchartKind.parse(body, {}, quiet);
  const parts = treeEditing.parts!(org);
  assert.equal(parts.length, 8);
  assert.deepEqual(parts[1].values, { text: 'Grace Hopper', sub: 'CTO', aside: '', dashed: '' });
  const edit = (e: any) => treeEditing.editPart!(body, e, org);

  let r = edit({ op: 'set', id: 'linus', key: 'sub', value: 'Kernel, lead' })!;
  assert.equal(r.body[2], '      Linus [sub: "Kernel, lead"]');
  r = edit({ op: 'set', id: 'ken', key: 'text', value: 'Ken Thompson' })!;
  assert.equal(r.body[3], '        Ken Thompson');
  assert.equal(r.id, 'ken-thompson');
  r = edit({ op: 'set', id: 'ken', key: 'color', value: 'teal' })!;
  assert.equal(r.body[3], '        Ken [teal]');
  r = edit({ op: 'set', id: 'barbara', key: 'dashed', value: 'true' })!;
  assert.equal(r.body[7], '    Barbara [sub: CFO, dashed]');
  r = edit({ op: 'set', id: 'grace-hopper', key: 'color', value: null })!;
  assert.equal(r.body[1], '    Grace Hopper [sub: CTO]');
  // refused: an empty name and a flag value here; an unknown key and a line break in core
  assert.equal(edit({ op: 'set', id: 'ken', key: 'text', value: '' }), null);
  assert.equal(edit({ op: 'set', id: 'ken', key: 'dashed', value: 'yes' }), null);
  assert.equal(editPart(SRC, 'eng', { op: 'set', id: 'ken', key: 'mood', value: 'x' }).source, SRC);
  assert.equal(editPart(SRC, 'eng', { op: 'set', id: 'ken', key: 'sub', value: 'a\nb' }).source, SRC);
  // a name with brackets is quoted so it reads back
  r = edit({ op: 'set', id: 'ken', key: 'text', value: 'Ken [ops]' })!;
  assert.equal(r.body[3], '        "Ken [ops]"');

  // moves carry the whole subtree
  r = edit({ op: 'down', id: 'linus' })!;
  assert.deepEqual(r.body.slice(2, 6), [
    '      Margaret [sub: Apollo lead]',
    '      Linus [sub: Platform lead]',
    '        Ken',
    '        Dennis',
  ]);
  assert.equal(r.id, 'linus');
  assert.equal(edit({ op: 'up', id: 'ada-lovelace' }), null);
  r = edit({ op: 'remove', id: 'grace-hopper' })!;
  assert.deepEqual(r.body, [body[0], body[6], body[7]]);
  r = edit({ op: 'add', id: 'margaret' })!;
  assert.equal(r.body[6], '        New item');
  assert.equal(orgchartKind.parse(r.body, {}, quiet).all.find((p) => p.id === r.id)!.depth, 3);
  r = edit({ op: 'add', id: 'linus' })!;
  assert.equal(r.body[5], '        New item');
  r = edit({ op: 'add' })!;
  assert.equal(r.body.at(-1), '  New item');
  assert.equal(orgchartKind.parse(r.body, {}, quiet).roots.length, 2);
  // a second new person gets a fresh name
  const more = orgchartKind.parse(r.body, {}, quiet);
  r = treeEditing.editPart!(r.body, { op: 'add', id: 'ada-lovelace' }, more)!;
  assert.ok(r.body.includes('    New item 2'));
  // first and last offer no move past the end
  const acts = (id: string) => parts.find((p) => p.id === id)!.actions;
  assert.deepEqual(acts('ada-lovelace'), ['remove', 'add']);
  assert.deepEqual(acts('grace-hopper'), ['down', 'remove', 'add']);
  assert.deepEqual(acts('barbara'), ['up', 'remove', 'add']);
});

test('orgchart: a new report keeps tab indentation', () => {
  const body = ['Ada', '\tGrace'];
  const org = orgchartKind.parse(body, {}, quiet);
  const r = treeEditing.editPart!(body, { op: 'add', id: 'grace' }, org)!;
  assert.equal(r.body[2], '\t\tNew item');
});

/** the handle of person `id`, and the offset that drops it on the centre of `on` (or a point) */
function dropOf(src: string, id: string) {
  const body = bodyOf(src);
  const org = orgchartKind.parse(body, parse(src).panels[0].props ?? {}, quiet);
  const g = geometry(org, ctxOf());
  const box = { x: 0, y: 0, w: g.w, h: g.h };
  const h = treeEditing.handles!(org, box, ctxOf()).find((x) => x.part === id)!;
  const centre = (pid: string) => {
    const c = g.cards.get(org.all.find((p) => p.id === pid)!)!;
    return org.direction === 'right' ? { x: c.v, y: c.u } : { x: c.u, y: c.v };
  };
  const onto = (pid: string) => {
    const t = centre(pid);
    return h.editPosition!(body, { x: t.x - h.x, y: t.y - h.y });
  };
  return { body, g, h, centre, onto };
}

test("orgchart: dropping a card on another makes it that person's report", () => {
  const d = dropOf(SRC, 'linus');
  assert.ok(d.h.title?.includes('Linus'));
  // Linus and his reports move under Barbara, re-indented one level in from her
  assert.deepEqual(d.onto('barbara'), [
    '  Ada Lovelace [sub: CEO]',
    '    Grace Hopper [sub: CTO, blue]',
    '      Margaret [sub: Apollo lead]',
    '    Alan [sub: Assistant, aside]',
    '    Barbara [sub: CFO]',
    '      Linus [sub: Platform lead]',
    '        Ken',
    '        Dennis',
  ]);
  // up a level: Ken under Ada, after her last report
  assert.deepEqual(dropOf(SRC, 'ken').onto('ada-lovelace')!.slice(3), [
    '        Dennis',
    '      Margaret [sub: Apollo lead]',
    '    Alan [sub: Assistant, aside]',
    '    Barbara [sub: CFO]',
    '    Ken',
  ]);
  // no move: onto itself, onto anyone under it, into empty space, or back into its own place
  const body = bodyOf(SRC);
  assert.deepEqual(dropOf(SRC, 'grace-hopper').onto('grace-hopper'), body);
  const self = dropOf(SRC, 'barbara');
  assert.deepEqual(self.h.editPosition!(self.body, { x: self.g.bu * 0.6, y: 0 }), body);
  assert.deepEqual(dropOf(SRC, 'grace-hopper').onto('ken'), body);
  const far = dropOf(SRC, 'ken');
  assert.deepEqual(far.h.editPosition!(far.body, { x: 0, y: 2000 }), body);
  // a person the body no longer has is refused
  assert.equal(far.h.editPosition!(['  Someone else'], { x: 0, y: 2000 }), null);
  // the drop is written into the source and the layout entry goes
  const src = 'orgchart o {\n  A\n    B\n  C\n}\n';
  const c = dropOf(src, 'c');
  const b = c.centre('b');
  const moved = src + `layout {\n  o c by ${b.x - c.h.x} ${b.y - c.h.y}\n}\n`;
  assert.equal(writePanelDrag(moved, parse(moved), 'o', c.h), 'orgchart o {\n  A\n    B\n      C\n}\n');
  // a drop that changes nothing leaves the body and takes the layout entry away
  const nowhere = src + `layout {\n  o c by 0 2000\n}\n`;
  assert.equal(writePanelDrag(nowhere, parse(nowhere), 'o', c.h), src);
});

test('orgchart: an aside dropped on a sibling aside takes its place', () => {
  const src = 'orgchart o {\n  Boss\n    A1 [aside]\n    R\n    A2 [aside]\n    A3 [aside]\n  Other\n}\n';
  // down the list: A1 goes after A2
  assert.deepEqual(dropOf(src, 'a1').onto('a2'), [
    '  Boss',
    '    R',
    '    A2 [aside]',
    '    A1 [aside]',
    '    A3 [aside]',
    '  Other',
  ]);
  // up the list: A3 goes before A1
  assert.deepEqual(dropOf(src, 'a3').onto('a1'), [
    '  Boss',
    '    A3 [aside]',
    '    A1 [aside]',
    '    R',
    '    A2 [aside]',
    '  Other',
  ]);
  // onto any other card it becomes that person's aside, keeping [aside]
  assert.deepEqual(dropOf(src, 'a2').onto('other'), [
    '  Boss',
    '    A1 [aside]',
    '    R',
    '    A3 [aside]',
    '  Other',
    '    A2 [aside]',
  ]);
  // a regular report dropped on an aside still becomes its report
  assert.deepEqual(dropOf(src, 'r').onto('a1'), [
    '  Boss',
    '    A1 [aside]',
    '      R',
    '    A2 [aside]',
    '    A3 [aside]',
    '  Other',
  ]);
});

test('orgchart: a card being dragged previews where it lands', () => {
  const src = 'orgchart o {\n  Boss\n    A\n    B\n  Other\n}\n';
  const svgWith = (layout: string) => render(src + `layout {\n${layout}\n}\n`).svg;
  const d = dropOf(src, 'a');
  const other = d.centre('other');
  // onto a card: the target is ringed, the card dimmed and a ghost drawn
  const onto = svgWith(`  o a by ${other.x - d.h.x} ${other.y - d.h.y}`);
  assert.match(onto, /data-preview="drop"/);
  assert.match(onto, /data-part="a" opacity="0.45"/);
  assert.equal((onto.match(/stroke-dasharray="6 4"/g) ?? []).length, 0);
  // beside a sibling: a bar marks the slot
  const past = d.centre('b').x + d.g.bu * 0.8;
  const slot = svgWith(`  o a by ${past - d.h.x} 0`);
  assert.match(slot, /data-preview="drop"[^]*stroke-linecap="round"/);
  // an aside onto a sibling aside: a dashed ring on the place it takes
  const pair = 'orgchart o {\n  Boss\n    X [aside]\n    Y [aside]\n}\n';
  const p = dropOf(pair, 'x');
  const y = p.centre('y');
  const swap = render(pair + `layout {\n  o x by ${y.x - p.h.x} ${y.y - p.h.y}\n}\n`).svg;
  assert.match(swap, /data-preview="drop"[^]*stroke-dasharray="6 4"/);
  // a drop that changes nothing draws no preview, so a stale offset shows nothing
  for (const layout of ['  o a by 0 2000', '  o a by 3 0']) {
    const svg = svgWith(layout);
    assert.doesNotMatch(svg, /data-preview/);
    assert.doesNotMatch(svg, /opacity="0.45"/);
  }
  // the measured size ignores the drag
  assert.equal(
    svgWith(`  o a by ${other.x - d.h.x} ${other.y - d.h.y}`).match(/viewBox="[^"]*"/)![0],
    render(src).svg.match(/viewBox="[^"]*"/)![0],
  );
});

test('orgchart: dropping a card between its siblings reorders them', () => {
  const src = 'orgchart o {\n  Boss\n    A\n      A1\n    B\n    C\n}\n';
  const d = dropOf(src, 'c');
  const a = d.centre('a');
  const b = d.centre('b');
  // C dropped left of A, in A's row: first, before A and its report
  const left = d.h.editPosition!(d.body, { x: a.x - (b.x - a.x) * 0.6 - d.h.x, y: 0 });
  assert.deepEqual(left, ['  Boss', '    C', '    A', '      A1', '    B']);
  // A dropped between B and C carries A1 along
  const da = dropOf(src, 'a');
  const mid = (da.centre('b').x + da.centre('c').x) / 2;
  assert.deepEqual(da.h.editPosition!(da.body, { x: mid - da.h.x, y: 0 }), [
    '  Boss',
    '    B',
    '    A',
    '      A1',
    '    C',
  ]);
  // a stacked column reorders down
  const tall = 'orgchart o {\n  wrap: 2\n  Boss\n    A\n    B\n    C\n}\n';
  const s = dropOf(tall, 'a');
  const below = s.centre('c').y + s.g.bv * 0.6;
  assert.deepEqual(s.h.editPosition!(s.body, { x: 0, y: below - s.h.y }), ['  Boss', '    B', '    C', '    A']);
  // left to right: siblings run down
  const right = 'orgchart o {\n  direction: right\n  Boss\n    A\n    B\n}\n';
  const r = dropOf(right, 'b');
  assert.deepEqual(r.h.editPosition!(r.body, { x: 0, y: r.centre('a').y - r.g.bu * 0.6 - r.h.y }), [
    '  Boss',
    '    B',
    '    A',
  ]);
});

test('orgchart: recolors people through setPartTone', () => {
  const src = 'orgchart o {\n  Ada [sub: CEO]\n    Grace [red]\n}\n';
  assert.equal(setPartTone(src, 'o', 'ada', 'amber'), src.replace('[sub: CEO]', '[sub: CEO, amber]'));
  assert.equal(setPartTone(src, 'o', 'grace', null), src.replace(' [red]', ''));
});

test('tree: the same panel as orgchart, with avatars hidden by default', () => {
  const body = '  Animals\n    Mammals [sub: warm-blooded]\n    Birds\n';
  assert.equal(data(`tree t "Zoo" {\n${body}}\n`).avatars, false);
  assert.equal(data(`orgchart t "Zoo" {\n${body}}\n`).avatars, true);
  assert.equal(data(`tree t "Zoo" {\n  avatars: show\n${body}}\n`).avatars, true);
  assert.equal(data(`tree t "Zoo" {\n${body}}\n`).all[1].sub, 'warm-blooded');
});

test('tree: warnings name the panel, and the 1.x words are unknown props', () => {
  const w = warnings('tree t "Zoo" {\n  Animals\n    Dog [role: pet, assistant]\n}\n');
  assert.ok(w.some((m) => m.startsWith('tree: unknown prop "role"')));
  assert.ok(w.some((m) => m.startsWith('tree: unknown prop "assistant"')));
  assert.ok(!warnings('tree t "Zoo" {\n  Animals\n    Dog [sub: pet]\n    Cat [aside]\n}\n').length);
});

test('tree: text form is an indented tree, asides and vacancies marked', () => {
  const src = `orgchart eng "Eng" {
  Ada [sub: CEO]
    Grace [sub: CTO]
    Alan [aside]
    Open role [dashed]
}`;
  assert.deepEqual(renderText(src).text.trimEnd().split('\n'), [
    'Eng',
    'Ada (CEO)',
    '├── Grace (CTO)',
    '├── Alan [aside]',
    '└── Open role [open]',
  ]);
  assert.match(renderText(src, { ascii: true }).text, /^[\x20-\x7e\n]*$/);
});
