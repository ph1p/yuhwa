import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyPanel } from '../src/index.ts';
import { registry } from '../src/core/plugin.ts';
import { guideFor } from '../src/core/guide.ts';

for (const kind of registry.panels.values()) {
  test(`${kind.name}: verifyPanel passes`, () => {
    assert.deepEqual(verifyPanel(kind), []);
  });
}

test('guide: an unknown kind has no page', () => {
  assert.equal(guideFor('nope'), undefined);
});

test('verifyPanel: names what a kind lacks', () => {
  assert.deepEqual(verifyPanel('nope'), ['"nope" is no registered panel kind']);
});
