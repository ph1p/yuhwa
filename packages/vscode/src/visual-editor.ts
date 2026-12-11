import { posix } from 'node:path';
import * as vscode from 'vscode';
import { changedSpan, DOCS_URL, fetchImports, isYuhwaPath, KIT_FILE, nearestKit } from 'yuhwa/files';

const viewType = 'yuhwa.visualEditor';
const decoder = new TextDecoder();
const normalize = (text: string) => text.replace(/\r\n/g, '\n');

function inFolder(uri: vscode.Uri, folder: vscode.Uri): boolean {
  const relative = posix.relative(folder.path, uri.path);
  return relative !== '..' && !relative.startsWith('../');
}

/**
 * Disk reads and stats by URI, kept until a watcher sees the file change: a
 * refresh on every keystroke then costs no I/O for imports that did not change.
 */
class DiskCache {
  private readonly texts = new Map<string, Promise<string>>();
  private readonly stats = new Map<string, Promise<boolean>>();

  read(uri: vscode.Uri): Promise<string> {
    const key = uri.toString();
    let text = this.texts.get(key);
    if (!text) {
      text = Promise.resolve(vscode.workspace.fs.readFile(uri)).then((bytes) => normalize(decoder.decode(bytes)));
      // a failed read is tried again next time
      text.catch(() => this.texts.delete(key));
      this.texts.set(key, text);
    }
    return text;
  }

  exists(uri: vscode.Uri): Promise<boolean> {
    const key = uri.toString();
    let found = this.stats.get(key);
    if (!found) {
      found = Promise.resolve(vscode.workspace.fs.stat(uri)).then(
        () => true,
        () => false,
      );
      this.stats.set(key, found);
    }
    return found;
  }

  forget(uri: vscode.Uri): void {
    this.texts.delete(uri.toString());
    this.stats.delete(uri.toString());
  }
}

async function readProject(document: vscode.TextDocument, name: string, source: string, disk: DiskCache) {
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
    return open ? normalize(open.getText()) : disk.read(uri);
  };
  // the kit walk stops at the workspace root or a repository root, like the CLI's
  const folders: vscode.Uri[] = [];
  for (let folder = directory; inFolder(folder, root); folder = vscode.Uri.joinPath(folder, '..')) {
    folders.push(folder);
    if (folder.path === root.path) {
      break;
    }
  }
  const found = new Set<string>();
  const repositories = new Set<string>([`${root.path.replace(/\/$/, '')}/`]);
  await Promise.all(
    folders.flatMap((folder) => [
      disk.exists(vscode.Uri.joinPath(folder, KIT_FILE)).then((yes) => yes && found.add(`${folder.path}/${KIT_FILE}`)),
      disk.exists(vscode.Uri.joinPath(folder, '.git')).then((yes) => yes && repositories.add(`${folder.path}/`)),
    ]),
  );
  const kitPath = nearestKit(
    document.uri.path,
    (path) => found.has(path),
    (dir) => repositories.has(dir),
  );
  const files = await fetchImports(source, name, read);
  let kit = kitPath && posix.relative(directory.path, kitPath);
  if (kit) {
    try {
      files[kit] = await read(kit);
      Object.assign(files, await fetchImports(files[kit], kit, read));
    } catch {
      kit = undefined;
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
    .replaceAll('href="../"', `href="${DOCS_URL}"`);
}

/** Apply the changed span so other editors for the document keep their cursor and undo history. */
async function applySource(document: vscode.TextDocument, source: string): Promise<boolean> {
  const before = document.getText();
  const after = document.eol === vscode.EndOfLine.CRLF ? source.replace(/\n/g, '\r\n') : source;
  if (before === after) {
    return true;
  }
  let { start, end, text } = changedSpan(before, after);
  // VS Code positions cannot address the middle of a CRLF.
  if (before[start - 1] === '\r' && before[start] === '\n') {
    start--;
    text = '\r' + text;
  }
  if (before[end - 1] === '\r' && before[end] === '\n') {
    end++;
    text += '\n';
  }
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, new vscode.Range(document.positionAt(start), document.positionAt(end)), text);
  return vscode.workspace.applyEdit(edit);
}

class VisualEditor implements vscode.CustomTextEditorProvider {
  private readonly directory: vscode.Uri;
  private readonly disk: DiskCache;
  private readonly diskChanges: vscode.Event<vscode.Uri>;
  private html: Thenable<string> | undefined;

  constructor(directory: vscode.Uri, disk: DiskCache, diskChanges: vscode.Event<vscode.Uri>) {
    this.directory = directory;
    this.disk = disk;
    this.diskChanges = diskChanges;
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
    /** the text the webview shows, and the files and kit it last got */
    let shownSource: string | undefined;
    let shownImports: string | undefined;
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
      const project = await readProject(document, name, source, this.disk);
      if (disposed || request !== generation) {
        return;
      }
      imports = project.imports;
      importUris = new Set([...imports.values()].map((uri) => uri.toString()));
      const shared = JSON.stringify([project.kit, project.files]);
      if (!initialized) {
        initialized = true;
        post({ type: 'project', name, source, files: project.files, kit: project.kit });
      } else {
        if (source !== shownSource) {
          post({ type: 'source', source });
        }
        if (shared !== shownImports) {
          post({ type: 'imports', files: project.files, kit: project.kit });
        }
      }
      shownSource = source;
      shownImports = shared;
    };
    const scheduleRefresh = (delay = 100) => {
      const request = ++generation;
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        void refresh(request).catch(() => post({ type: 'status', text: 'Could not load diagram imports' }));
      }, delay);
    };
    const changes = vscode.workspace.onDidChangeTextDocument(({ document: changed, contentChanges }) => {
      if (contentChanges.length && generation && (changed === document || importUris.has(changed.uri.toString()))) {
        scheduleRefresh();
      }
    });
    // an import or a kit written outside the editor: the cache already forgot it
    const diskChanges = this.diskChanges((uri) => {
      if (generation && (importUris.has(uri.toString()) || posix.basename(uri.path) === KIT_FILE)) {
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
              shownSource = source;
              if (
                source === current ||
                (normalize(message.before) === current && (await applySource(document, source)))
              ) {
                return;
              }
              shownSource = normalize(document.getText());
              post({ type: 'source', source: shownSource });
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
            shownSource = normalize(document.getText());
            post({ type: 'source', source: shownSource });
            post({ type: 'status', text: 'Could not update the VS Code document' });
          });
      },
    );
    panel.onDidDispose(() => {
      disposed = true;
      clearTimeout(refreshTimer);
      changes.dispose();
      diskChanges.dispose();
      messages.dispose();
    });
    webview.html = webviewHtml(html, webview, this.directory);
  }
}

export function registerVisualEditor(context: vscode.ExtensionContext): void {
  const directory = vscode.Uri.joinPath(context.extensionUri, 'dist', 'editor');
  const disk = new DiskCache();
  const watcher = vscode.workspace.createFileSystemWatcher(`**/{*.yu,*.yuhwa,.git}`);
  const diskChanged = new vscode.EventEmitter<vscode.Uri>();
  const forget = (uri: vscode.Uri) => {
    disk.forget(uri);
    diskChanged.fire(uri);
  };
  context.subscriptions.push(
    watcher,
    diskChanged,
    watcher.onDidCreate(forget),
    watcher.onDidChange(forget),
    watcher.onDidDelete(forget),
    vscode.window.registerCustomEditorProvider(viewType, new VisualEditor(directory, disk, diskChanged.event), {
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
