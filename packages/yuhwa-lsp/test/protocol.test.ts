/** Speaks JSON-RPC to the real `yuhwa-lsp` process, the way an editor does. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const node = fileURLToPath(new URL('../src/node.ts', import.meta.url));

function start(args: string[] = ['--stdio']) {
  const proc = spawn(process.execPath, ['--conditions=yuhwa-source', node, ...args], { stdio: 'pipe' });
  let buf = Buffer.alloc(0);
  let id = 0;
  const pending = new Map<number, (m: any) => void>();
  const notes: any[] = [];
  const waiters: [(m: any) => boolean, (m: any) => void][] = [];
  proc.stdout.on('data', (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      const head = buf.indexOf('\r\n\r\n');
      if (head < 0) return;
      const len = Number(/Content-Length: (\d+)/i.exec(buf.subarray(0, head).toString())![1]);
      if (buf.length < head + 4 + len) return;
      const msg = JSON.parse(buf.subarray(head + 4, head + 4 + len).toString());
      buf = buf.subarray(head + 4 + len);
      if (msg.id !== undefined && msg.method) {
        // a request from the server (e.g. diagnostic refresh): answer it
        send({ jsonrpc: '2.0', id: msg.id, result: null });
        notes.push(msg);
      } else if (msg.id !== undefined) pending.get(msg.id)?.(msg);
      else {
        notes.push(msg);
        for (const [i, [ok, res]] of waiters.entries())
          if (ok(msg)) {
            waiters.splice(i, 1);
            res(msg);
            break;
          }
      }
    }
  });
  const send = (m: unknown) => {
    const s = JSON.stringify(m);
    proc.stdin.write(`Content-Length: ${Buffer.byteLength(s)}\r\n\r\n${s}`);
  };
  return {
    proc,
    notes,
    request: (method: string, params?: unknown) =>
      new Promise<any>((res) => {
        pending.set(++id, res);
        send({ jsonrpc: '2.0', id, method, params });
      }),
    notify: (method: string, params?: unknown) => send({ jsonrpc: '2.0', method, params }),
    next: (method: string) =>
      new Promise<any>((res) => {
        const seen = notes.find((n) => n.method === method);
        if (seen) return res(seen);
        waiters.push([(m) => m.method === method, res]);
      }),
    async stop() {
      const r = await this.request('shutdown');
      assert.equal(r.error, undefined);
      const exited = new Promise<number | null>((res) => proc.on('exit', res));
      this.notify('exit');
      return exited;
    },
  };
}

const uri = 'file:///tmp/main.yuhwa';
const SRC = 'group g {\n      a "A" [shape: nope]\n}\n';

test('push diagnostics, incremental sync and formatting over stdio', async () => {
  const s = start();
  const init = await s.request('initialize', { processId: null, rootUri: null, capabilities: {} });
  const caps = init.result.capabilities;
  assert.equal(caps.positionEncoding, 'utf-16');
  assert.deepEqual(caps.textDocumentSync, { openClose: true, change: 2 });
  assert.equal(caps.documentFormattingProvider, true);
  assert.equal(caps.diagnosticProvider, undefined);
  s.notify('initialized', {});
  s.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'yuhwa', version: 1, text: SRC } });
  const d = await s.next('textDocument/publishDiagnostics');
  assert.ok(d.params.diagnostics.some((x: any) => x.message.includes('nope')));

  // fix the shape with a range edit
  const line = SRC.split('\n')[1];
  const at = line.indexOf('nope');
  s.notify('textDocument/didChange', {
    textDocument: { uri, version: 2 },
    contentChanges: [
      { range: { start: { line: 1, character: at }, end: { line: 1, character: at + 4 } }, text: 'box' },
    ],
  });
  const f = await s.request('textDocument/formatting', {
    textDocument: { uri },
    options: { tabSize: 2, insertSpaces: true },
  });
  assert.equal(f.result.length, 1);
  assert.equal(f.result[0].newText, '');
  assert.deepEqual(f.result[0].range.start, { line: 1, character: 2 });
  const hover = await s.request('textDocument/hover', { textDocument: { uri }, position: { line: 1, character: 7 } });
  assert.match(JSON.stringify(hover.result), /node/);
  // unknown requests fail softly, the server lives on
  const unknown = await s.request('yuhwa/nothing', {});
  assert.ok(unknown.error);
  s.notify('workspace/didChangeConfiguration', { settings: {} });
  assert.equal(await s.stop(), 0);
});

test('pull diagnostics when the client asks for them', async () => {
  const s = start([]); // no transport flag: stdio by default
  const init = await s.request('initialize', {
    processId: null,
    rootUri: null,
    capabilities: { textDocument: { diagnostic: {} }, workspace: { diagnostics: { refreshSupport: true } } },
  });
  assert.deepEqual(init.result.capabilities.diagnosticProvider, {
    interFileDependencies: true,
    workspaceDiagnostics: false,
  });
  s.notify('initialized', {});
  s.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'yuhwa', version: 1, text: SRC } });
  const r = await s.request('textDocument/diagnostic', { textDocument: { uri } });
  assert.equal(r.result.kind, 'full');
  assert.ok(r.result.items.some((x: any) => x.message.includes('nope')));
  assert.equal(await s.stop(), 0);
  // never pushed as well
  assert.ok(!s.notes.some((n) => n.method === 'textDocument/publishDiagnostics'));
});

test('--version and --help', async () => {
  const run = (arg: string) =>
    new Promise<string>((res) => {
      const p = spawn(process.execPath, ['--conditions=yuhwa-source', node, arg]);
      let out = '';
      p.stdout.on('data', (c) => (out += c));
      p.on('exit', () => res(out));
    });
  assert.match(await run('--version'), /^\d+\.\d+\.\d+/);
  assert.match(await run('--help'), /--stdio/);
});
