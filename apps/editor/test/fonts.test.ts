import assert from 'node:assert/strict';
import test from 'node:test';
import { shownFont } from '../src/fonts.ts';

test('shownFont names the first font the browser has and the ones it skipped', () => {
  const has = (f: string) => f === 'Georgia' || f === 'serif';
  assert.deepEqual(shownFont('Lora, Georgia, serif', has), { shown: 'Georgia', missing: ['Lora'] });
  assert.deepEqual(shownFont('Lora, serif', has), { shown: 'the system serif font', missing: ['Lora'] });
  assert.deepEqual(shownFont('Lora', has), { shown: 'the browser default', missing: ['Lora'] });
});
