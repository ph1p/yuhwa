import { posix } from 'node:path';
import * as vscode from 'vscode';
import { fetchImports, isYuhwaPath, KIT_FILE } from 'yuhwa/browser';

const viewType = 'yuhwa.visualEditor';
const decoder = new TextDecoder();
const normalize = (text: string) => text.replace(/\r\n/g, '\n');

function inFolder(uri: vscode.Uri, folder: vscode.Uri): boolean {
  const relative = posix.relative(folder.path, uri.path);
  return relative !== '..' && !relative.startsWith('../');
}

async function readProject(document: vscode.TextDocument, name: string, source: string) {
  const directory = vscode.Uri.joinPath(document.uri, '..');
  const root = vscode.workspace.getWorkspaceFolder(document.uri)?.uri ?? directory;
  const read = async (path: string) => {
    if (!isYuhwaPath(path) || path.startsWith('/') || /^[a-z][a-z\d+.-]*:/i.test(path)) {
      throw new Error('Expected a relative diagram path');
    }
    const uri = vscode.Uri.joinPath(directory, path);
    if (!inFolder(uri, root)) {
      throw new Error('Diagram is outside the workspace');
    }
    const open = vscode.workspace.textDocuments.find((doc) => doc.uri.toString() === uri.toString());
    return normalize(open?.getText() ?? decoder.decode(await vscode.workspace.fs.readFile(uri)));
  };
  const files = await fetchImports(source, name, read);
  let kit: string | undefined;
  for (let folder = directory; inFolder(folder, root); folder = vscode.Uri.joinPath(folder, '..')) {
    const path = posix.relative(directory.path, vscode.Uri.joinPath(folder, KIT_FILE).path);
    if (path === name) {
      break;
    }
    try {
      files[path] = await read(path);
      Object.assign(files, await fetchImports(files[path], path, read));
      kit = path;
      break;
    } catch {
      if (folder.path === root.path) {
        break;
      }
    }
  }
  delete files[name];
  const imports = new Map(Object.keys(files).map((path) => [path, vscode.Uri.joinPath(directory, path)]));
  return { files, kit, imports };
}

function webviewHtml(html: string, webview: vscode.Webview, directory: vscode.Uri): string {
  const csp = [
    "default-src 'none'",
    `script-src ${webview.cspSource}`,
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `img-src ${webview.cspSource} data: blob:`,
    'worker-src blob:',
  ].join('; ');
  return html
    .replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="${csp}">`)
    .replace(/(src|href)="\.\/(assets\/[^"]+)"/g, (_match, attr: string, path: string) => {
      return `${attr}="${webview.asWebviewUri(vscode.Uri.joinPath(directory, path))}"`;
    })
    .replaceAll('href="../"', 'href="https://ph1p.github.io/yuhwa/"');
}

/** Apply the changed span so other editors for the document keep their cursor and undo history. */
async function applySource(document: vscode.TextDocument, source: string): Promise<boolean> {
  const before = document.getText();
  const after = document.eol === vscode.EndOfLine.CRLF ? source.replace(/\n/g, '\r\n') : source;
  if (before === after) {
    return true;
  }
  let start = 0;
  while (start < Math.min(before.length, after.length) && before[start] === after[start]) {
    start++;
  }
  let end = before.length;
  let nextEnd = after.length;
  while (end > start && nextEnd > start && before[end - 1] === after[nextEnd - 1]) {
    end--;
    nextEnd--;
  }
  // VS Code positions cannot address the middle of a CRLF.
  if (before[start - 1] === '\r' && before[start] === '\n') {
    start--;
  }
  if (before[end - 1] === '\r' && before[end] === '\n') {
    end++;
    nextEnd++;
  }
  const edit = new vscode.WorkspaceEdit();
  edit.replace(
    document.uri,
    new vscode.Range(document.positionAt(start), document.positionAt(end)),
    after.slice(start, nextEnd),
  );
  return vscode.workspace.applyEdit(edit);
}

class VisualEditor implements vscode.CustomTextEditorProvider {
  private readonly directory: vscode.Uri;
  private html: Thenable<string> | undefined;

  constructor(directory: vscode.Uri) {
    this.directory = directory;
  }

  async resolveCustomTextEditor(
    document: vscode.TextDocument,
    panel: vscode.WebviewPanel,
    token: vscode.CancellationToken,
  ): Promise<void> {
    const webview = panel.webview;
    this.html ??= vscode.workspace.fs
      .readFile(vscode.Uri.joinPath(this.directory, 'index.html'))
      .then((bytes) => decoder.decode(bytes));
    const html = await this.html;
    if (token.isCancellationRequested) {
      return;
    }
    webview.options = { enableScripts: true, localResourceRoots: [this.directory] };
    const name = posix.basename(document.uri.path);
    let imports = new Map<string, vscode.Uri>();
    let importUris = new Set<string>();
    let initialized = false;
    let disposed = false;
    let applying: string | undefined;
    let edits = Promise.resolve();
    let generation = 0;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let rejectedDraft: string | undefined;

    const post = (message: object) => {
      if (!disposed) {
        void webview.postMessage(message);
      }
    };
    const refresh = async (request: number) => {
      const source = normalize(document.getText());
      const project = await readProject(document, name, source);
      if (disposed || request !== generation) {
        return;
      }
      imports = project.imports;
      importUris = new Set([...imports.values()].map((uri) => uri.toString()));
      if (initialized) {
        post({ type: 'imports', files: project.files, kit: project.kit });
      } else {
        initialized = true;
        post({ type: 'project', name, source, files: project.files, kit: project.kit });
      }
    };
    const scheduleRefresh = (delay = 100) => {
      const request = ++generation;
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        void refresh(request).catch(() => post({ type: 'status', text: 'Could not load diagram imports' }));
      }, delay);
    };
    const changes = vscode.workspace.onDidChangeTextDocument(({ document: changed, contentChanges }) => {
      if (!contentChanges.length || !generation) {
        return;
      }
      if (changed === document) {
        const source = normalize(changed.getText());
        if (initialized && source !== applying) {
          post({ type: 'source', source });
        }
        scheduleRefresh();
      } else if (importUris.has(changed.uri.toString())) {
        scheduleRefresh();
      }
    });
    const visibility = panel.onDidChangeViewState(({ webviewPanel }) => {
      if (initialized && webviewPanel.visible) {
        scheduleRefresh();
      }
    });
    const messages = webview.onDidReceiveMessage(
      (message: { type?: unknown; before?: unknown; source?: unknown; file?: unknown }) => {
        if (message?.type === 'ready') {
          initialized = false;
          scheduleRefresh(0);
          return;
        }
        edits = edits
          .then(async () => {
            if (disposed || !initialized) {
              return;
            }
            if (message.type === 'edit' && typeof message.before === 'string' && typeof message.source === 'string') {
              const source = normalize(message.source);
              const current = normalize(document.getText());
              if (source === current) {
                return;
              }
              if (normalize(message.before) === current) {
                applying = source;
                try {
                  if (await applySource(document, source)) {
                    return;
                  }
                } finally {
                  applying = undefined;
                }
              }
              post({ type: 'source', source: normalize(document.getText()) });
              if (rejectedDraft === undefined) {
                void vscode.window
                  .showWarningMessage('Yuhwa could not apply a visual edit to the document.', 'Open draft')
                  .then(async (action) => {
                    const draft = rejectedDraft;
                    rejectedDraft = undefined;
                    if (action === 'Open draft' && draft !== undefined) {
                      const scratch = await vscode.workspace.openTextDocument({ language: 'yuhwa', content: draft });
                      await vscode.window.showTextDocument(scratch);
                    }
                  });
              }
              rejectedDraft = source;
            } else if (message.type === 'save') {
              const saved = await document.save();
              post({ type: 'status', text: saved ? 'Saved' : 'Could not save the VS Code document' });
            } else if (message.type === 'open' && typeof message.file === 'string') {
              const uri = imports.get(message.file);
              if (uri) {
                await vscode.commands.executeCommand('vscode.openWith', uri, viewType);
              }
            }
          })
          .catch(() => {
            post({ type: 'source', source: normalize(document.getText()) });
            post({ type: 'status', text: 'Could not update the VS Code document' });
          });
      },
    );
    panel.onDidDispose(() => {
      disposed = true;
      clearTimeout(refreshTimer);
      changes.dispose();
      visibility.dispose();
      messages.dispose();
    });
    webview.html = webviewHtml(html, webview, this.directory);
  }
}

export function registerVisualEditor(context: vscode.ExtensionContext): void {
  const directory = vscode.Uri.joinPath(context.extensionUri, 'dist', 'editor');
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(viewType, new VisualEditor(directory), {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('yuhwa.openVisualEditor', async (uri?: vscode.Uri) => {
      const file = uri instanceof vscode.Uri ? uri : vscode.window.activeTextEditor?.document.uri;
      if (!file || !isYuhwaPath(file.path)) {
        void vscode.window.showInformationMessage('Open a .yu or .yuhwa file to use the Yuhwa Visual Editor.');
        return;
      }
      await vscode.commands.executeCommand('vscode.openWith', file, viewType);
    }),
  );
}
