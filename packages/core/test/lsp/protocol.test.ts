/** Speaks JSON-RPC to the real `yuhwa-lsp` process, the way an editor does. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const node = fileURLToPath(new URL('../../src/lsp/node.ts', import.meta.url));

function start(args: string[] = ['--stdio']) {
  const proc = spawn(process.execPath, [node, ...args], { stdio: 'pipe' });
  let buf = Buffer.alloc(0);
  let id = 0;
  const pending = new Map<number, (m: any) => void>();
  const notes: any[] = [];
  const waiters: [(m: any) => boolean, (m: any) => void][] = [];
  proc.stdout.on('data', (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      const head = buf.indexOf('\r\n\r\n');
      if (head < 0) {
        return;
      }
      const len = Number(/Content-Length: (\d+)/i.exec(buf.subarray(0, head).toString())![1]);
      if (buf.length < head + 4 + len) {
        return;
      }
      const msg = JSON.parse(buf.subarray(head + 4, head + 4 + len).toString());
      buf = buf.subarray(head + 4 + len);
      if (msg.id !== undefined && msg.method) {
        // a request from the server (e.g. diagnostic refresh): answer it
        send({ jsonrpc: '2.0', id: msg.id, result: null });
        notes.push(msg);
        settle(msg);
      } else if (msg.id !== undefined) {
        pending.get(msg.id)?.(msg);
      } else {
        notes.push(msg);
        settle(msg);
      }
    }
  });
  const settle = (msg: any) => {
    for (const [i, [ok, res]] of waiters.entries()) {
      if (ok(msg)) {
        waiters.splice(i, 1);
        res(msg);
        break;
      }
    }
  };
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
        if (seen) {
          return res(seen);
        }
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

const uri = 'file:///tmp/main.yu';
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

test('Markdown documents only get their yuhwa blocks formatted', async () => {
  const s = start();
  await s.request('initialize', { processId: null, rootUri: null, capabilities: {} });
  s.notify('initialized', {});
  const md = 'file:///tmp/page.md';
  const text = '# Doc\n\n```yuhwa\ngroup g {\na [shape: nope]\n}\n```\n';
  s.notify('textDocument/didOpen', { textDocument: { uri: md, languageId: 'markdown', version: 1, text } });
  const f = await s.request('textDocument/formatting', {
    textDocument: { uri: md },
    options: { tabSize: 2, insertSpaces: true },
  });
  assert.equal(f.result.length, 1);
  assert.equal(f.result[0].newText, '  ');
  assert.deepEqual(f.result[0].range.start, { line: 4, character: 0 });
  const c = await s.request('textDocument/completion', {
    textDocument: { uri: md },
    position: { line: 4, character: 0 },
  });
  assert.deepEqual(c.result, []);
  const r = await s.request('yuhwa/formatMarkdown', { text });
  assert.deepEqual(r.result, f.result);
  // no diagnostics for Markdown: the next push is for the .yu file
  s.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'yuhwa', version: 1, text: SRC } });
  assert.equal((await s.next('textDocument/publishDiagnostics')).params.uri, uri);
  assert.equal(await s.stop(), 0);
});

test('yuhwa/shared answers what a file shares: the config defaults and its kit', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'yuhwa-shared-'));
  writeFileSync(join(dir, 'yuhwa.config.json'), JSON.stringify({ settings: { title: 'From config' } }));
  writeFileSync(join(dir, 'yuhwa.kit.yu'), 'def svc(id) {\n  $id\n}\n');
  const s = start();
  await s.request('initialize', { processId: null, rootUri: null, capabilities: {} });
  s.notify('initialized', {});
  const shared = await s.request('yuhwa/shared', { uri: pathToFileURL(join(dir, 'a.yu')).href });
  assert.deepEqual(shared.result, { settings: { title: 'From config' }, kit: join(dir, 'yuhwa.kit.yu') });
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
      const p = spawn(process.execPath, [node, arg]);
      let out = '';
      p.stdout.on('data', (c) => (out += c));
      p.on('exit', () => res(out));
    });
  assert.match(await run('--version'), /^\d+\.\d+\.\d+/);
  assert.match(await run('--help'), /--stdio/);
});

test('watches yuhwa files and rechecks importers when one changes on disk', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'yuhwa-lsp-'));
  const lib = join(dir, 'lib.yu');
  writeFileSync(lib, 'a\n');
  const s = start();
  await s.request('initialize', {
    processId: null,
    rootUri: null,
    capabilities: { workspace: { didChangeWatchedFiles: { dynamicRegistration: true } } },
  });
  s.notify('initialized', {});
  const reg = await s.next('client/registerCapability');
  assert.equal(reg.params.registrations[0].method, 'workspace/didChangeWatchedFiles');
  assert.equal(reg.params.registrations[0].registerOptions.watchers[0].globPattern, '**/*.{yu,yuhwa}');

  const main = pathToFileURL(join(dir, 'main.yu')).href;
  s.notify('textDocument/didOpen', {
    textDocument: { uri: main, languageId: 'yuhwa', version: 1, text: 'import b from "./lib.yu"\n' },
  });
  const before = await s.next('textDocument/publishDiagnostics');
  assert.ok(before.params.diagnostics.length > 0);
  s.notes.length = 0;
  writeFileSync(lib, 'a\nb\n');
  s.notify('workspace/didChangeWatchedFiles', { changes: [{ uri: pathToFileURL(lib).href, type: 2 }] });
  const after = await s.next('textDocument/publishDiagnostics');
  assert.deepEqual(after.params.diagnostics, []);
  assert.equal(await s.stop(), 0);
});

test('a changed yuhwa.config.json loads its plugins', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'yuhwa-lsp-'));
  const s = start();
  await s.request('initialize', {
    processId: null,
    rootUri: pathToFileURL(dir).href,
    capabilities: { workspace: { didChangeWatchedFiles: { dynamicRegistration: true } } },
  });
  s.notify('initialized', {});
  const reg = await s.next('client/registerCapability');
  assert.equal(
    reg.params.registrations[0].registerOptions.watchers[1].globPattern,
    '**/yuhwa.config.{ts,mts,js,mjs,json}',
  );

  const main = pathToFileURL(join(dir, 'main.yu')).href;
  s.notify('textDocument/didOpen', {
    textDocument: { uri: main, languageId: 'yuhwa', version: 1, text: 'badge b {\n  ok\n}\n' },
  });
  const before = await s.next('textDocument/publishDiagnostics');
  assert.ok(before.params.diagnostics.length > 0);
  s.notes.length = 0;
  writeFileSync(
    join(dir, 'badge.mjs'),
    `export default { name: 'badge-plugin', panels: [{ name: 'badge', parse: (body) => body.join(' '),
      measure: () => ({ w: 60, h: 20 }), render: () => '' }] };`,
  );
  const config = join(dir, 'yuhwa.config.json');
  writeFileSync(config, JSON.stringify({ plugins: ['./badge.mjs'] }));
  s.notify('workspace/didChangeWatchedFiles', { changes: [{ uri: pathToFileURL(config).href, type: 1 }] });
  const after = await s.next('textDocument/publishDiagnostics');
  assert.deepEqual(after.params.diagnostics, []);
  assert.equal(await s.stop(), 0);
});

test('a burst of edits is checked once it settles', async () => {
  const s = start();
  await s.request('initialize', { processId: null, rootUri: null, capabilities: {} });
  s.notify('initialized', {});
  s.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'yuhwa', version: 1, text: 'a\n' } });
  for (let v = 2; v < 12; v++) {
    s.notify('textDocument/didChange', {
      textDocument: { uri, version: v },
      contentChanges: [{ range: { start: { line: 0, character: 1 }, end: { line: 0, character: 1 } }, text: 'b' }],
    });
  }
  const d = await s.next('textDocument/publishDiagnostics');
  await new Promise((r) => setTimeout(r, 400));
  const sent = s.notes.filter((n) => n.method === 'textDocument/publishDiagnostics');
  assert.ok(sent.length < 3, `${sent.length} publishes for one burst`);
  assert.deepEqual(d.params.diagnostics, []);
  assert.equal(await s.stop(), 0);
});

test('code actions open a file or a Markdown block in the visual editor', async () => {
  const s = start();
  const init = await s.request('initialize', { processId: null, rootUri: null, capabilities: {} });
  assert.deepEqual(init.result.capabilities.executeCommandProvider, { commands: ['yuhwa.openEditor'] });
  s.notify('initialized', {});
  const yu = 'file:///nowhere/missing/a.yu';
  s.notify('textDocument/didOpen', { textDocument: { uri: yu, languageId: 'yuhwa', version: 1, text: 'a -> b\n' } });
  const md = 'file:///tmp/page.md';
  const text = '# Doc\n\n```yuhwa\na -> b\n```\n\ntext\n\n```yuhwa\nc -> d\n```\n';
  s.notify('textDocument/didOpen', { textDocument: { uri: md, languageId: 'markdown', version: 1, text } });
  const actions = async (uri: string, line: number) =>
    (
      await s.request('textDocument/codeAction', {
        textDocument: { uri },
        range: { start: { line, character: 0 }, end: { line, character: 0 } },
        context: { diagnostics: [] },
      })
    ).result;

  const [file] = await actions(yu, 0);
  assert.deepEqual(file.command.arguments, ['/nowhere/missing/a.yu']);
  const [second] = await actions(md, 9);
  assert.equal(second.command.command, 'yuhwa.openEditor');
  assert.deepEqual(second.command.arguments, ['/tmp/page.md', 1]);
  // outside a block: nothing to open
  assert.deepEqual(await actions(md, 6), []);

  // `yuhwa edit` fails on a missing folder: the client is told why
  const run = await s.request('workspace/executeCommand', {
    command: 'yuhwa.openEditor',
    arguments: file.command.arguments,
  });
  assert.equal(run.error, undefined);
  const shown = await s.next('window/showMessage');
  assert.match(shown.params.message, /no such folder/);
  assert.equal(await s.stop(), 0);
});

test('a client can turn the visual editor action off', async () => {
  const s = start();
  const init = await s.request('initialize', {
    processId: null,
    rootUri: null,
    capabilities: {},
    initializationOptions: { openEditor: false },
  });
  assert.equal(init.result.capabilities.executeCommandProvider, undefined);
  s.notify('initialized', {});
  s.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'yuhwa', version: 1, text: 'a -> b\n' } });
  const r = await s.request('textDocument/codeAction', {
    textDocument: { uri },
    range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
    context: { diagnostics: [] },
  });
  assert.deepEqual(r.result, []);
  assert.equal(await s.stop(), 0);
});
