import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromMermaid, parse, render, setPartTone } from '../src/index.ts';
import { use } from '../src/core/plugin.ts';
import { ishikawa, ishikawaKind } from '../src/plugins/ishikawa.ts';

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
  assert.match(r.svg, /^<svg/);
  for (const s of ['Blurry photo', 'Process', 'Dirty lens', 'Too dark']) {
    assert.match(r.svg, new RegExp(s));
  }
});

test('ishikawa: direction and colour options', () => {
  const right = render(SRC);
  const left = render(SRC.replace('"Blurry photo" {', '"Blurry photo" [direction: left, colors: mono] {'));
  assert.deepEqual(left.diagnostics, []);
  assert.notEqual(left.svg, right.svg);
  const bad = parse(SRC.replace('"Blurry photo" {', '"Blurry photo" [direction: up] {'));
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

test('ishikawa: parts and recolouring', () => {
  const parts = ishikawaKind.parts!(data(SRC));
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
