import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, render, setPartTone } from '../src/index.ts';
import { compileGlob, type TreeEntry } from '../src/plugins/treeview.ts';

const SRC = `treeview t "app" {
  src/
    index.ts: entry point
    components/ [collapsed]
      Button.tsx
    [id]/
      page.tsx
    util.ts [modified]
  package.json  # deps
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
  const shallow = render(SRC.replace('"app"', '"app" [depth: 1]')).svg;
  assert.doesNotMatch(shallow, /index\.ts/);
  assert.match(shallow, /package\.json/);
});

test('treeview: sort puts folders first, by name with numbers in order', () => {
  const svg = render('treeview t [sort: folders] {\n  b10.txt\n  b2.txt\n  z/\n  a.txt\n}').svg;
  const order = ['z/', 'a.txt', 'b2.txt', 'b10.txt'].map((s) => svg.indexOf(`>${s}<`));
  assert.ok(
    order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1])),
    String(order),
  );
});

test('treeview: options change the drawing', () => {
  const plain = render(SRC).svg;
  assert.match(plain, /<g transform="translate/, 'vector icons by default');
  assert.doesNotMatch(render(SRC.replace('"app"', '"app" [icons: none]')).svg, /<g transform="translate/);
  assert.match(render(SRC.replace('"app"', '"app" [icons: emoji]')).svg, /📂/);
  assert.match(render(SRC.replace('"app"', '"app" [lines: dashed]')).svg, /stroke-dasharray="4 3"/);
  assert.match(plain, />M</, 'status letter');
  assert.match(render(SRC.replace('"app"', '"app" [slashes: false]')).svg, />src</);
  const wide = render(SRC.replace('"app"', '"app" [spacing: relaxed]')).layout.panels[0].box.h;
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
  const src = 'treeview t [compact] {\n  src/\n    main/\n      java/\n        App.java\n}';
  assert.match(render(src).svg, />src\/main\/java\/</);
  assert.doesNotMatch(render(src.replace(' [compact]', '')).svg, />src\/main/);
});

test('treeview: counts, sizes, rollup and marks', () => {
  const src = 'treeview t {\n  src/\n    a.ts [modified, size: 4 KB]\n  lib/ [collapsed]\n    b.ts\n    c.ts\n  ...\n}';
  const svg = render(src).svg;
  assert.match(svg, />2</, 'count on the collapsed folder');
  assert.match(svg, />4 KB</);
  assert.match(svg, /<circle [^>]*r="[\d.]+" fill="[^"]+"\/>/, 'rollup dot on src');
  assert.match(svg, />…</);
  assert.doesNotMatch(render(src.replace('t {', 't [counts: none] {')).svg, />2</);
  assert.doesNotMatch(render(src.replace('t {', 't [marks: none] {')).svg, />M</);
  assert.doesNotMatch(render(src.replace('t {', 't [marks: dot] {')).svg, />M</);
});

test('treeview: colour options', () => {
  const src = 'treeview t [line-color: #ff0000, note-color: #00ff00] {\n  a/\n    b: note\n}';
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
