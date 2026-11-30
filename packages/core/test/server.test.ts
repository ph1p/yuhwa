import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeSource, decodeSource } from '../src/cli/server.ts';

test('url encoding round-trips unicode', () => {
  const src = 'a "Grüße 👋" -> b: ok';
  assert.equal(decodeSource(encodeSource(src), true), src);
  assert.equal(decodeSource(Buffer.from(src).toString('base64url') + '.svg', false), src);
});

test('svg responses forbid script when opened directly', async () => {
  const { serve } = await import('../src/cli/server.ts');
  const server = serve(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const { port } = server.address() as { port: number };
  try {
    const res = await fetch(`http://127.0.0.1:${port}/svg?src=${encodeURIComponent('a -> b')}`);
    assert.match(res.headers.get('content-security-policy') ?? '', /default-src 'none'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.match(await res.text(), /^<svg/);
  } finally {
    server.close();
  }
});
