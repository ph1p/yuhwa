import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { encodeSource, decodeSource, serve } from '../src/cli/server.ts';
import { use, unuse } from '../src/index.ts';

async function withServer(run: (base: string) => Promise<void>): Promise<void> {
  const server = serve(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const { port } = server.address() as { port: number };
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    server.close();
  }
}

test('url encoding round-trips unicode', () => {
  const src = 'a "Grüße 👋" -> b: ok';
  assert.equal(decodeSource(encodeSource(src), true), src);
  assert.equal(decodeSource(Buffer.from(src).toString('base64url') + '.svg', false), src);
});

test('svg responses forbid script when opened directly', () =>
  withServer(async (base) => {
    const res = await fetch(`${base}/svg?src=${encodeURIComponent('a -> b')}`);
    assert.match(res.headers.get('content-security-policy') ?? '', /default-src 'none'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.match(await res.text(), /^<svg/);
  }));

test('view routes serve a pan and zoom page with a nonce-only script policy', () =>
  withServer(async (base) => {
    const src = 'title: Big\na -> b';
    for (const path of [
      `/view?src=${encodeURIComponent(src)}`,
      `/view/${Buffer.from(src).toString('base64url')}`,
      `/yuhwa/view/${encodeSource(src)}`,
    ]) {
      const res = await fetch(`${base}${path}`);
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
  }));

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

test('POST /check reports diagnostics and counts, panels included', () =>
  withServer(async (base) => {
    const res = await fetch(`${base}/check`, {
      method: 'POST',
      body: 'a -> b\nsequence s {\n  a -> b: hi\n}\n',
    });
    const j = await res.json();
    assert.equal(j.ok, true);
    assert.deepEqual([j.nodes, j.edges, j.panels], [2, 1, 1]);
  }));

test('error header survives non-Latin-1 diagnostics', () =>
  withServer(async (base) => {
    const res = await fetch(`${base}/svg?src=${encodeURIComponent('漢字 {')}`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('x-yuhwa-errors') ?? '', /^1: Body of "\\u6f22\\u5b57" is missing/);
    assert.match(await res.text(), /^<svg/);
  }));

test('a body over the limit answers 413', () =>
  withServer(async (base) => {
    const res = await fetch(`${base}/svg`, { method: 'POST', body: 'a -> b\n'.repeat(200_000) });
    assert.equal(res.status, 413);
    assert.match((await res.json()).error, /too large/);
  }));

test('a deflate bomb in the URL answers 413 instead of inflating it', () =>
  withServer(async (base) => {
    const { deflateSync } = await import('node:zlib');
    const bomb = deflateSync(Buffer.alloc(8 << 20, 'a')).toString('base64url');
    assert.ok(bomb.length < 12_000);
    const res = await fetch(`${base}/yuhwa/svg/${bomb}`);
    assert.equal(res.status, 413);
  }));

test('Kroki POST and form bodies are unwrapped', () =>
  withServer(async (base) => {
    for (const [type, body] of [
      ['application/json', JSON.stringify({ diagram_source: 'kroki -> post' })],
      ['application/json', JSON.stringify({ source: 'kroki -> post' })],
      ['application/x-www-form-urlencoded', `source=${encodeURIComponent('kroki -> post')}`],
    ]) {
      const res = await fetch(`${base}/yuhwa/svg`, { method: 'POST', headers: { 'content-type': type }, body });
      assert.equal(res.status, 200, type);
      assert.match(await res.text(), /kroki/, type);
    }
  }));

test('the home page escapes the Host header', async () => {
  const { handler } = await import('../src/cli/server.ts');
  let html = '';
  const res = {
    setHeader() {},
    writeHead() {
      return res;
    },
    end(b: string) {
      html = b;
    },
  };
  handler({ method: 'GET', url: '/', headers: { host: 'x"><script>alert(1)</script>' } } as never, res as never);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /&#60;script&#62;/);
});

test('the render service answers a POST whose render throws, and keeps running', async () => {
  use({
    name: 't-crash',
    postRender: () => {
      throw new Error('boom');
    },
  });
  const server = serve(0, '127.0.0.1');
  await new Promise((ok) => server.once('listening', ok));
  const { port } = server.address() as { port: number };
  const post = (body: string) =>
    new Promise<number>((ok, fail) => {
      const req = request({ port, host: '127.0.0.1', method: 'POST', path: '/svg' }, (res) => {
        res.resume();
        res.on('end', () => ok(res.statusCode ?? 0));
      });
      req.on('error', fail);
      req.end(body);
    });
  const stderr = process.stderr.write;
  process.stderr.write = () => true;
  try {
    assert.equal(await post('a -> b'), 200);
    assert.equal(await post('a -> b'), 200);
  } finally {
    process.stderr.write = stderr;
    server.close();
    unuse('t-crash');
  }
});
