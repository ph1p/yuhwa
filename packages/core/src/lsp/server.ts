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
import { isMarkdown } from '../markdown.ts';
import { nearestKit } from '../core/path.ts';

export interface ServerOptions {
  /** Source of a file that is not open in the editor, for imports; undefined when missing. */
  readFile?: (path: string) => string | undefined;
  /** Path of a document URI, as imports name it. Default: the URI's path (`file:///a.yu` → `/a.yu`). */
  toPath?: (uri: string) => string;
  /** URI of a path, the reverse of `toPath`. */
  toUri?: (path: string) => string;
  /**
   * Path of the kit a file shares, such as the nearest `yuhwa.kit.yu`; see `ServiceOptions.kit`.
   * Default: the nearest `yuhwa.kit.yu` among the open documents.
   */
  kit?: (file: string | undefined) => string | undefined;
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
    resolve: (path) => docs.get(path) ?? opts.readFile?.(path),
    files: () => [...docs.keys()],
    kit: opts.kit ?? ((file) => nearestKit(file, (path) => docs.has(path))),
  });

  const pages = new Map<string, string>(); // path → text of open Markdown documents
  const text = (uri: string) => docs.get(toPath(uri)) ?? '';
  const isPage = (uri: string) => isMarkdown(toPath(uri));
  const pageText = (uri: string) => pages.get(toPath(uri));
  let pull = false; // the client asks for diagnostics itself
  let refresh = false; // … and can be told to ask again
  let watch = false; // the client watches files for us when asked
  let timer: ReturnType<typeof setTimeout> | undefined;
  const publish = () => {
    timer = undefined;
    if (pull) {
      if (refresh) {
        void connection.languages.diagnostics.refresh().catch(() => {});
      }
      return;
    }
    for (const [path, src] of docs) {
      void connection.sendDiagnostics({ uri: uris.get(path)!, diagnostics: service.diagnostics(src, path) });
    }
  };
  // typing sends a change per key: check once the burst settles, not after every key
  const validate = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    timer = setTimeout(publish, DEBOUNCE_MS);
  };
  // an edit can change what other files import: recheck every open file
  const changed = (uri: string, src: string | undefined) => {
    const path = toPath(uri);
    if (isMarkdown(path)) {
      return void (src === undefined ? pages.delete(path) : pages.set(path, src));
    }
    if (src === undefined) {
      docs.delete(path);
      uris.delete(path);
      if (!pull) {
        void connection.sendDiagnostics({ uri, diagnostics: [] });
      }
    } else {
      docs.set(path, src);
      uris.set(path, uri);
    }
    service.invalidate();
    validate();
  };

  connection.onInitialize(({ capabilities }) => {
    pull = !!capabilities.textDocument?.diagnostic;
    refresh = !!capabilities.workspace?.diagnostics?.refreshSupport;
    watch = !!capabilities.workspace?.didChangeWatchedFiles?.dynamicRegistration;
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
    if (watch) {
      void connection.client
        .register(DidChangeWatchedFilesNotification.type, { watchers: [{ globPattern: '**/*.{yu,yuhwa}' }] })
        .catch(() => {});
    }
  });
  connection.onDidOpenTextDocument((params) => changed(params.textDocument.uri, params.textDocument.text));
  connection.onDidChangeTextDocument((params) => {
    if (!params.contentChanges.length) {
      return;
    }
    changed(
      params.textDocument.uri,
      params.contentChanges.reduce(
        (current, change) => applyChange(current, change),
        pageText(params.textDocument.uri) ?? text(params.textDocument.uri),
      ),
    );
  });
  connection.onDidCloseTextDocument((params) => changed(params.textDocument.uri, undefined));
  // a file on disk changed that some open document may import
  connection.onDidChangeWatchedFiles(() => {
    service.invalidate();
    validate();
  });
  // no settings yet; answer so clients that send them do not log errors
  connection.onDidChangeConfiguration(() => {});

  // a Markdown page only gets its yuhwa blocks formatted; every other request answers `none`
  type Req = { textDocument: { uri: string } };
  const yu =
    <P extends Req, R>(none: R, handle: (params: P, src: string, path: string) => R) =>
    (params: P): R => {
      const uri = params.textDocument.uri;
      return isPage(uri) ? none : handle(params, text(uri), toPath(uri));
    };

  connection.languages.diagnostics.on(
    yu({ kind: 'full' as const, items: [] }, (_, src, path) => ({
      kind: 'full' as const,
      items: service.diagnostics(src, path),
    })),
  );
  connection.onDocumentFormatting((params) =>
    isPage(params.textDocument.uri)
      ? service.formatPage(pageText(params.textDocument.uri) ?? '')
      : service.format(text(params.textDocument.uri)),
  );
  connection.onRequest('yuhwa/formatMarkdown', (params: { text: string }) => service.formatPage(params.text));
  connection.onDocumentOnTypeFormatting(yu([], (params, src) => service.onType(src, params.position, params.ch)));

  connection.onCompletion(yu([], (params, src, path) => service.completion(src, params.position, path)));
  connection.onHover(yu(null, (params, src, path) => service.hover(src, params.position, path)));
  connection.onDefinition(
    yu(null, (params, src, path) => {
      const target = service.definition(src, params.position, path);
      return (
        target && {
          uri: target.file ? (uris.get(target.file) ?? toUri(target.file)) : params.textDocument.uri,
          range: target.range,
        }
      );
    }),
  );
  connection.onReferences(
    yu([], (params, src, path) =>
      service
        .references(src, params.position, path, params.context.includeDeclaration)
        .map((range) => ({ uri: params.textDocument.uri, range })),
    ),
  );
  connection.onDocumentHighlight(yu([], (params, src, path) => service.highlights(src, params.position, path)));
  connection.onDocumentSymbol(yu([], (_, src, path) => service.symbols(src, path)));
  connection.languages.semanticTokens.on(yu({ data: [] }, (_, src, path) => service.semanticTokens(src, path)));
  connection.onFoldingRanges(yu([], (_, src, path) => service.folding(src, path)));
  connection.onPrepareRename(
    yu(null, (params, src, path) => {
      const result = service.prepareRename(src, params.position, path);
      if ('error' in result) {
        throw new ResponseError(REQUEST_FAILED, result.error);
      }
      return result;
    }),
  );
  connection.onRenameRequest(
    yu(null, (params, src, path) => {
      const result = service.rename(src, params.position, params.newName, path);
      if ('error' in result) {
        throw new ResponseError(REQUEST_FAILED, result.error);
      }
      return { changes: { [params.textDocument.uri]: result } };
    }),
  );
  connection.onCodeAction(
    yu([], (params, src) =>
      service.fixes(src, params.context.diagnostics as Diagnostic[]).map((fix) => ({
        title: fix.title,
        kind: 'quickfix' as const,
        diagnostics: [fix.diagnostic],
        isPreferred: true,
        edit: { changes: { [params.textDocument.uri]: fix.edits } },
      })),
    ),
  );

  connection.listen();
  return service;
}
