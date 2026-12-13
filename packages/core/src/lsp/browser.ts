/**
 * Run the server inside a Web Worker:
 *
 *   // yuhwa.worker.ts
 *   import { startWorkerServer } from 'yuhwa/lsp/browser';
 *   startWorkerServer();
 *
 * and talk to it from the page with `yuhwa/lsp/client`.
 */
import { BrowserMessageReader, BrowserMessageWriter, createConnection } from 'vscode-languageserver/browser';
import { startServer } from './server.ts';
import type { ServerOptions } from './options.ts';
import type { YuhwaService } from './service.ts';

export function startWorkerServer(opts: ServerOptions = {}): YuhwaService {
  const scope = self as unknown as ConstructorParameters<typeof BrowserMessageReader>[0];
  return startServer(createConnection(new BrowserMessageReader(scope), new BrowserMessageWriter(scope)), opts);
}
