import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render, toSource } from '../src/index.ts';

const codes = (src: string) => render(src).diagnostics.map((d) => d.code);

test('every diagnostic carries a stable code', () => {
  assert.deepEqual(codes('a [fill: blah]'), ['lint']);
  assert.ok(codes('group g {\n  a\n').includes('syntax'));
  assert.deepEqual(
    toSource('zenuml\n A->B: hi').diagnostics.map((d) => d.code),
    ['unsupported-diagram'],
  );
  assert.deepEqual(
    toSource('flowchart LR\n  a --> b\n  click a callback').diagnostics.map((d) => d.code),
    ['convert'],
  );
  assert.deepEqual(
    toSource('{"edges": 3}')
      .diagnostics.map((d) => d.code)
      .slice(0, 1),
    ['convert'],
  );
});

test('mermaid treeView-beta converts to a treeview panel', () => {
  const r = toSource(
    'treeView-beta\n  src/\n    "my file.ts" ## entry point\n    lib/ :::highlight\n      util.ts icon(file)\n  README.md',
  );
  assert.deepEqual(r.diagnostics, []);
  assert.equal(
    r.source,
    'treeview tree {\n  src/\n    my file.ts  # entry point\n    lib/ [highlight]\n      util.ts [file]\n  README.md\n}\n',
  );
  const boxes = toSource('treeView-beta\napp/\n├── src/\n│   └── a.ts :::odd\n└── b.json icon(mdi:npm)');
  assert.match(boxes.source, /^treeview tree \{\n {2}app\/\n {4}src\/\n {6}a\.ts\n {4}b\.json\n\}/);
  assert.deepEqual(
    boxes.diagnostics.map((d) => d.code),
    ['convert', 'convert'],
  );
  assert.deepEqual(render('treeView-beta\n  a/\n    b.ts').diagnostics, []);
});
