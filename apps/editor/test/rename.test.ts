import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rewriteImports } from '../src/rename.ts';

test('rename: an import that resolves to the old file follows it', () => {
  assert.equal(rewriteImports('import "./a.yu"\n', 'main.yu', 'a.yu', 'b.yu'), 'import "./b.yu"\n');
  assert.equal(
    rewriteImports('// import { x } from "../a.yu"\n', 'lib/main.yu', 'a.yu', 'b.yu'),
    '// import { x } from "../b.yu"\n',
  );
});

test('rename: a same-named file in another folder is left alone', () => {
  assert.equal(rewriteImports('import "./other/a.yu"\n', 'main.yu', 'a.yu', 'b.yu'), 'import "./other/a.yu"\n');
  assert.equal(rewriteImports('import "./a.yu"\n', 'lib/main.yu', 'a.yu', 'b.yu'), 'import "./a.yu"\n');
});

test('rename: moving to another folder rewrites the relative path', () => {
  assert.equal(rewriteImports('import "./a.yu"\n', 'main.yu', 'a.yu', 'lib/a.yu'), 'import "./lib/a.yu"\n');
  assert.equal(rewriteImports('import "./a.yu"\n', 'lib/main.yu', 'lib/a.yu', 'a.yu'), 'import "../a.yu"\n');
});

test('rename: the moved file keeps its own imports pointing at the same files', () => {
  assert.equal(
    rewriteImports('import "./y.yu"\nimport "../top.yu"\n', 'b/x.yu', 'a/x.yu', 'b/x.yu', 'a/x.yu'),
    'import "../a/y.yu"\nimport "../top.yu"\n',
  );
  assert.equal(rewriteImports('import "./y.yu"\n', 'x2.yu', 'x.yu', 'x2.yu', 'x.yu'), 'import "./y.yu"\n');
});
