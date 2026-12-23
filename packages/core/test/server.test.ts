import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { encodeSource, decodeSource, serve } from '../src/cli/server.ts';
import type { PoolOptions } from '../src/cli/render-pool.ts';

async function withServer(run: (base: string) => Promise<void>, options?: PoolOptions): Promise<void> {
  const server = serve(0, '127.0.0.1', options);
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
  const noRender = () => Promise.reject(new Error('the home page renders nothing'));
  await handler(
    noRender,
    { method: 'GET', url: '/', headers: { host: 'x"><script>alert(1)</script>' } } as never,
    res as never,
  );
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /&#60;script&#62;/);
});

/** a server whose renders run `postRender`, which is code: plugins load inside the render worker */
async function withPlugin(
  postRender: string,
  options: PoolOptions,
  run: (post: (body: string) => Promise<number>, base: string) => Promise<void>,
): Promise<void> {
  const folder = mkdtempSync(join(tmpdir(), 'yuhwa-serve-'));
  const plugin = join(folder, 'plugin.mjs');
  writeFileSync(plugin, `export default { name: 't-serve', postRender: ${postRender} };\n`);
  try {
    await withServer(
      (base) =>
        run(async (body) => {
          const res = await fetch(`${base}/svg`, { method: 'POST', body });
          await res.text();
          return res.status;
        }, base),
      { cwd: folder, plugins: [plugin], ...options },
    );
  } finally {
    rmSync(folder, { recursive: true });
  }
}

/** stops the diagram with a node called `stuck`, and no other */
const STUCK = `(svg) => { while (svg.includes('stuck')); return svg; }`;

test('the render service answers a POST whose render throws, and keeps running', async () => {
  const stderr = process.stderr.write;
  process.stderr.write = () => true;
  try {
    await withPlugin(`() => { throw new Error('boom'); }`, {}, async (post) => {
      assert.equal(await post('a -> b'), 200);
      assert.equal(await post('a -> b'), 200);
    });
  } finally {
    process.stderr.write = stderr;
  }
});

test('a render that never ends is stopped, and others are answered meanwhile', () =>
  withPlugin(STUCK, { timeout: 1000, size: 2 }, async (post, base) => {
    let stopped = false;
    const stuck = post('stuck').then((status) => {
      stopped = true;
      return status;
    });
    assert.equal(await post('a -> b'), 200);
    assert.equal((await fetch(`${base}/`)).status, 200);
    assert.equal(stopped, false);
    assert.equal(await stuck, 504);
    // its worker is replaced
    assert.deepEqual(await Promise.all([post('a'), post('b'), post('c')]), [200, 200, 200]);
  }));

test('a render that ends its worker answers 500, and the next one works', () =>
  withPlugin(`(svg) => { if (svg.includes('stuck')) process.exit(); return svg; }`, { size: 1 }, async (post) => {
    assert.equal(await post('stuck'), 500);
    assert.equal(await post('a'), 200);
  }));

test('renders beyond the queue answer 503', () =>
  withPlugin(STUCK, { timeout: 1000, size: 1, maxWaiting: 1 }, async (post) => {
    const statuses = await Promise.all([post('stuck'), post('stuck'), post('stuck'), post('stuck')]);
    assert.ok(statuses.includes(503), String(statuses));
    assert.ok(statuses.includes(504), String(statuses));
  }));

test('a queued render is dropped when its client leaves', () =>
  withPlugin(STUCK, { timeout: 1000, size: 1, maxWaiting: 1 }, async (post, base) => {
    assert.equal(await post('a'), 200);
    const running = post('stuck');
    await setTimeout(100);
    // fills the queue, then leaves
    const signal = AbortSignal.timeout(200);
    await assert.rejects(fetch(`${base}/svg`, { method: 'POST', body: 'stuck', signal }));
    await setTimeout(100);
    assert.equal(await post('a'), 200);
    assert.equal(await running, 504);
  }));

test('a plugin that fails to load answers 500 instead of waiting', () =>
  withServer(
    async (base) => {
      assert.equal((await fetch(`${base}/svg`, { method: 'POST', body: 'a' })).status, 500);
    },
    { plugins: ['./no-such-plugin.mjs'] },
  ));

test('a request path that is no URL answers 400', () =>
  withServer(async (base) => {
    // fetch would normalize it
    const answer = await new Promise<string>((ok, fail) => {
      const socket = connect(Number(new URL(base).port), '127.0.0.1', () =>
        socket.write('GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'),
      );
      socket.once('data', (data) => ok(String(data)));
      socket.once('error', fail);
    });
    assert.match(answer, /^HTTP\/1.1 400/);
    assert.equal((await fetch(`${base}/`)).status, 200);
  }));
