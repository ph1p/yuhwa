import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, optionKind, parse, PANELS, render, setPartTone, toSource } from '../src/index.ts';
import { compileGlob, type TreeEntry } from '../src/plugins/treeview.ts';

const SRC = `treeview t "app" {
  src/
    index.ts: entry point
    components/ [collapsed]
      Button.tsx
    [id]/
      page.tsx
    util.ts [modified]
  package.json: deps
  README.md [pink, highlight]
}
`;

const entries = (src: string) => parse(src).panels.find((x) => x.id === 't')!.data as TreeEntry[];

test('treeview: indentation is the tree, several roots are fine', () => {
  const d = parse(SRC);
  assert.deepEqual(d.diagnostics, []);
  const roots = entries(SRC);
  assert.deepEqual(
    roots.map((r) => r.text),
    ['src/', 'package.json', 'README.md'],
  );
  assert.deepEqual(
    roots[0].children.map((c) => c.text),
    ['index.ts', 'components/', '[id]/', 'util.ts'],
  );
  assert.equal(roots[0].children[0].note, 'entry point');
  assert.equal(roots[1].note, 'deps');
  assert.equal(roots[0].children[1].collapsed, true);
  assert.equal(roots[0].children[3].status, 'modified');
  assert.equal(roots[2].tone, 'pink');
  assert.equal(roots[2].highlight, true);
});

test('treeview: pasted `tree` output parses', () => {
  const roots = entries(`treeview t {
  .
  ├── src
  │   ├── main.go
  │   └── +page.svelte
  └── go.mod

  1 directory, 3 files
}`);
  assert.equal(roots.length, 1);
  assert.equal(roots[0].text, '.');
  assert.deepEqual(
    roots[0].children.map((c) => c.text),
    ['src', 'go.mod'],
  );
  assert.deepEqual(
    roots[0].children[0].children.map((c) => c.text),
    ['main.go', '+page.svelte'],
  );
  const ascii = entries('treeview t {\n  root\n  |-- a\n  |   `-- b\n  `-- c\n}');
  assert.deepEqual(
    ascii[0].children.map((c) => c.text),
    ['a', 'c'],
  );
  assert.equal(ascii[0].children[0].children[0].text, 'b');
});

test('treeview: warns about unknown props and statuses', () => {
  const msgs = parse('treeview t {\n  a [shiny]\n  b [status: lost]\n}').diagnostics.map((d) => d.message);
  assert.ok(msgs.some((m) => /unknown prop "shiny"/.test(m)));
  assert.ok(msgs.some((m) => /unknown status "lost"/.test(m)));
});

test('treeview: collapsed folders and depth hide their children', () => {
  const svg = render(SRC).svg;
  assert.match(svg, /index\.ts/);
  assert.doesNotMatch(svg, /Button\.tsx/);
  const shallow = render(SRC.replace('"app" {', '"app" {\n  depth: 1')).svg;
  assert.doesNotMatch(shallow, /index\.ts/);
  assert.match(shallow, /package\.json/);
});

test('treeview: sort puts folders first, by name with numbers in order', () => {
  const svg = render('treeview t {\n  sort: folders\n  b10.txt\n  b2.txt\n  z/\n  a.txt\n}').svg;
  const order = ['z/', 'a.txt', 'b2.txt', 'b10.txt'].map((s) => svg.indexOf(`>${s}<`));
  assert.ok(
    order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1])),
    String(order),
  );
});

test('treeview: options change the drawing', () => {
  const plain = render(SRC).svg;
  assert.match(plain, /<g transform="translate/, 'vector icons by default');
  assert.doesNotMatch(render(SRC.replace('"app" {', '"app" {\n  icons: none')).svg, /<g transform="translate/);
  assert.match(render(SRC.replace('"app" {', '"app" {\n  icons: emoji')).svg, /📂/);
  assert.match(render(SRC.replace('"app" {', '"app" {\n  lines: dashed')).svg, /stroke-dasharray="4 3"/);
  assert.match(plain, />M</, 'status letter');
  assert.match(render(SRC.replace('"app" {', '"app" {\n  slashes: false')).svg, />src</);
  const wide = render(SRC.replace('"app" {', '"app" {\n  spacing: relaxed')).layout.panels[0].box.h;
  assert.ok(wide > render(SRC).layout.panels[0].box.h);
});

test('treeview: parts and recolouring rewrite the trailing props', () => {
  const p = render(SRC).layout.panels[0];
  assert.ok(p);
  assert.match(setPartTone(SRC, 't', 'index.ts', 'red'), /index\.ts: entry point \[red\]/);
  assert.match(setPartTone(SRC, 't', 'README.md', null), /README\.md \[highlight\]/);
  assert.match(setPartTone(SRC, 't', 'util.ts', 'blue'), /util\.ts \[blue, modified\]/);
});

test('treeview: globs match names and paths', () => {
  const re = (g: string) => compileGlob(g);
  assert.ok(re('*.test.ts').test('Button.test.ts'));
  assert.ok(!re('*.ts').test('src/a.ts'));
  assert.ok(re('src/**/*.ts').test('src/a.ts'));
  assert.ok(re('src/**/*.ts').test('src/x/y/a.ts'));
  assert.ok(re('*.{ts,tsx}').test('a.tsx'));
  assert.ok(re('?.md').test('a.md') && !re('?.md').test('ab.md'));
});

test('treeview: match rules give props, the entry wins', () => {
  const src = `treeview t {
  match *.test.ts [dim, green]
  match src/ [collapsed]
  match lib/**/*.js [badge: old]
  src/
    a.ts
  lib/
    x/
      b.js
  a.test.ts [red]
  b.test.ts
  match nothing.* [dim]
}`;
  const d = parse(src);
  assert.deepEqual(
    d.diagnostics.map((x) => x.message),
    ['treeview: "match nothing.*" matches no entry'],
  );
  const roots = entries(src);
  assert.equal(roots[0].collapsed, true);
  assert.equal(roots[1].children[0].children[0].badge, 'old');
  assert.equal(roots[2].dim, true);
  assert.equal(roots[2].tone, 'red');
  assert.equal(roots[3].tone, 'green');
  assert.match(render(src).svg, /<g opacity="0\.45">/);
});

test('treeview: compact folds single-folder chains', () => {
  const src = 'treeview t {\n  compact: true\n  src/\n    main/\n      java/\n        App.java\n}';
  assert.match(render(src).svg, />src\/main\/java\/</);
  assert.doesNotMatch(render(src.replace('  compact: true\n', '')).svg, />src\/main/);
});

test('treeview: counts, sizes, rollup and marks', () => {
  const src = 'treeview t {\n  src/\n    a.ts [modified, size: 4 KB]\n  lib/ [collapsed]\n    b.ts\n    c.ts\n  ...\n}';
  const svg = render(src).svg;
  assert.match(svg, />2</, 'count on the collapsed folder');
  assert.match(svg, />4 KB</);
  assert.match(svg, /<circle [^>]*r="[\d.]+" fill="[^"]+"\/>/, 'rollup dot on src');
  assert.match(svg, />…</);
  assert.doesNotMatch(render(src.replace('t {', 't {\n  counts: none')).svg, />2</);
  assert.doesNotMatch(render(src.replace('t {', 't {\n  marks: none')).svg, />M</);
  assert.doesNotMatch(render(src.replace('t {', 't {\n  marks: dot')).svg, />M</);
});

test('treeview: colour options', () => {
  const src = 'treeview t {\n  line-color: #ff0000\n  note-color: #00ff00\n  a/\n    b: note\n}';
  const svg = render(src).svg;
  assert.match(svg, /stroke="#ff0000"/);
  assert.match(svg, /#00ff00/);
});

test('treeview: globs run in linear time', () => {
  const t = performance.now();
  assert.ok(!compileGlob('*a*a*a*a*a*a*a*a*b').test('a'.repeat(40)));
  assert.ok(!compileGlob('**/**/**/**/**/x').test('a/'.repeat(5000)));
  assert.ok(compileGlob('**/x').test('x') && compileGlob('src/**/x').test('src/a/b/x'));
  assert.ok(compileGlob('{a,b{c,d}}.ts').test('bd.ts') && !compileGlob('{a,b{c,d}}.ts').test('b.ts'));
  assert.ok(compileGlob('*.TS').test('a.ts'), 'case-insensitive');
  assert.ok(performance.now() - t < 500);
});

test('treeview: a ": " inside props is not the note', () => {
  const [a] = entries('treeview t {\n  a.ts [badge: x]: hello\n}');
  assert.equal(a.text, 'a.ts');
  assert.equal(a.badge, 'x');
  assert.equal(a.note, 'hello');
});

test('treeview: recolouring rewrites only the props the entry has', () => {
  const src = 'treeview t {\n  [id]\n  b.ts [blue]: hello\n  c.ts: hi\n}';
  // a lone `[id]` is a name, not props
  assert.match(setPartTone(src, 't', 'n1', 'red'), /\n {2}\[id\] \[red\]\n/);
  // props before a note are rewritten in place
  assert.match(setPartTone(src, 't', 'b.ts', 'red'), /\n {2}b\.ts \[red\]: hello\n/);
  assert.match(setPartTone(src, 't', 'b.ts', null), /\n {2}b\.ts: hello\n/);
  assert.match(setPartTone(src, 't', 'c.ts', 'red'), /\n {2}c\.ts: hi \[red\]\n/);
});

test('treeview: compact folds single-folder chains, spacing does not', () => {
  const src = (p: string) =>
    `treeview t {\n  ${p}\n  main/\n    java/\n      App.java\n  docs/ [badge: wip]\n    api/\n      a.md\n}`;
  const names = (p: string) =>
    [...render(src(p)).svg.matchAll(/xml:space="preserve">(.*?)<\/text>/g)].map((m) => m[1].replace(/<[^>]+>/g, ''));
  assert.ok(names('compact: true').includes('main/java/'));
  // a folder with a prop of its own keeps its row
  assert.ok(names('compact: true').includes('docs/'));
  assert.ok(!names('spacing: compact').includes('main/java/'));
});

test('treeview: panel props style the guides and the highlight', () => {
  const svg = (p: string) => render(`treeview t {\n  ${p}\n  src/\n    a.ts [highlight]\n    b.ts\n}`).svg;
  assert.match(svg('edge-width: 3'), /stroke-width="3" stroke-opacity="0.55"/);
  assert.match(svg(''), /stroke-width="1" stroke-opacity="0.55"/);
  assert.match(svg('edge-color: red'), /stroke="#[0-9a-f]+" stroke-width="1" stroke-opacity/);
  const band = (s: string) => Number(s.match(/<rect [^>]*rx="([\d.]+)" fill="[^"]*" fill-opacity="0.14"/)![1]);
  assert.ok(band(svg('radius: 2')) < band(svg('radius: 8')));
  assert.match(svg('shadow: true'), /filter="url\(#/);
});

test('treeview: lines: rounded curves the corner to the last child', () => {
  const svg = render('treeview t {\n  lines: rounded\n  src/\n    a.ts\n    b.ts\n}').svg;
  assert.equal((svg.match(/<path d="M[\d.,]+V[\d.]+Q/g) ?? []).length, 1);
  assert.doesNotMatch(render('treeview t {\n  src/\n    a.ts\n}').svg, /<path d="M[\d.,]+V[\d.]+Q/);
});

test('treeview: a deleted entry is struck by a line under the text, not text-decoration', () => {
  const svg = render('treeview t {\n  old-colors.ts [deleted]\n}').svg;
  assert.doesNotMatch(svg, /line-through/);
  const line = svg.indexOf('<line');
  assert.ok(line > 0 && line < svg.indexOf('old-colors'), 'drawn before the name');
  const styled = render('treeview t {\n  strike-width: 3\n  strike-color: red\n  a.ts [deleted]\n}');
  assert.match(styled.svg, /<line[^>]*stroke-width="3"/);
  assert.deepEqual(styled.diagnostics, []);
});

test('panel options carry a field type', () => {
  assert.deepEqual(optionKind(['a', 'b']), { kind: 'select', values: ['a', 'b'] });
  assert.deepEqual(optionKind('color'), { kind: 'color' });
  const o = PANELS.get('treeview')!.options!;
  assert.equal(optionKind(o['folder-color']).kind, 'color');
  assert.equal(optionKind(o.depth).kind, 'number');
  assert.equal(optionKind(o.chevrons).kind, 'flag');
  assert.equal(optionKind(o.rollup).kind, 'select');
});

test('typed panel options are linted', () => {
  const msgs = render(
    'treeview t {\n  strike-width: abc\n  folder-color: bogus\n  lines: roundd\n  compact: yes\n  chevrons: true\n  depth: 2\n  a\n}',
  ).diagnostics.map((d) => d.message);
  assert.deepEqual(msgs, [
    'strike-width expects a number, got "abc"',
    'Unknown folder-color "bogus": use a colour name, #hex, rgb(), hsl() or a CSS colour name',
    'Unknown lines "roundd" (did you mean "rounded"?)',
    'compact expects true or false, got "yes"',
  ]);
});

test('a treeview nested thousands of levels deep renders with a warning', () => {
  const body = Array.from({ length: 3000 }, (_, i) => '  '.repeat(i + 1) + 'n' + i).join('\n');
  const r = render(`treeview t {\n${body}\n}\n`);
  assert.ok(!r.diagnostics.some((x) => x.severity === 'error'), JSON.stringify(r.diagnostics));
  assert.ok(r.diagnostics.some((x) => x.line === 102 && x.message.includes('100 levels')));
  assert.ok(r.svg.includes('>n2999<'));
});

test('treeview: entries take text, note, status, icon and flags from the editor', () => {
  const set = (id: string, key: string, value: string | null) =>
    editPart(SRC, 't', { op: 'set', id, key, value }).source;
  assert.match(set('index.ts', 'text', 'main.ts'), /\n {4}main\.ts: entry point\n/);
  assert.match(set('index.ts', 'note', null), /\n {4}index\.ts\n/);
  assert.match(set('package.json', 'note', 'npm'), /\n {2}package\.json: npm\n/);
  assert.match(set('util.ts', 'status', 'added'), /util\.ts \[added\]/);
  assert.match(set('util.ts', 'status', null), /\n {4}util\.ts\n/);
  assert.match(set('README.md', 'highlight', ''), /README\.md \[pink\]/);
  assert.match(set('README.md', 'icon', 'doc'), /README\.md \[pink, highlight, icon: doc\]/);
  assert.match(set('README.md', 'badge', 'new'), /badge: new/);
  // a name that would read back as a note or props is quoted
  assert.match(set('index.ts', 'text', 'a: b'), /\n {4}"a: b": entry point\n/);
  assert.match(set('index.ts', 'text', 'x [y]'), /\n {4}"x \[y\]": entry point\n/);
  assert.equal(set('index.ts', 'status', 'bogus'), SRC);
});

test('treeview: a quoted name holds a colon and brackets; `#` is no note', () => {
  const root = entries('treeview t {\n  "a: b.txt": note [red]\n  "x [y]"\n  c.ts # d\n}\n');
  assert.deepEqual(
    root.map((entry) => [entry.text, entry.note, entry.tone]),
    [
      ['a: b.txt', 'note', 'red'],
      ['x [y]', undefined, undefined],
      ['c.ts # d', undefined, undefined],
    ],
  );
});

test('treeview: entries move, go away and get children', () => {
  const ed = (edit: Parameters<typeof editPart>[2]) => editPart(SRC, 't', edit);
  const down = ed({ op: 'down', id: 'index.ts' });
  assert.match(down.source, /src\/\n {4}components\/ \[collapsed\]\n {6}Button\.tsx\n {4}index\.ts/);
  assert.equal(down.id, 'index.ts');
  const up = ed({ op: 'up', id: 'README.md' });
  assert.match(up.source, /README\.md \[pink, highlight\]\n {2}package\.json/);
  assert.doesNotMatch(ed({ op: 'remove', id: 'components' }).source, /components|Button/);
  assert.equal(ed({ op: 'up', id: 'src' }).source, SRC, 'the first entry stays');
  const child = ed({ op: 'add', id: 'components' });
  assert.match(child.source, /Button\.tsx\n {6}new-file\n/);
  assert.equal(child.id, 'new-file');
  const top = ed({ op: 'add' });
  assert.match(top.source, /README\.md \[pink, highlight\]\n {2}new-file\n\}/);
  const parts = PANELS.get('treeview')!.parts!(entries(SRC));
  assert.equal(parts.find((p) => p.id === 'Button.tsx')!.depth, 2);
  assert.deepEqual(parts.find((p) => p.id === 'util.ts')!.values!.status, 'modified');
  assert.ok(parts.find((p) => p.id === 'src')!.actions!.includes('add'));
});

test('treeview: new children of a tree-drawn folder are indented with spaces', () => {
  const src = `treeview t {
├── src
│   └── a.ts
└── b.ts
}`;
  const out = editPart(src, 't', { op: 'add', id: 'src' }).source;
  assert.match(out, /└── a\.ts\n {8}new-file\n/);
  assert.equal(entries(out)[0].children.length, 2);
});

test('treeview: width stretches the frame and right-aligns the columns', () => {
  const box = (s: string) => render(s).layout.panels[0].box;
  const narrow = box(SRC);
  const wide = box(SRC.replace('"app" {', '"app" {\n  width: 600'));
  assert.equal(wide.w, 600);
  assert.equal(wide.h, narrow.h);
  assert.equal(box(SRC.replace('"app" {', '"app" {\n  width: 10')).w, narrow.w, 'never smaller than the content');
  assert.deepEqual(parse(SRC.replace('"app" {', '"app" {\n  width: 600\n  height: 400')).diagnostics, []);
});

test('mermaid treeView-beta converts to a treeview panel', () => {
  const r = toSource(
    'treeView-beta\n  src/\n    "my file.ts" ## entry point\n    lib/ :::highlight\n      util.ts icon(file)\n  README.md',
  );
  assert.deepEqual(r.diagnostics, []);
  assert.equal(
    r.source,
    'treeview tree {\n  src/\n    my file.ts: entry point\n    lib/ [highlight]\n      util.ts [file]\n  README.md\n}\n',
  );
  const boxes = toSource('treeView-beta\napp/\n├── src/\n│   └── a.ts :::odd\n└── b.json icon(mdi:npm)');
  assert.match(boxes.source, /^treeview tree \{\n {2}app\/\n {4}src\/\n {6}a\.ts\n {4}b\.json\n\}/);
  assert.deepEqual(
    boxes.diagnostics.map((d) => d.code),
    ['convert', 'convert'],
  );
  assert.deepEqual(render('treeView-beta\n  a/\n    b.ts').diagnostics, []);
});
