import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, render } from '../src/index.ts';
import { PANELS } from '../src/core/registry.ts';
import { TEMPLATES } from '../../../apps/editor/src/templates.ts';

const src = TEMPLATES.find((x) => x.name.startsWith('Everything'))!.source;

test('the showcase example renders every panel kind without diagnostics', () => {
  const r = render(src);
  assert.deepEqual(r.diagnostics, []);
  assert.equal(r.layout.panels.length, 20);
  const kinds = new Set(parse(src).panels.map((p) => p.kind));
  for (const k of PANELS.keys()) {
    assert.ok(kinds.has(k), k);
  }
});
