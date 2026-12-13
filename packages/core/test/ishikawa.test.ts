import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, fromMermaid, parse, render, setPartTone, renderText } from '../src/index.ts';
import { use } from '../src/core/plugin.ts';
import { ishikawaEditing, ishikawa } from '../src/plugins/ishikawa.ts';
import { panelHandles } from '../src/core/edit/editing.ts';

use(ishikawa);

const SRC = `ishikawa why "Blurry photo" {
  Blurry photo
    Process
      Out of focus
      Shutter speed too slow
    Equipment [amber]
      Lens
        Dirty lens
        Damaged lens
    - Environment
      - Too dark
}
`;

const data = (src: string) => parse(src).panels[0].data as any;
const errors = (src: string) => render(src).diagnostics.filter((d) => d.severity === 'error');

test('ishikawa: parses the effect, categories and causes', () => {
  const d = parse(SRC);
  assert.deepEqual(d.diagnostics, []);
  const fish = d.panels[0].data as any;
  assert.equal(fish.text, 'Blurry photo');
  assert.deepEqual(
    fish.children.map((c: any) => c.text),
    ['Process', 'Equipment', 'Environment'],
  );
  assert.equal(fish.children[1].tone, 'amber');
  assert.equal(fish.children[1].children[0].children[1].text, 'Damaged lens');
  assert.deepEqual(
    fish.children[2].children.map((c: any) => c.text),
    ['Too dark'],
  );
});

test('ishikawa: lines as shallow as the effect are categories', () => {
  const fish = data('ishikawa f {\n  Effect\n  A\n    a1\n  B\n}\n');
  assert.deepEqual(
    fish.children.map((c: any) => [c.text, c.children.length]),
    [
      ['A', 1],
      ['B', 0],
    ],
  );
});

test('ishikawa: renders end to end', () => {
  const r = render(SRC);
  assert.deepEqual(r.diagnostics, []);
  for (const s of ['Blurry photo', 'Process', 'Dirty lens', 'Too dark']) {
    assert.match(r.svg, new RegExp(s));
  }
});

test('ishikawa: direction and color options', () => {
  const right = render(SRC);
  const left = render(SRC.replace('"Blurry photo" {', '"Blurry photo" {\n  direction: left\n  colors: mono'));
  assert.deepEqual(left.diagnostics, []);
  assert.notEqual(left.svg, right.svg);
  const bad = parse(SRC.replace('"Blurry photo" {', '"Blurry photo" {\n  direction: up'));
  assert.ok(bad.diagnostics.length > 0);
});

test('ishikawa: edge cases render without errors', () => {
  assert.deepEqual(errors('ishikawa f {\n}\n'), []);
  assert.deepEqual(errors('ishikawa f {\n  Only an effect\n}\n'), []);
  assert.deepEqual(errors('ishikawa f {\n  Effect\n    One category\n}\n'), []);
  const many = Array.from({ length: 9 }, (_, k) => `    C${k}\n${'      cause\n'.repeat(k % 4)}`).join('');
  assert.deepEqual(errors(`ishikawa f {\n  Effect\n${many}}\n`), []);
  const deep = 'ishikawa f {\n  E\n    C\n      a\n        b\n          c\n            d\n}\n';
  assert.deepEqual(errors(deep), []);
});

test('ishikawa: parts and recoloring', () => {
  const parts = ishikawaEditing.parts!(data(SRC));
  assert.deepEqual(
    parts.map((p) => p.id),
    [
      'effect',
      'process',
      'out-of-focus',
      'shutter-speed-too-slow',
      'equipment',
      'lens',
      'dirty-lens',
      'damaged-lens',
      'environment',
      'too-dark',
    ],
  );
  assert.equal(parts.find((p) => p.id === 'equipment')!.tone, 'amber');
  let out = setPartTone(SRC, 'why', 'process', 'blue');
  assert.match(out, /^ {4}Process \[blue\]$/m);
  out = setPartTone(out, 'why', 'equipment', null);
  assert.match(out, /^ {4}Equipment$/m);
  out = setPartTone(out, 'why', 'too-dark', '#ff0000');
  assert.match(out, /^ {6}- Too dark \[#ff0000\]$/m);
});

test('ishikawa: converts Mermaid', () => {
  const { source, warnings } = fromMermaid(`ishikawa-beta
    Blurry Photo
    Process
        Out of focus
        Shutter speed too slow
    User
        Shaky hands
    Equipment
        LENS
            Inappropriate lens
            Dirty lens
        SENSOR
            Dirty sensor
    Environment
        Too dark
`);
  assert.deepEqual(warnings, []);
  assert.match(source, /^ishikawa blurry-photo \{\n {2}Blurry Photo\n {4}Process\n {6}Out of focus\n/);
  assert.match(source, /\n {6}LENS\n {8}Inappropriate lens\n/);
  assert.deepEqual(errors(source), []);
  const fish = data(source);
  assert.deepEqual(
    fish.children.map((c: any) => c.text),
    ['Process', 'User', 'Equipment', 'Environment'],
  );
});

test('ishikawa: Mermaid text that would read as syntax is quoted', () => {
  const { source } = fromMermaid('---\ntitle: Why\n---\nishikawa\n  Effect\n  - minus\n    a // b\n');
  assert.match(source, /^ishikawa why "Why" \{/);
  const fish = data(source);
  assert.equal(fish.children[0].text, '- minus');
  assert.equal(fish.children[0].children[0].text, 'a // b');
  assert.deepEqual(errors(source), []);
});

const ed = (edit: Parameters<typeof editPart>[2], src = SRC) => editPart(src, 'why', edit);
/** the body lines of an edited diagram */
const lines = (src: string) => src.split('\n').slice(1, src.split('\n').indexOf('}'));

test('ishikawa: parts carry depth, text and actions', () => {
  const parts = ishikawaEditing.parts!(data(SRC));
  assert.deepEqual(
    parts.slice(0, 7).map((p) => [p.kind, p.depth, p.adds]),
    [
      ['effect', 0, 'category'],
      ['category', 1, 'cause'],
      ['cause', 2, 'sub-cause'],
      ['cause', 2, 'sub-cause'],
      ['category', 1, 'cause'],
      ['cause', 2, 'sub-cause'],
      ['cause', 3, 'sub-cause'],
    ],
  );
  assert.deepEqual(parts[0].actions, ['add']);
  assert.deepEqual(parts[1].actions, ['up', 'down', 'remove', 'add']);
  assert.deepEqual(parts[1].values, { text: 'Process' });
  assert.equal(ishikawaEditing.adds, 'category');
});

test('ishikawa: sets text, quoting what would read as syntax', () => {
  let r = ed({ op: 'set', id: 'equipment', key: 'text', value: 'Gear' });
  assert.equal(lines(r.source)[4], '    Gear [amber]');
  assert.equal(r.id, 'gear');
  r = ed({ op: 'set', id: 'effect', key: 'text', value: 'Soft photo' });
  assert.equal(lines(r.source)[0], '  Soft photo');
  assert.equal(r.id, 'effect');
  r = ed({ op: 'set', id: 'too-dark', key: 'text', value: 'Night' });
  assert.equal(lines(r.source)[9], '      - Night');
  r = ed({ op: 'set', id: 'lens', key: 'text', value: '- dashed' });
  assert.equal(lines(r.source)[5], '      "- dashed"');
  assert.equal(data(r.source).children[1].children[0].text, '- dashed');
  assert.equal(ed({ op: 'set', id: 'lens', key: 'text', value: '' }).source, SRC);
});

test('ishikawa: moves, removes and adds categories and causes', () => {
  let r = ed({ op: 'up', id: 'equipment' });
  assert.deepEqual(lines(r.source).slice(0, 7), [
    '  Blurry photo',
    '    Equipment [amber]',
    '      Lens',
    '        Dirty lens',
    '        Damaged lens',
    '    Process',
    '      Out of focus',
  ]);
  assert.equal(r.id, 'equipment');
  r = ed({ op: 'down', id: 'out-of-focus' });
  assert.equal(lines(r.source)[2], '      Shutter speed too slow');
  assert.equal(ed({ op: 'up', id: 'process' }).source, SRC);
  assert.equal(ed({ op: 'down', id: 'environment' }).source, SRC);
  r = ed({ op: 'remove', id: 'equipment' });
  assert.deepEqual(lines(r.source), [
    '  Blurry photo',
    '    Process',
    '      Out of focus',
    '      Shutter speed too slow',
    '    - Environment',
    '      - Too dark',
  ]);
  assert.equal(ed({ op: 'remove', id: 'effect' }).source, SRC);
  r = ed({ op: 'add' });
  assert.equal(lines(r.source)[10], '    - New category');
  assert.equal(r.id, 'new-category');
  r = ed({ op: 'add', id: 'process' });
  assert.equal(lines(r.source)[4], '      New cause');
  r = ed({ op: 'add', id: 'out-of-focus' });
  assert.equal(lines(r.source)[3], '        New sub-cause');
  assert.equal(r.id, 'new-sub-cause');
  assert.equal(errors(r.source).length, 0);
  r = editPart('ishikawa e {\n}\n', 'e', { op: 'add' });
  assert.match(r.source, /Effect/);
});

test('ishikawa: a category handle adds room before its bone', () => {
  const plain = render(SRC).layout.panels[0];
  assert.deepEqual(
    panelHandles(plain).map((h) => [h.part, h.axis]),
    [
      ['process', 'x'],
      ['equipment', 'x'],
      ['environment', 'x'],
    ],
  );
  const moved = render(SRC + 'layout {\n  why equipment by 40\n}\n').layout.panels[0];
  assert.ok(Math.abs(panelHandles(moved)[1].x - panelHandles(plain)[1].x - 40) < 0.01);
  // head on the left: room grows toward the left
  const left = SRC.replace('"Blurry photo" {', '"Blurry photo" {\n  direction: left');
  const l0 = render(left).layout.panels[0];
  const l1 = render(left + 'layout {\n  why equipment by -40\n}\n').layout.panels[0];
  assert.ok(Math.abs(panelHandles(l0)[1].x - panelHandles(l1)[1].x - 40) < 0.01);
});

test('ishikawa: text form lists the effect, categories and causes', () => {
  const src = `ishikawa why "Blurry" {
  Blurry photo
    User
      Shaky hands
    Equipment [amber]
      Lens
        Dirty lens
}`;
  assert.deepEqual(renderText(src).text.trimEnd().split('\n'), [
    'Blurry',
    'Effect: Blurry photo',
    '├── User',
    '│   └── Shaky hands',
    '└── Equipment',
    '    └── Lens',
    '        └── Dirty lens',
  ]);
  assert.match(renderText(src, { ascii: true }).text, /^[\x20-\x7e\n]*$/);
});
