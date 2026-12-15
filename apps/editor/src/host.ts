/**
 * Where the editor's files live, and what that allows: the browser's storage
 * (the hosted editor), `yuhwa edit`'s disk (`?server`), or a VS Code document.
 */
import type { ParseOptions } from 'yuhwa';
import { DOCS_URL } from 'yuhwa/files';
import { b64decode, b64encode } from './dom.ts';
import { SaveQueue } from './editing.ts';

/** what the editor gets from the host when it starts */
export interface Project {
  files: Record<string, string>;
  current?: string;
  /** the kit the host found, relative to the main file */
  kit?: string;
  /** the settings, variables, classes and themes of the project config */
  shared?: Pick<ParseOptions, 'settings' | 'vars' | 'classes' | 'themes'>;
  /** a name for the status line and the window title */
  label?: string;
}

/** what the VS Code extension sends the webview */
export type HostMessage =
  | {
      type: 'project';
      name: string;
      source: string;
      files: Record<string, string>;
      kit?: string;
      shared?: Project['shared'];
    }
  | { type: 'imports'; files: Record<string, string>; kit?: string; shared?: Project['shared'] }
  | { type: 'source'; source: string }
  | { type: 'status'; text: string };

/** what the webview sends the VS Code extension */
type EditorMessage =
  | { type: 'ready' }
  | { type: 'edit'; before: string; source: string }
  | { type: 'save' }
  | { type: 'open'; file: string };

export interface Host {
  /** files are on disk: tabs keep their names, and none are added or replaced */
  readonly onDisk: boolean;
  /** the kit opens as a tab and takes copied themes */
  readonly editsKit: boolean;
  /** offers a save button */
  readonly saves: boolean;
  /** the files to start with; undefined when there are none yet */
  start(): Promise<Project | undefined>;
  /** a file's text (the open file's when `file` is unset) changed from `before` */
  changed(before: string, file?: string): void;
  save(): Promise<void> | void;
  /** shows `name`; false when the host opens it elsewhere */
  open(name: string): boolean;
  /** unsaved changes that leaving the page would lose */
  dirty(): boolean;
  /** a link that opens these files in the hosted editor */
  share(files: Record<string, string>, current: string): string;
}

/** the editor's state the hosts read */
export interface HostContext {
  files(): Record<string, string>;
  current(): string;
  status(message: string): void;
  /** a VS Code message after the project */
  receive(message: Exclude<HostMessage, { type: 'project' }>): void;
}

declare function acquireVsCodeApi(): { postMessage(message: EditorMessage): void };

function shareHash(files: Record<string, string>, current: string): string {
  return Object.keys(files).length > 1
    ? `#files=${b64encode(JSON.stringify({ files, current }))}`
    : `#src=${b64encode(files[current])}`;
}

/** `#src=` holds one file, `#files=` several; undefined when the hash has neither */
export function readHash(status: (message: string) => void): Project | undefined {
  const one = location.hash.match(/src=([\w-]+)/);
  const many = location.hash.match(/files=([\w-]+)/);
  try {
    if (many) {
      return JSON.parse(b64decode(many[1]));
    }
    if (one) {
      return { files: { 'main.yu': b64decode(one[1]) } };
    }
  } catch {
    status('broken link');
  }
  return undefined;
}

function localHost(context: HostContext): Host {
  return {
    onDisk: false,
    editsKit: true,
    saves: false,
    async start() {
      const linked = readHash(context.status);
      if (linked) {
        return linked;
      }
      try {
        const stored = localStorage.getItem('yuhwa-files');
        if (stored) {
          return JSON.parse(stored);
        }
        // older versions stored a single source
        const single = localStorage.getItem('yuhwa-source');
        return single === null ? undefined : { files: { 'main.yu': single } };
      } catch {
        return undefined;
      }
    },
    changed() {
      try {
        localStorage.setItem('yuhwa-files', JSON.stringify({ files: context.files(), current: context.current() }));
      } catch {
        /* private mode */
      }
    },
    save() {},
    open: () => true,
    dirty: () => false,
    share(files, current) {
      const url = location.origin + location.pathname + shareHash(files, current);
      history.replaceState(null, '', url);
      return url;
    },
  };
}

function serverHost(context: HostContext): Host {
  const queue = new SaveQueue(async () => {
    const response = await fetch('/api/source', { method: 'PUT', body: JSON.stringify({ files: context.files() }) });
    if (!response.ok) {
      throw new Error('save failed');
    }
    const { written = [] } = (await response.json()) as { written?: string[] };
    return written.length ? `saved ${written.join(', ')}` : 'saved';
  }, context.status);
  let saveTimer = 0;
  const save = () => {
    clearTimeout(saveTimer);
    return queue.save();
  };
  return {
    onDisk: true,
    editsKit: true,
    saves: true,
    async start() {
      const data = await (await fetch('/api/source')).json();
      const current = String(data.name).split('/').pop() || 'main.yu';
      // main file first, then every imported file as its own tab
      return {
        files: { [current]: data.source, ...data.files },
        current,
        kit: data.kit,
        shared: data.shared,
        label: data.name,
      };
    },
    changed() {
      queue.changed();
      clearTimeout(saveTimer);
      saveTimer = window.setTimeout(save, 500);
    },
    save,
    open: () => true,
    dirty: () => queue.dirty,
    share: (files, current) => location.origin + location.pathname + shareHash(files, current),
  };
}

function vscodeHost(context: HostContext, vscode: ReturnType<typeof acquireVsCodeApi>): Host {
  return {
    onDisk: true,
    editsKit: false,
    saves: false,
    start() {
      // the page takes no input until the project arrives; later messages go to `receive`
      document.body.inert = true;
      const project = new Promise<Project>((resolve) => {
        window.addEventListener('message', ({ data: message }: MessageEvent<HostMessage>) => {
          if (message.type !== 'project') {
            context.receive(message);
            return;
          }
          document.body.inert = false;
          resolve({
            files: { [message.name]: message.source, ...message.files },
            current: message.name,
            kit: message.kit,
            shared: message.shared,
          });
        });
      });
      vscode.postMessage({ type: 'ready' });
      return project;
    },
    changed(before, file) {
      const source = context.files()[file ?? context.current()];
      if (before !== source) {
        vscode.postMessage({ type: 'edit', before, source, ...(file && { file }) });
      }
    },
    save() {
      vscode.postMessage({ type: 'save' });
    },
    open(name) {
      vscode.postMessage({ type: 'open', file: name });
      return false;
    },
    dirty: () => false,
    share: (files, current) => `${DOCS_URL}editor/${shareHash(files, current)}`,
  };
}

/** the host this page runs in */
export function createHost(context: HostContext): Host {
  if (typeof acquireVsCodeApi === 'function') {
    return vscodeHost(context, acquireVsCodeApi());
  }
  return new URLSearchParams(location.search).has('server') ? serverHost(context) : localHost(context);
}
