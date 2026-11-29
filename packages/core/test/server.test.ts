import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeSource, decodeSource } from '../src/cli/server.ts';

test('url encoding round-trips unicode', () => {
  const src = 'a "Grüße 👋" -> b: ok';
  assert.equal(decodeSource(encodeSource(src), true), src);
  assert.equal(decodeSource(Buffer.from(src).toString('base64url') + '.svg', false), src);
});
