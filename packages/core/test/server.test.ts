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

test('view routes serve a pan and zoom page with a nonce-only script policy', async () => {
  const { serve } = await import('../src/cli/server.ts');
  const server = serve(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const { port } = server.address() as { port: number };
  try {
    const src = 'title: Big\na -> b';
    for (const path of [
      `/view?src=${encodeURIComponent(src)}`,
      `/view/${Buffer.from(src).toString('base64url')}`,
      `/yuhwa/view/${encodeSource(src)}`,
    ]) {
      const res = await fetch(`http://127.0.0.1:${port}${path}`);
      assert.equal(res.status, 200, path);
      assert.match(res.headers.get('content-type') ?? '', /text\/html/);
      const csp = res.headers.get('content-security-policy') ?? '';
      const nonce = csp.match(/script-src 'nonce-([^']+)'/)?.[1];
      assert.ok(nonce, csp);
      const html = await res.text();
      assert.match(html, /<title>Big<\/title>/);
      assert.match(html, /<svg/);
      // every script carries the nonce, so the inline SVG cannot run its own
      assert.equal(html.split('<script').length, html.split(`<script nonce="${nonce}">`).length);
    }
  } finally {
    server.close();
  }
});

test('viewUrl points at the hosted viewer or a serve base', async () => {
  const { viewUrl, VIEWER } = await import('../src/cli/server.ts');
  const hosted = viewUrl('a -> b');
  assert.ok(hosted.startsWith(`${VIEWER}#z=`));
  assert.equal(decodeSource(hosted.split('#z=')[1], true), 'a -> b');
  assert.equal(viewUrl('a -> b', 'http://x:1/'), `http://x:1/yuhwa/view/${encodeSource('a -> b')}`);
});

test('viewerPage escapes the title and runs as plain JS', async () => {
  const { viewerPage } = await import('../src/cli/view.ts');
  const html = viewerPage('<svg></svg>', { title: '<b>"x"</b>', background: '#123456' });
  assert.match(viewerPage('<svg></svg>', { background: 'red}</style>' }), /background:#ffffff/);
  assert.match(html, /<title>&lt;b&gt;&quot;x&quot;&lt;\/b&gt;<\/title>/);
  assert.match(html, /background:#123456/);
  const script = html.match(/<script>([^]*)<\/script>/)![1];
  assert.doesNotThrow(() => new Function(script));
});

test('POST /check reports diagnostics and counts, panels included', async () => {
  const { serve } = await import('../src/cli/server.ts');
  const server = serve(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const { port } = server.address() as { port: number };
  try {
    const res = await fetch(`http://127.0.0.1:${port}/check`, {
      method: 'POST',
      body: 'a -> b\nsequence s {\n  a -> b: hi\n}\n',
    });
    const j = await res.json();
    assert.equal(j.ok, true);
    assert.deepEqual([j.nodes, j.edges, j.panels], [2, 1, 1]);
  } finally {
    server.close();
  }
});
