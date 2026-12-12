import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, parse, render, renderText, fromMermaid, setPartTone } from '../src/index.ts';
import { treemapEditing, formatValue } from '../src/plugins/treemap.ts';

const SRC = `treemap disk "Disk" {
  unit: " GB"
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
  const hidden = render(SRC.replace('  unit: " GB"', '  values: hide\n  unit: " GB"')).svg;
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

test('treemap: parts and recolor', () => {
  const parts = treemapEditing.parts!(data(SRC));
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
    const src = SRC.replace('  unit: " GB"', `  unit: " GB"${props}`);
    const p = parse(src).panels[0];
    assert.deepEqual(messages(src), []);
    return p;
  };
  const rects = (props: string) => render(SRC.replace('  unit: " GB"', `  unit: " GB"${props}`)).svg;
  geo('\n  padding: 10\n  gap: 0\n  headers: hide\n  depth: 2');
  // headers: hide drops the branch names, depth: 1 keeps only the top level
  assert.match(rects(''), />Media</);
  assert.doesNotMatch(rects('\n  headers: hide'), />Media</);
  const top = rects('\n  depth: 1');
  assert.match(top, />Media</);
  assert.doesNotMatch(top, />Photos</);
  assert.match(top, />820 GB</);
  // a wider gap leaves the first tile further from the corner
  const x = (svg: string) => Number(svg.match(/<rect x="([\d.]+)"[^>]*fill-opacity="0\.(?:08|14|26|42)"/)![1]);
  assert.ok(x(rects('\n  gap: 12')) > x(rects('\n  gap: 0')));
});

const ted = (edit: Parameters<typeof editPart>[2], src = SRC) => editPart(src, 'disk', edit);
const tset = (id: string, key: string, value: string | null, src = SRC) =>
  ted({ op: 'set', id, key, value }, src).source;

test('treemap: parts list names, values and moves', () => {
  const d = parse(SRC);
  const parts = treemapEditing.parts!(d.panels[0].data as any);
  const by = Object.fromEntries(parts.map((p) => [p.id, p]));
  assert.deepEqual(by.code.fields, { text: 'text' });
  assert.deepEqual(by.code.actions, ['down', 'remove', 'add']);
  assert.equal(by.code.adds, 'item');
  assert.deepEqual(by.src.fields, { text: 'text', value: 'number' });
  assert.deepEqual(by.src.values, { text: 'src', value: '120' });
  assert.deepEqual(by.src.actions, ['down', 'remove']);
  assert.deepEqual(by.other.actions, ['up', 'remove']);
  assert.equal(treemapEditing.adds, 'item');
});

test('treemap: sets names, values and colors in place', () => {
  const r = ted({ op: 'set', id: 'photos', key: 'text', value: 'Pictures' });
  assert.equal(r.source, SRC.replace('Photos: 300', 'Pictures: 300'));
  assert.equal(r.id, 'pictures');
  assert.equal(tset('code', 'text', 'Source'), SRC.replace('Code [blue]', 'Source [blue]'));
  assert.match(tset('src', 'text', 'a: b'), /^ {4}a: b: 120$/m);
  assert.equal(tset('src', 'text', ''), SRC);
  assert.equal(tset('raw', 'value', '400.5'), SRC.replace('Raw: 380', 'Raw: 400.5'));
  assert.equal(tset('raw', 'value', '-1'), SRC, 'values are 0 or more');
  assert.equal(tset('raw', 'value', null), SRC);
  assert.equal(tset('code', 'color', 'red'), SRC.replace('Code [blue]', 'Code [red]'));
  assert.equal(tset('code', 'color', null), SRC.replace('Code [blue]', 'Code'));
  assert.equal(tset('other', 'color', 'teal'), SRC.replace('Other: 30', 'Other [teal]: 30'));
  // a leaf without a value gets one
  const bare = 'treemap disk {\n  A\n}\n';
  assert.equal(tset('a', 'value', '5', bare), 'treemap disk {\n  A: 5\n}\n');
});

test('treemap: moves subtrees among their siblings', () => {
  const r = ted({ op: 'up', id: 'media' });
  assert.equal(r.id, 'media');
  assert.match(
    r.source,
    /\{\n {2}unit: " GB"\n {2}Media\n {4}Photos: 300\n {4}Video\n {6}Raw: 380\n {6}Edited: 140\n {2}Code \[blue\]\n {4}src: 120\n/,
  );
  assert.equal(ted({ op: 'up', id: 'code' }).source, SRC);
  assert.equal(ted({ op: 'down', id: 'other' }).source, SRC);
  assert.match(ted({ op: 'down', id: 'raw' }).source, /Edited: 140\n {6}Raw: 380\n/);
  assert.deepEqual(messages(r.source), []);
});

test('treemap: removes subtrees and adds children and top-level items', () => {
  const rm = ted({ op: 'remove', id: 'video' }).source;
  assert.doesNotMatch(rm, /Video|Raw|Edited/);
  assert.deepEqual(messages(rm), []);
  const child = ted({ op: 'add', id: 'video' });
  assert.match(child.source, /Edited: 140\n {6}New item: 10\n {2}Other: 30/);
  assert.equal(child.id, 'new-item');
  assert.deepEqual(messages(child.source), []);
  const top = ted({ op: 'add' });
  assert.match(top.source, /Other: 30\n {2}New item: 10\n\}/);
  assert.match(ted({ op: 'add' }, top.source).source, /New item 2: 10/);
  assert.equal(ted({ op: 'add', id: 'src' }).source, SRC, 'leaves take no children');
  assert.match(ted({ op: 'add' }, 'treemap disk {\n}\n').source, /^ {2}New item: 10$/m);
});

test('treemap: text form indents the tree with values and shares', () => {
  const source = 'treemap t {\n  Code\n    src: 30\n    tests: 10\n  Media: 60\n}';
  assert.deepEqual(renderText(source).text.split('\n').slice(0, 5), [
    'Code     40   40%',
    '  src    30   30%',
    '  tests  10   10%',
    'Media    60   60%',
    '',
  ]);
  assert.match(renderText(source, { ascii: true }).text, /^[\x20-\x7e\n]*$/);
});
