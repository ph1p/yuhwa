import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../src/index.ts';
import { unquote as lexUnquote } from '../src/core/lex.ts';
import { indentOf, indentTree, unquote } from '../src/plugins/shared.ts';

test('plugins and the parser share one unquote', () => {
  assert.equal(unquote, lexUnquote);
});

test('unquote edge cases', () => {
  assert.equal(unquote('  "a b"  '), 'a b');
  assert.equal(unquote("'a b'"), 'a b');
  assert.equal(unquote('"a \\"b\\""'), 'a "b"');
  assert.equal(unquote("'it\\'s'"), "it's");
  assert.equal(unquote('"line\\nbreak\\ttab\\\\"'), 'line\nbreak\ttab\\');
  assert.equal(unquote('""'), '');
  assert.equal(unquote("''"), '');
  // mismatched or lone quotes are left alone, only trimmed
  assert.equal(unquote(`"a'`), `"a'`);
  assert.equal(unquote('"'), '"');
  assert.equal(unquote(' plain '), 'plain');
  assert.equal(unquote('"a" b'), '"a" b');
  // a quoted value may span lines
  assert.equal(unquote('"a\nb"'), 'a\nb');
});

test('indentOf counts a tab as two columns', () => {
  assert.equal(indentOf('x'), 0);
  assert.equal(indentOf('    x'), 4);
  assert.equal(indentOf('\tx'), 2);
  assert.equal(indentOf('\t  x'), 4);
});

test('indentTree.enter gives the depth of each line', () => {
  const t = indentTree();
  assert.deepEqual(
    [0, 2, 4, 2, 6, 0, 1].map((i) => t.enter(i)),
    [0, 1, 2, 1, 2, 0, 1],
  );
  t.cut(0);
  assert.equal(t.enter(5), 0);
});

test('kanban reads tab indents like two spaces', () => {
  const spaces = 'kanban k {\n  Todo\n    - a\n      detail\n  Done\n    - b\n}';
  const tabs = 'kanban k {\n\tTodo\n\t\t- a\n\t\t\tdetail\n\tDone\n\t\t- b\n}';
  const a = render(spaces);
  const b = render(tabs);
  assert.deepEqual(b.diagnostics, a.diagnostics);
  assert.equal(b.svg, a.svg);
});
