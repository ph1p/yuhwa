/**
 * A small LSP client for a server running in a Web Worker (see `./browser`).
 * Plain JSON-RPC over postMessage, no dependencies: enough for an editor
 * widget that wants diagnostics, completion, hover and rename.
 */
export type {
  CompletionItem,
  CodeAction,
  Diagnostic,
  Hover,
  Location,
  Position,
  Range,
  TextEdit,
  WorkspaceEdit,
} from 'vscode-languageserver-types';

/** what the server answered to `initialize` */
export interface InitializeResult {
  capabilities: Record<string, unknown>;
  serverInfo?: { name: string; version?: string };
}

type Handler = (params: any) => void;

interface Pending {
  resolve: (value: any) => void;
  reject: (error: Error) => void;
}

export class LspClient {
  private worker: Worker;
  private id = 0;
  private pending = new Map<number, Pending>();
  private handlers = new Map<string, Set<Handler>>();
  private versions = new Map<string, number>();

  constructor(worker: Worker) {
    this.worker = worker;
    worker.addEventListener('message', (event) => this.receive(event.data));
  }

  private receive(msg: any) {
    if (!msg || typeof msg !== 'object') {
      return;
    }
    if ('id' in msg && !('method' in msg)) {
      const call = this.pending.get(msg.id);
      if (!call) {
        return;
      }
      this.pending.delete(msg.id);
      if (msg.error) {
        call.reject(new Error(msg.error.message));
      } else {
        call.resolve(msg.result);
      }
    } else if ('method' in msg) {
      if ('id' in msg) {
        // server → client requests (configuration, …): answer with nothing
        this.worker.postMessage({ jsonrpc: '2.0', id: msg.id, result: null });
      }
      for (const handler of this.handlers.get(msg.method) ?? []) {
        handler(msg.params);
      }
    }
  }

  request<T = any>(method: string, params?: unknown): Promise<T> {
    const id = ++this.id;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ jsonrpc: '2.0', id, method, params });
    });
  }

  notify(method: string, params?: unknown): void {
    this.worker.postMessage({ jsonrpc: '2.0', method, params });
  }

  /** Listen to a server notification, e.g. `textDocument/publishDiagnostics`. Returns an unsubscribe. */
  on(method: string, handler: Handler): () => void {
    let set = this.handlers.get(method);
    if (!set) {
      this.handlers.set(method, (set = new Set()));
    }
    set.add(handler);
    return () => set.delete(handler);
  }

  async initialize(): Promise<InitializeResult> {
    const result = await this.request<InitializeResult>('initialize', {
      processId: null,
      rootUri: null,
      capabilities: {},
    });
    this.notify('initialized', {});
    return result;
  }

  open(uri: string, text: string): void {
    this.versions.set(uri, 1);
    this.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'yuhwa', version: 1, text } });
  }

  change(uri: string, text: string): void {
    if (!this.versions.has(uri)) {
      return this.open(uri, text);
    }
    const version = this.versions.get(uri)! + 1;
    this.versions.set(uri, version);
    this.notify('textDocument/didChange', { textDocument: { uri, version }, contentChanges: [{ text }] });
  }

  close(uri: string): void {
    if (!this.versions.delete(uri)) {
      return;
    }
    this.notify('textDocument/didClose', { textDocument: { uri } });
  }

  dispose(): void {
    this.worker.terminate();
    for (const call of this.pending.values()) {
      call.reject(new Error('client disposed'));
    }
    this.pending.clear();
  }
}
