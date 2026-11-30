/**
 * Wires the language service to an LSP connection. The connection decides the
 * transport (stdio in Node, postMessage in a Worker); this file only speaks
 * the protocol. Documents sync by edits (or in full, as the client likes).
 *
 * Diagnostics are pulled (`textDocument/diagnostic`) by clients that can, and
 * pushed (`publishDiagnostics`) to the rest, never both.
 *
 * Markdown documents (`.md`, `.mdx`, `.markdown`) only get formatting: the
 * diagram blocks in them are formatted like `.yu` files. Every other feature
 * sees them as empty. `yuhwa/formatMarkdown` formats a page sent as text.
 */
import {
  DidChangeWatchedFilesNotification,
  ResponseError,
  type Connection,
  type Diagnostic,
} from 'vscode-languageserver';
import { YuhwaService, SEMANTIC_LEGEND } from './service.ts';
import { applyChange } from './format.ts';
import { isMarkdown } from '../cli/blocks.ts';

export interface ServerOptions {
  /** Source of a file that is not open in the editor, for imports; undefined when missing. */
  readFile?: (path: string) => string | undefined;
  /** Path of a document URI, as imports name it. Default: the URI's path (`file:///a.yu` → `/a.yu`). */
  toPath?: (uri: string) => string;
  /** URI of a path, the reverse of `toPath`. */
  toUri?: (path: string) => string;
}

const REQUEST_FAILED = -32803;
const DEBOUNCE_MS = 150;

const defaultToPath = (uri: string) => {
  try {
    return decodeURIComponent(new URL(uri).pathname);
  } catch {
    return uri;
  }
};
const defaultToUri = (path: string) => 'file://' + encodeURI(path.startsWith('/') ? path : '/' + path);

/** Serve yuhwa on a connection and start listening. */
export function startServer(connection: Connection, opts: ServerOptions = {}): YuhwaService {
  const toPath = opts.toPath ?? defaultToPath;
  const toUri = opts.toUri ?? defaultToUri;
  const docs = new Map<string, string>(); // path → text of open documents
  const uris = new Map<string, string>(); // path → uri
  const service = new YuhwaService({
    resolve: (p) => docs.get(p) ?? opts.readFile?.(p),
    files: () => [...docs.keys()],
  });

  const pages = new Map<string, string>(); // path → text of open Markdown documents
  const text = (uri: string) => docs.get(toPath(uri)) ?? '';
  const isPage = (uri: string) => isMarkdown(toPath(uri));
  const pageText = (uri: string) => pages.get(toPath(uri));
  let pull = false; // the client asks for diagnostics itself
  let refresh = false; // … and can be told to ask again
  let watch = false; // the client watches files for us when asked
  const publish = () => {
    timer = undefined;
    if (pull) {
      if (refresh) void connection.languages.diagnostics.refresh().catch(() => {});
      return;
    }
    for (const [path, src] of docs)
      void connection.sendDiagnostics({ uri: uris.get(path)!, diagnostics: service.diagnostics(src, path) });
  };
  // typing sends a change per key: check once the burst settles, not after every key
  let timer: ReturnType<typeof setTimeout> | undefined;
  const validate = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(publish, DEBOUNCE_MS);
  };
  // an edit can change what other files import: recheck every open file
  const changed = (uri: string, src: string | undefined) => {
    const path = toPath(uri);
    if (isMarkdown(path)) return void (src === undefined ? pages.delete(path) : pages.set(path, src));
    if (src === undefined) {
      docs.delete(path);
      uris.delete(path);
      if (!pull) void connection.sendDiagnostics({ uri, diagnostics: [] });
    } else {
      docs.set(path, src);
      uris.set(path, uri);
    }
    service.invalidate();
    validate();
  };

  connection.onInitialize(({ capabilities: c }) => {
    pull = !!c.textDocument?.diagnostic;
    refresh = !!c.workspace?.diagnostics?.refreshSupport;
    watch = !!c.workspace?.didChangeWatchedFiles?.dynamicRegistration;
    return {
      capabilities: {
        // JS strings count UTF-16 code units, the protocol's default
        positionEncoding: 'utf-16',
        textDocumentSync: { openClose: true, change: 2 }, // incremental
        completionProvider: { triggerCharacters: ['.', '[', ':', ',', '"', '/', ' ', '>'] },
        hoverProvider: true,
        definitionProvider: true,
        referencesProvider: true,
        documentHighlightProvider: true,
        documentSymbolProvider: true,
        renameProvider: { prepareProvider: true },
        foldingRangeProvider: true,
        semanticTokensProvider: { legend: SEMANTIC_LEGEND, full: true },
        codeActionProvider: { codeActionKinds: ['quickfix'] },
        documentFormattingProvider: true,
        documentOnTypeFormattingProvider: { firstTriggerCharacter: '\n', moreTriggerCharacter: ['}'] },
        ...(pull && { diagnosticProvider: { interFileDependencies: true, workspaceDiagnostics: false } }),
      },
      serverInfo: { name: 'yuhwa-lsp' },
    };
  });

  // imports read files that are not open: ask the client to report their changes
  connection.onInitialized(() => {
    if (watch)
      void connection.client
        .register(DidChangeWatchedFilesNotification.type, { watchers: [{ globPattern: '**/*.{yu,yuhwa}' }] })
        .catch(() => {});
  });
  connection.onDidOpenTextDocument((p) => changed(p.textDocument.uri, p.textDocument.text));
  connection.onDidChangeTextDocument((p) => {
    if (!p.contentChanges.length) return;
    changed(
      p.textDocument.uri,
      p.contentChanges.reduce((t, ch) => applyChange(t, ch), pageText(p.textDocument.uri) ?? text(p.textDocument.uri)),
    );
  });
  connection.onDidCloseTextDocument((p) => changed(p.textDocument.uri, undefined));
  // a file on disk changed that some open document may import
  connection.onDidChangeWatchedFiles(() => {
    service.invalidate();
    validate();
  });
  // no settings yet; answer so clients that send them do not log errors
  connection.onDidChangeConfiguration(() => {});

  connection.languages.diagnostics.on((p) => ({
    kind: 'full',
    items: isPage(p.textDocument.uri) ? [] : service.diagnostics(text(p.textDocument.uri), toPath(p.textDocument.uri)),
  }));
  connection.onDocumentFormatting((p) =>
    isPage(p.textDocument.uri)
      ? service.formatPage(pageText(p.textDocument.uri) ?? '')
      : service.format(text(p.textDocument.uri)),
  );
  connection.onRequest('yuhwa/formatMarkdown', (p: { text: string }) => service.formatPage(p.text));
  connection.onDocumentOnTypeFormatting((p) =>
    isPage(p.textDocument.uri) ? [] : service.onType(text(p.textDocument.uri), p.position, p.ch),
  );

  connection.onCompletion((p) =>
    isPage(p.textDocument.uri)
      ? []
      : service.completion(text(p.textDocument.uri), p.position, toPath(p.textDocument.uri)),
  );
  connection.onHover((p) => service.hover(text(p.textDocument.uri), p.position, toPath(p.textDocument.uri)));
  connection.onDefinition((p) => {
    const t = service.definition(text(p.textDocument.uri), p.position, toPath(p.textDocument.uri));
    return t && { uri: t.file ? (uris.get(t.file) ?? toUri(t.file)) : p.textDocument.uri, range: t.range };
  });
  connection.onReferences((p) =>
    service
      .references(text(p.textDocument.uri), p.position, toPath(p.textDocument.uri), p.context.includeDeclaration)
      .map((range) => ({ uri: p.textDocument.uri, range })),
  );
  connection.onDocumentHighlight((p) =>
    service.highlights(text(p.textDocument.uri), p.position, toPath(p.textDocument.uri)),
  );
  connection.onDocumentSymbol((p) => service.symbols(text(p.textDocument.uri), toPath(p.textDocument.uri)));
  connection.languages.semanticTokens.on((p) =>
    service.semanticTokens(text(p.textDocument.uri), toPath(p.textDocument.uri)),
  );
  connection.onFoldingRanges((p) => service.folding(text(p.textDocument.uri), toPath(p.textDocument.uri)));
  connection.onPrepareRename((p) => {
    if (isPage(p.textDocument.uri)) return null;
    const r = service.prepareRename(text(p.textDocument.uri), p.position, toPath(p.textDocument.uri));
    if ('error' in r) throw new ResponseError(REQUEST_FAILED, r.error);
    return r;
  });
  connection.onRenameRequest((p) => {
    const r = service.rename(text(p.textDocument.uri), p.position, p.newName, toPath(p.textDocument.uri));
    if ('error' in r) throw new ResponseError(REQUEST_FAILED, r.error);
    return { changes: { [p.textDocument.uri]: r } };
  });
  connection.onCodeAction((p) =>
    isPage(p.textDocument.uri)
      ? []
      : service.fixes(text(p.textDocument.uri), p.context.diagnostics as Diagnostic[]).map((f) => ({
          title: f.title,
          kind: 'quickfix',
          diagnostics: [f.diagnostic],
          isPreferred: true,
          edit: { changes: { [p.textDocument.uri]: f.edits } },
        })),
  );

  connection.listen();
  return service;
}
