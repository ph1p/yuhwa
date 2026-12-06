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
