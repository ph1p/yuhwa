import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, render, renderText, setPartTone } from '../src/index.ts';
import { fromMermaid } from '../src/convert/mermaid.ts';
import { editPart } from '../src/core/edit.ts';
import { use } from '../src/core/plugin.ts';
import { vennEditing, venn } from '../src/plugins/venn.ts';
import { panelHandles } from '../src/core/edit/editing.ts';

use(venn);

const SRC = `venn skills "Data science" {
  Maths: Statistics
  Code [purple]: Hacking
  Domain: Expertise
  Maths, Code: Machine learning
  Code, Domain: Danger zone
  Maths, Domain: Research
  Maths, Code, Domain [amber]: **Data science**
}
`;

const data = (src: string) => parse(src).panels[0].data as any;
const errors = (src: string) => render(src).diagnostics.filter((x) => x.severity === 'error');

test('venn: sets in order of mention, regions by their sets', () => {
  const d = parse(SRC);
  assert.deepEqual(d.diagnostics, []);
  const v = d.panels[0].data as any;
  assert.deepEqual(
    v.sets.map((s: any) => [s.name, s.id, s.tone]),
    [
      ['Maths', 'maths', undefined],
      ['Code', 'code', 'purple'],
      ['Domain', 'domain', undefined],
    ],
  );
  assert.deepEqual(
    v.regions.map((g: any) => [g.sets, g.texts]),
    [
      [[0], ['Statistics']],
      [[1], ['Hacking']],
      [[2], ['Expertise']],
      [[0, 1], ['Machine learning']],
      [[1, 2], ['Danger zone']],
      [[0, 2], ['Research']],
      [[0, 1, 2], ['**Data science**']],
    ],
  );
  assert.equal(v.regions[6].tone, 'amber');
});

test('venn: repeated lines add text, order of names does not matter', () => {
  const v = data('venn v {\n  A: one\n  A: two\n  B, A: both\n  A, B: also\n  "x & y" [size: 3]\n}\n');
  assert.deepEqual(v.regions[0].texts, ['one', 'two']);
  assert.deepEqual(v.regions[1].sets, [0, 1]);
  assert.deepEqual(v.regions[1].texts, ['both', 'also']);
  assert.equal(v.sets[2].name, 'x & y');
  assert.equal(v.sets[2].size, 3);
});

test('venn: more than four sets, unknown props and bad lines warn', () => {
  const d = parse('venn v {\n  A\n  B\n  C\n  D\n  E: five\n  A [shiny]: x\n  : nothing\n}\n');
  const msgs = d.diagnostics.map((x) => x.message);
  assert.ok(msgs.some((m) => /at most 4 sets/.test(m)));
  assert.ok(msgs.some((m) => /unknown prop "shiny"/.test(m)));
  assert.ok(msgs.some((m) => /cannot read|missing/.test(m)));
  assert.equal((d.panels[0].data as any).sets.length, 4);
});

test('venn: a line skipped for too many sets adds none of its new sets', () => {
  const d = parse('venn v {\n  A\n  B\n  C\n  D, E: x\n}\n');
  assert.ok(d.diagnostics.some((x) => /at most 4 sets/.test(x.message)));
  const v = d.panels[0].data as any;
  assert.deepEqual(
    v.sets.map((s: any) => s.name),
    ['A', 'B', 'C'],
  );
  assert.equal(v.regions.length, 3);
});

test('venn: one to four sets render as circles or ellipses', () => {
  const cases: [string, RegExp][] = [
    ['venn v {\n  A: only\n}\n', /<circle/],
    ['venn v {\n  A: a\n  B: b\n  A, B: ab\n}\n', /<circle/],
    [SRC, /<circle/],
    ['venn v {\n  A: a\n  B: b\n  C: c\n  D: d\n  A, B, C, D: all\n}\n', /<ellipse[^>]*rotate/],
  ];
  for (const [src, shape] of cases) {
    const r = render(src);
    assert.deepEqual(errors(src), []);
    assert.match(r.svg, shape);
    assert.doesNotMatch(r.svg, /NaN|undefined/);
  }
  const r = render(SRC);
  assert.match(r.svg, />Machine learning</);
  assert.match(r.svg, /<tspan[^>]*font-weight="750"[^>]*>Data science</);
});

test('venn: a colored overlap is clipped by its sets', () => {
  const r = render(SRC);
  assert.equal((r.svg.match(/<clipPath id="[^"]*-venn-[^"]*"/g) ?? []).length, 2);
  assert.match(r.svg, /clip-path="url\(#[^)]*-venn-[^)]*\)"/);
});

test('venn: sizes set radii and overlap', () => {
  const r = (src: string) =>
    [...render(src).svg.matchAll(/<circle cx="([\d.-]+)" cy="[\d.-]+" r="([\d.-]+)" fill="#/g)].map((m) => [
      +m[1],
      +m[2],
    ]);
  const [a, b] = r('venn v {\n  A [size: 100]\n  B [size: 25]\n}\n');
  assert.ok(Math.abs(a[1] / b[1] - 2) < 0.01, 'radius goes with the square root of the size');
  const near = r('venn v {\n  A [size: 100]\n  B [size: 100]\n  A, B [size: 80]\n}\n');
  const far = r('venn v {\n  A [size: 100]\n  B [size: 100]\n  A, B [size: 10]\n}\n');
  const apart = r('venn v {\n  A [size: 100]\n  B [size: 100]\n  A, B [size: 0]\n}\n');
  const gap = (c: number[][]) => c[1][0] - c[0][0];
  assert.ok(gap(near) < gap(far));
  assert.ok(gap(apart) > near[0][1] + near[1][1]);
});

test('venn: opacity option and an empty panel', () => {
  assert.match(render('venn v {\n  opacity: 0.5\n  A\n}\n').svg, /fill-opacity="0.5"/);
  const r = render('venn v "Empty" {\n}\n');
  assert.deepEqual(r.diagnostics, []);
});

test('venn: parts and restyle', () => {
  const parts = vennEditing.parts!(data(SRC));
  assert.deepEqual(
    parts.map((p) => [p.id, p.kind]),
    [
      ['maths', 'set'],
      ['code', 'set'],
      ['domain', 'set'],
      ['maths+code', 'overlap'],
      ['code+domain', 'overlap'],
      ['maths+domain', 'overlap'],
      ['maths+code+domain', 'overlap'],
    ],
  );
  let out = setPartTone(SRC, 'skills', 'maths', 'red');
  assert.match(out, /\n {2}Maths \[red\]: Statistics\n/);
  out = setPartTone(out, 'skills', 'code', null);
  assert.match(out, /\n {2}Code: Hacking\n/);
  out = setPartTone(out, 'skills', 'code+domain', 'teal');
  assert.match(out, /\n {2}Code, Domain \[teal\]: Danger zone\n/);
  // a set named only in overlaps gets a line of its own
  const only = 'venn v {\n  A, B: ab\n}\n';
  assert.match(setPartTone(only, 'v', 'b', 'green'), /\n {2}B \[green\]\n\}/);
});

test('venn: the size handle grows the panel', () => {
  const a = render(SRC);
  const b = render(SRC + 'layout {\n  skills size by 60 60\n}\n');
  assert.ok(b.layout.panels[0].box.w > a.layout.panels[0].box.w);
  assert.ok(panelHandles(a.layout.panels[0]).some((h) => h.part === 'size'));
});

test('venn: Mermaid conversion round trip', () => {
  const m = `venn-beta
  title "Team overlap"
  set A["Frontend"]:10
    text r["React"]
  set B["Backend"]:8
  set C
  union A,B["APIs"]:3
    text g["GraphQL"]
  style A fill:#3b82f6
  style A,B fill:amber, fill-opacity:0.4
`;
  const r = fromMermaid(m);
  assert.deepEqual(r.warnings, []);
  assert.equal(
    r.source,
    `venn team-overlap "Team overlap" {
  opacity: 0.4

  Frontend [#3b82f6, size: 10]
  Frontend: React
  Backend [size: 8]
  C
  Frontend, Backend [amber, size: 3]: APIs
  Frontend, Backend: GraphQL
}
`,
  );
  assert.deepEqual(render(r.source).diagnostics, []);
});

test('venn: Mermaid styles yuhwa lacks warn', () => {
  const r = fromMermaid(
    'venn-beta\n  set A\n  text x["loose"]\n  style A color:#fff, stroke:#000\n  style A,Z fill:red\n',
  );
  const msgs = r.warnings.map((w) => w.message);
  assert.ok(msgs.some((m) => /"color" is not supported/.test(m)));
  assert.ok(msgs.some((m) => /"stroke" is not supported/.test(m)));
  assert.ok(msgs.some((m) => /no matching union/.test(m)));
  assert.deepEqual(render(r.source).diagnostics, []);
});

test('venn: Mermaid set names with quotes and backslashes are escaped', () => {
  const r = fromMermaid('venn-beta\n  set A[Say "hi": a\\b]\n  set B\n  union A,B["both"]\n');
  assert.match(r.source, /^ {2}"Say \\"hi\\": a\\\\b", B: both$/m);
  const v = parse(r.source).panels[0].data as any;
  assert.deepEqual(
    v.sets.map((s: any) => s.name),
    ['Say "hi": a\\b', 'B'],
  );
  assert.deepEqual(render(r.source).diagnostics, []);
});

test('venn: a set name with quotes reads back after an edit writes it', () => {
  const src = 'venn v {\n  "say \\"hi\\"", "a & b": both\n}\n';
  const v = data(src);
  assert.deepEqual(
    v.sets.map((s: any) => s.name),
    ['say "hi"', 'a & b'],
  );
  const out = setPartTone(src, 'v', v.sets[0].id, 'red');
  assert.ok(out.includes('"say \\"hi\\"" [red]'), out);
  const back = parse(out);
  assert.deepEqual(back.diagnostics, []);
  const w = back.panels[0].data as any;
  assert.deepEqual(
    w.sets.map((s: any) => [s.name, s.tone]),
    [
      ['say "hi"', 'red'],
      ['a & b', undefined],
    ],
  );
});

const ed = (edit: Parameters<typeof editPart>[2], src = SRC, id = 'skills') => editPart(src, id, edit);
const set = (id: string, key: string, value: string | null, src = SRC) => ed({ op: 'set', id, key, value }, src).source;

test('venn: parts carry text, items and size', () => {
  const parts = vennEditing.parts!(data(SRC.replace('Maths: Statistics', 'Maths [size: 2]: Statistics')));
  assert.deepEqual(parts[0].fields, { text: 'text', items: 'text', size: 'number' });
  assert.deepEqual(parts[0].values, { text: 'Maths', items: 'Statistics', size: '2' });
  assert.deepEqual(parts[3].values, { items: 'Machine learning' });
  assert.ok(parts.every((p) => p.actions?.includes('remove')));
  assert.equal(vennEditing.adds, 'set');
});

test('venn: renaming a set follows it into every overlap', () => {
  const r = ed({ op: 'set', id: 'code', key: 'text', value: 'Hacking skills' });
  assert.match(r.source, /\n {2}Hacking skills \[purple\]: Hacking\n/);
  assert.match(r.source, /\n {2}Maths, Hacking skills: Machine learning\n/);
  assert.match(r.source, /\n {2}Maths, Hacking skills, Domain \[amber\]:/);
  assert.equal(r.id, 'hacking-skills');
  assert.deepEqual(parse(r.source).diagnostics, []);
  assert.equal(set('code', 'text', 'Maths'), SRC, 'a taken name is refused');
  const q = set('code', 'text', 'a, b');
  assert.match(q, /Maths, "a, b": Machine learning/);
  assert.deepEqual(
    data(q).sets.map((x: any) => x.name),
    ['Maths', 'a, b', 'Domain'],
  );
});

test('venn: items set, add and drop text lines', () => {
  const more = set('maths', 'items', 'Statistics; Algebra');
  assert.match(more, /\n {2}Maths: Statistics\n {2}Maths: Algebra\n {2}Code/);
  assert.deepEqual(data(more).regions[0].texts, ['Statistics', 'Algebra']);
  assert.equal(set('maths', 'items', 'Statistics', more), SRC);
  assert.match(set('maths', 'items', ''), /\n {2}Maths\n {2}Code/);
  assert.match(set('maths+code', 'items', 'ML'), /\n {2}Maths, Code: ML\n/);
  // a set seen only in overlaps gets its text line
  assert.match(
    ed({ op: 'set', id: 'b', key: 'items', value: 'bee' }, 'venn v {\n  A, B: ab\n}\n', 'v').source,
    /\n {2}B: bee\n\}/,
  );
});

test('venn: size goes on the first line and comes off', () => {
  const big = set('maths', 'size', '2');
  assert.match(big, /\n {2}Maths \[size: 2\]: Statistics\n/);
  assert.equal(data(big).sets[0].size, 2);
  assert.equal(set('maths', 'size', null, big), SRC);
  assert.equal(set('maths', 'size', 'big'), SRC);
  assert.match(set('code+domain', 'size', '0.5'), /Code, Domain \[size: 0\.5\]: Danger zone/);
});

test('venn: remove a set with its overlaps, or one overlap', () => {
  const gone = ed({ op: 'remove', id: 'code' }).source;
  assert.equal(
    gone,
    'venn skills "Data science" {\n  Maths: Statistics\n  Domain: Expertise\n  Maths, Domain: Research\n}\n',
  );
  const one = ed({ op: 'remove', id: 'maths+domain' }).source;
  assert.doesNotMatch(one, /Research/);
  assert.equal(data(one).sets.length, 3);
});

test('venn: add puts a new set after the set lines, up to four', () => {
  const r = ed({ op: 'add' });
  assert.match(r.source, /\n {2}Domain: Expertise\n {2}New set\n {2}Maths, Code/);
  assert.equal(r.id, 'new-set');
  const four = r.source;
  assert.equal(ed({ op: 'add' }, four).source, four);
  assert.match(ed({ op: 'add' }, 'venn v {\n}\n', 'v').source, /\n {2}New set\n\}/);
});

test('venn: a set renamed to "#…" is quoted, so it does not read as a comment', () => {
  const src = 'venn p {\n  A\n  B\n  A, B: x\n}\n';
  const out = editPart(src, 'p', { op: 'set', id: 'a', key: 'text', value: '#tag' });
  assert.match(out.source, /"#tag", B: x/);
  assert.deepEqual(parse(out.source).diagnostics, []);
});

test('venn: text form names sets and overlaps', () => {
  const source = 'venn v {\n  A [size: 3]: one\n  B: two\n  A, B: both **bold**\n}';
  assert.deepEqual(renderText(source).text.split('\n').slice(0, 3), ['A (size 3): one', 'B: two', 'A ∩ B: both bold']);
  const ascii = renderText(source, { ascii: true }).text;
  assert.match(ascii, /^A & B: both bold$/m);
  assert.match(ascii, /^[\x20-\x7e\n]*$/);
});
