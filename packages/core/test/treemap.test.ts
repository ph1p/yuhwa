import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, render, fromMermaid, setPartTone } from '../src/index.ts';
import { treemapKind, formatValue } from '../src/plugins/treemap.ts';

const SRC = `treemap disk "Disk" [unit: " GB"] {
  Code [blue]
    src: 120
    tests: 40
  Media
    Photos: 300
    Video
      Raw: 380
      Edited: 140
  Other: 30
}
`;

const messages = (src: string) => parse(src).diagnostics.map((d) => d.message);
const data = (src: string) => parse(src).panels[0].data as any;

test('treemap: indentation builds the tree and values add up', () => {
  assert.deepEqual(messages(SRC), []);
  const t = data(SRC);
  assert.equal(t.total, 1010);
  assert.deepEqual(
    t.roots.map((n: any) => [n.name, n.value, n.tone]),
    [
      ['Code', 160, 'blue'],
      ['Media', 820, undefined],
      ['Other', 30, undefined],
    ],
  );
  const video = t.roots[1].children[1];
  assert.deepEqual([video.name, video.depth, video.value], ['Video', 1, 520]);
});

test('treemap: a line shallower than the first one is another top-level box', () => {
  const t = data('treemap t {\n    A: 1\n  B: 2\n    c: 3\n}\n');
  assert.deepEqual(
    t.roots.map((n: any) => [n.name, n.depth, n.children.length]),
    [
      ['A', 0, 0],
      ['B', 0, 1],
    ],
  );
});

test('treemap: warnings', () => {
  assert.match(messages('treemap t {\n  A\n}\n')[0], /no value/);
  assert.match(messages('treemap t {\n  A: 5\n    b: 2\n}\n')[0], /their sum/);
  assert.match(messages('treemap t {\n  A: -3\n}\n')[0], /0 or more/);
  assert.deepEqual(messages('treemap t {\n  "Q3: sales": 4\n  "x [y]": 1\n}\n'), []);
});

test('treemap: renders nested rectangles that fill the map', () => {
  const r = render(SRC);
  assert.deepEqual(r.diagnostics, []);
  for (const s of ['Code', 'Media', 'Video', 'Raw', 'Photos']) {
    assert.match(r.svg, new RegExp(`>${s}<`));
  }
  assert.match(r.svg, />380 GB</);
  assert.match(r.svg, />820 GB</);
  const hidden = render(SRC.replace('[unit: " GB"]', '[values: hide, unit: " GB"]')).svg;
  assert.doesNotMatch(hidden, / GB</);
});

test('treemap: value formats', () => {
  assert.equal(formatValue(1234567, { format: 'thousands' }, 0), '1,234,567');
  assert.equal(formatValue(1234567, { format: 'compact' }, 0), '1.2M');
  assert.equal(formatValue(25, { format: 'percent' }, 200), '12.5%');
  assert.equal(formatValue(3, { unit: '$', decimals: '2' }, 0), '$3.00');
  assert.equal(formatValue(3, { unit: ' GB' }, 0), '3 GB');
  assert.equal(formatValue(1500, { format: 'thousands', decimals: '1' }, 0), '1,500.0');
});

test('treemap: parts and recolour', () => {
  const parts = treemapKind.parts!(data(SRC));
  assert.deepEqual(
    parts.map((p) => [p.id, p.kind, p.depth]),
    [
      ['code', 'branch', 0],
      ['src', 'leaf', 1],
      ['tests', 'leaf', 1],
      ['media', 'branch', 0],
      ['photos', 'leaf', 1],
      ['video', 'branch', 1],
      ['raw', 'leaf', 2],
      ['edited', 'leaf', 2],
      ['other', 'leaf', 0],
    ],
  );
  assert.match(setPartTone(SRC, 'disk', 'media', 'teal'), /\n {2}Media \[teal\]\n/);
  assert.match(setPartTone(SRC, 'disk', 'raw', 'red'), /\n {6}Raw \[red\]: 380\n/);
  assert.match(setPartTone(SRC, 'disk', 'code', null), /\n {2}Code\n/);
});

test('treemap: empty, zero and deep inputs do not throw', () => {
  assert.deepEqual(render('treemap t {\n}\n').diagnostics, []);
  assert.deepEqual(render('treemap t {\n  a: 0\n  b: 0\n}\n').diagnostics, []);
  const deep = Array.from({ length: 40 }, (_, i) => `${'  '.repeat(i + 1)}n${i}`).join('\n') + ': 1';
  const r = render(`treemap t {\n${deep}\n}\n`);
  assert.ok(r.diagnostics.some((d) => /deeper/.test(d.message)));
});

test('treemap: Mermaid converts and renders', () => {
  const r = fromMermaid(`treemap-beta
"Section 1"
    "Leaf 1.1": 12
    "Section 1.2":::class1
      "Leaf 1.2.1": 12
"Section 2"
    "Leaf 2.1": 20:::class1
    "Leaf 2.2": 25
    "Q3: misc": 0.35
classDef class1 fill:red,color:blue,stroke:#FFD600;
`);
  assert.match(r.source, /^treemap treemap \{/);
  assert.match(r.source, /\n {4}Section 1\.2 \[red\]\n {6}Leaf 1\.2\.1: 12\n/);
  assert.match(r.source, /Leaf 2\.1 \[red\]: 20/);
  assert.match(r.source, /"Q3: misc": 0\.35/);
  assert.equal(r.warnings.length, 1);
  const out = render(r.source);
  assert.deepEqual(out.diagnostics, []);
  assert.equal((parse(r.source).panels[0].data as any).total, 69.35);
});

test('treemap: padding, gap, headers and depth', () => {
  const geo = (props: string) => {
    const src = SRC.replace('[unit: " GB"]', `[unit: " GB"${props}]`);
    const p = parse(src).panels[0];
    assert.deepEqual(messages(src), []);
    return p;
  };
  const rects = (props: string) => render(SRC.replace('[unit: " GB"]', `[unit: " GB"${props}]`)).svg;
  geo(', padding: 10, gap: 0, headers: hide, depth: 2');
  // headers: hide drops the branch names, depth: 1 keeps only the top level
  assert.match(rects(''), />Media</);
  assert.doesNotMatch(rects(', headers: hide'), />Media</);
  const top = rects(', depth: 1');
  assert.match(top, />Media</);
  assert.doesNotMatch(top, />Photos</);
  assert.match(top, />820 GB</);
  // a wider gap leaves the first tile further from the corner
  const x = (svg: string) => Number(svg.match(/<rect x="([\d.]+)"[^>]*fill-opacity="0\.(?:08|14|26|42)"/)![1]);
  assert.ok(x(rects(', gap: 12')) > x(rects(', gap: 0')));
});
