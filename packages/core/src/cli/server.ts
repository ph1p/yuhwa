/**
 * HTTP render service. Any tool that can show an image URL can show a diagram:
 *
 *   GET  /svg?src=<urlencoded source>[&theme=midnight]
 *   GET  /svg/<base64url source>[.svg]
 *   GET  /yuhwa/svg/<deflate + base64url source>   (Kroki-compatible)
 *   GET  /view?src=…, /view/<base64url>, /yuhwa/view/<deflate + base64url>
 *                        the same as a page with pan and zoom
 *   POST /svg            body: source (yuhwa, Mermaid or JSON)
 *   POST /check          body: source → { ok, format, nodes, edges, groups, panels, diagnostics }
 *   GET  /llms.txt       language reference for AI tools
 *
 * Output is deterministic, so GET responses are cacheable forever. Renders run
 * in worker threads under a time limit (render-pool.ts).
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import { inflateSync, inflateRawSync, deflateSync } from 'node:zlib';
import { guide } from '../core/guide.ts';
import { DOCS_URL } from '../files.ts';
import { viewerPage } from './view.ts';
import { type PoolOptions, type Rendered, type RenderRequest, failure, RenderPool } from './render-pool.ts';
import { passes } from './report.ts';

const MAX_BODY = 1 << 20;

export function encodeSource(source: string): string {
  return deflateSync(Buffer.from(source, 'utf8'), { level: 9 }).toString('base64url');
}

/** the hosted viewer: a static page that decodes the hash, so it needs no server */
export const VIEWER: string = `${DOCS_URL}view/`;

/** a link to a page that pans and zooms `source`: your `yuhwa serve` at `base`, else the hosted viewer */
export function viewUrl(source: string, base?: string): string {
  const encoded = encodeSource(source);
  return base ? `${base.replace(/\/$/, '')}/yuhwa/view/${encoded}` : `${VIEWER}#z=${encoded}`;
}

export function decodeSource(encoded: string, compressed: boolean): string {
  const bytes = Buffer.from(encoded.replace(/\.svg$/, ''), 'base64url');
  if (!compressed) {
    return bytes.toString('utf8');
  }
  // a tiny URL may inflate to gigabytes: stop at the body limit
  const limit = { maxOutputLength: MAX_BODY };
  let lastError: unknown;
  // zlib-wrapped first, then raw deflate
  for (const inflate of [inflateSync, inflateRawSync]) {
    try {
      return inflate(bytes, limit).toString('utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') {
        throw failure(413, 'source too large');
      }
      lastError = error;
    }
  }
  throw lastError;
}

/** header values must be Latin-1 without controls: keep printable ASCII, write the rest as `\u` escapes */
export function headerSafe(text: string): string {
  return text.replace(/[^\x20-\x7e]/g, (char) =>
    char === '\n' ? ' ' : `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

const escHtml = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

export function readBody(req: IncomingMessage, max: number = MAX_BODY): Promise<string> {
  return new Promise((ok, fail) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size <= max) {
        chunks.push(chunk);
      }
    });
    // drain the rest before answering: a reply mid-upload makes Node reset the socket
    req.on('end', () =>
      size > max ? fail(failure(413, 'body too large')) : ok(Buffer.concat(chunks).toString('utf8')),
    );
    req.on('error', fail);
  });
}

/** form bodies (`source=...`) and JSON wrappers ({"source": "..."}) are unwrapped; anything else is the source */
function unwrap(body: string, type = ''): string {
  // curl --data sends this type by default, so only unwrap a real `source=` field
  if (type.includes('application/x-www-form-urlencoded') && body.startsWith('source=')) {
    return new URLSearchParams(body).get('source') ?? '';
  }
  if (type.includes('application/json')) {
    try {
      const json = JSON.parse(body);
      if (typeof json?.source === 'string') {
        return json.source;
      }
      if (json?.diagram_source) {
        return String(json.diagram_source);
      } // Kroki POST
    } catch {
      /* fall through: let the parser report it */
    }
  }
  return body;
}

const HOME = (origin: string) => `<!doctype html><meta charset="utf-8"><title>yuhwa render service</title>
<style>body{font:15px/1.5 system-ui;max-width:720px;margin:40px auto;padding:0 16px}code,pre{background:#f3f1ec;padding:2px 4px;border-radius:4px}pre{padding:12px;overflow:auto}</style>
<h1>yuhwa render service</h1>
<p>Embed a diagram anywhere an image URL works:</p>
<pre>&lt;img src="${origin}/svg?src=a%20-%3E%20b%20-%3E%20c"&gt;
![diagram](${origin}/svg/YSAtPiBiIC0-IGM.svg)</pre>
<ul>
<li><code>GET /svg?src=…&amp;theme=…</code> URL-encoded source</li>
<li><code>GET /svg/&lt;base64url&gt;</code> base64url source</li>
<li><code>GET /yuhwa/svg/&lt;deflate+base64url&gt;</code> Kroki-compatible; <code>yuhwa url file.yu</code> prints one</li>
<li><code>GET /view?src=…</code>, <code>/view/&lt;base64url&gt;</code>, <code>/yuhwa/view/&lt;deflate+base64url&gt;</code> the same diagram as a page you can pan and zoom; <code>yuhwa url --view --base …</code> prints one</li>
<li><code>POST /svg</code> source as body</li>
<li><code>POST /check</code> JSON diagnostics</li>
<li><code>GET /llms.txt</code> language reference for AI tools</li>
</ul>
<p>Input may be yuhwa, a Mermaid flowchart or JSON.</p>
<p><img src="/svg?src=${encodeURIComponent('user "You" [shape: circle, color: purple] -> svc "yuhwa" [blue] -> svg "SVG" [green]: render')}" alt="example"></p>`;

type Render = (request: RenderRequest) => Promise<Rendered>;

export async function handler(render: Render, req: IncomingMessage, res: ServerResponse): Promise<void> {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', 'content-type');
  if (req.method === 'OPTIONS') {
    return void res.writeHead(204).end();
  }

  const sendJson = (status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body, null, 2));
  };
  const fail = (status: number, message: string) => sendJson(status, { error: message });

  const url = URL.parse(req.url ?? '/', 'http://localhost');
  // `GET //` has no host to read
  if (!url) {
    return fail(400, 'cannot read the URL');
  }
  const path = url.pathname;
  const theme = url.searchParams.get('theme') ?? undefined;

  const sendSvg = async (source: string, cache: boolean) => {
    const result = await render({ source, theme });
    const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error');
    res.setHeader('content-type', 'image/svg+xml; charset=utf-8');
    // opened directly, an SVG is a document on this origin: it may style itself, never run script
    res.setHeader('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:");
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('x-yuhwa-format', result.format);
    if (errors.length) {
      res.setHeader(
        'x-yuhwa-errors',
        headerSafe(
          errors
            .map((diagnostic) => `${diagnostic.line}: ${diagnostic.message}`)
            .join(' | ')
            .slice(0, 2000),
        ),
      );
    }
    if (cache && !errors.length) {
      res.setHeader('cache-control', 'public, max-age=31536000, immutable');
    }
    res.end(result.svg);
  };
  const sendView = async (source: string) => {
    const result = await render({ source, theme });
    const nonce = randomBytes(16).toString('base64');
    res.setHeader('content-type', 'text/html; charset=utf-8');
    // the page's one script carries the nonce; the SVG inside it can run nothing
    res.setHeader(
      'content-security-policy',
      `default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'nonce-${nonce}'`,
    );
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('x-yuhwa-format', result.format);
    res.end(
      viewerPage(result.svg, {
        title: result.title ?? 'yuhwa diagram',
        nonce,
        background: result.background,
      }),
    );
  };
  try {
    if (req.method === 'GET') {
      if (path === '/') {
        return void res
          .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
          .end(HOME(escHtml(`http://${req.headers.host ?? 'localhost'}`)));
      }
      if (path === '/llms.txt' || path === '/guide') {
        return void res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end(guide());
      }
      if (path === '/health') {
        return sendJson(200, { ok: true });
      }
      if (path === '/svg' || path === '/svg.svg') {
        const src = url.searchParams.get('src');
        return src === null ? fail(400, 'missing ?src=') : await sendSvg(src, true);
      }
      let match = path.match(/^\/svg\/([\w-]+(?:\.svg)?)$/);
      if (match) {
        return await sendSvg(decodeSource(match[1], false), true);
      }
      match = path.match(/^\/yuhwa\/svg\/([\w-]+)$/);
      if (match) {
        return await sendSvg(decodeSource(match[1], true), true);
      }
      if (path === '/view') {
        const src = url.searchParams.get('src');
        return src === null ? fail(400, 'missing ?src=') : await sendView(src);
      }
      match = path.match(/^\/view\/([\w-]+)$/);
      if (match) {
        return await sendView(decodeSource(match[1], false));
      }
      match = path.match(/^\/yuhwa\/view\/([\w-]+)$/);
      if (match) {
        return await sendView(decodeSource(match[1], true));
      }
    }
    if (req.method === 'POST' && ['/svg', '/yuhwa/svg', '/check', '/'].includes(path)) {
      const source = unwrap(await readBody(req), req.headers['content-type']);
      if (path !== '/check') {
        return await sendSvg(source, false);
      }
      const result = await render({ source, theme });
      return sendJson(200, {
        ok: passes(result.diagnostics),
        format: result.format,
        ...result.stats,
        diagnostics: result.diagnostics,
      });
    }
    fail(404, `not found: ${req.method} ${path} (see GET /)`);
  } catch (error) {
    // whatever went wrong must answer the request, not end the process
    if (res.headersSent) {
      res.end();
    } else {
      fail((error as { status?: number }).status ?? 400, (error as Error).message);
    }
  }
}

export function serve(port: number, host: string, options: PoolOptions = {}): Server {
  const pool = new RenderPool(options);
  const server = createServer((req, res) => {
    const gone = new AbortController();
    res.on('close', () => gone.abort());
    void handler((request) => pool.render(request, gone.signal), req, res);
  });
  server.on('close', () => pool.close());
  server.on('error', (error: NodeJS.ErrnoException) => {
    process.stderr.write(
      `yuhwa: ${error.code === 'EADDRINUSE' ? `port ${port} is in use, try --port ${port + 1}` : error.message}\n`,
    );
    process.exitCode = 1;
  });
  server.listen(port, host, () => {
    process.stderr.write(`yuhwa render service on http://${host}:${port}/\nctrl+c to stop\n`);
  });
  return server;
}
