/** The open files: tabs, switching, adding, renaming and deleting, and loading a whole project. */
import { $, status, tabsEl, ta } from './dom.ts';
import { renameInHistory, typing, undoHistory, resetUndoHistory } from './edits.ts';
import { fillInsert } from './insert.ts';
import { rewriteImports } from './rename.ts';
import { host, importPath, persist } from './session.ts';
import { app, histories, MAIN, S } from './state.ts';

export const SAMPLE = `title: Hello yuhwa
direction: right

.svc [#3b82f6]

user "You" [shape: circle, purple]

group app "Your app" {
  web "Web app" .svc [sub: "Next.js"]
  api "API" .svc
}
db "Database" [shape: cylinder, #f59e0b]

user -> web: visits
web -> api
api -> db: SQL

// Drag boxes, edges and labels in the preview.
// Positions are written to the layout block below.
`;

/** shows `name`; false when the host opens it elsewhere */
export function switchTo(name: string): boolean {
  if (name === S.current || !(name in S.files)) {
    return name === S.current;
  }
  if (!host.open(name)) {
    return false;
  }
  S.files[S.current] = S.source;
  typing.end();
  histories.set(S.current, { undo: undoHistory.undo, redo: undoHistory.redo });
  S.current = name;
  S.source = S.files[name];
  const saved = histories.get(name);
  undoHistory.undo = saved?.undo ?? [];
  undoHistory.redo = saved?.redo ?? [];
  S.selection = null;
  S.selectedNodes.clear();
  ta.value = S.source;
  ta.scrollTop = 0;
  persist();
  renderTabs();
  app.rebuild(true);
  return true;
}

export const fileName = (raw: string): string => {
  const name = raw
    .trim()
    .replace(/^\.?\//, '')
    .replace(/\s+/g, '-');
  return !name ? '' : /\.\w+$/.test(name) ? name : `${name}.yu`;
};

export function addFile(name: string, text: string): string {
  let unique = name;
  for (let copy = 2; unique in S.files; copy++) {
    unique = name.replace(/(\.\w+)?$/, `-${copy}$1`);
  }
  S.files[unique] = text;
  switchTo(unique);
  return unique;
}

function renameFile(old: string) {
  const next = fileName(prompt('Rename file', old) ?? '');
  if (!next || next === old) {
    return;
  }
  if (next in S.files) {
    return status(`${next} exists`);
  }
  S.files[S.current] = S.source;
  typing.end();
  const oldText = S.files[old];
  delete S.files[old];
  S.files[next] = oldText;
  // keep `import "./old.yu"` lines (and commented-out ones) working
  for (const file of Object.keys(S.files)) {
    S.files[file] = rewriteImports(S.files[file], file, old, next, file === next ? old : file);
  }
  renameInHistory(old, next);
  const oldHistory = histories.get(old);
  if (oldHistory) {
    histories.delete(old);
    histories.set(next, oldHistory);
  }
  if (S.current === old) {
    S.current = next;
  }
  S.source = S.files[S.current];
  ta.value = S.source;
  persist();
  renderTabs();
  app.rebuild(true);
}

function deleteFile(name: string) {
  if (Object.keys(S.files).length < 2) {
    return;
  }
  if (S.files[name].trim() && !confirm(`Delete ${name}?`)) {
    return;
  }
  if (name === S.current) {
    switchTo(Object.keys(S.files).find((file) => file !== name)!);
  }
  delete S.files[name];
  histories.delete(name);
  persist();
  renderTabs();
  app.rebuild(true);
}

export function renderTabs(): void {
  tabsEl.innerHTML = '';
  for (const name of Object.keys(S.files)) {
    const tab = document.createElement('button');
    tab.className = 'tab';
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(name === S.current));
    tab.textContent = name;
    tab.onclick = () => switchTo(name);
    // files on disk keep their names: `yuhwa edit` writes them back by path
    if (!host.onDisk) {
      tab.title = `${name}: double-click to rename`;
      tab.ondblclick = () => renameFile(name);
    }
    const close = document.createElement('span');
    close.className = 'x';
    close.textContent = '×';
    close.title = `Delete ${name}`;
    close.onclick = (event) => {
      event.stopPropagation();
      deleteFile(name);
    };
    if (!host.onDisk) {
      tab.append(close);
    }
    tabsEl.append(tab);
  }
  tabsEl.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  addFileBtn.hidden = host.onDisk;
  fillInsert();
}

const addFileBtn = $<HTMLButtonElement>('#add-file');
addFileBtn.onclick = () => {
  const name = fileName(prompt('New file name', 'shared.yu') ?? '');
  if (!name) {
    return;
  }
  const added = addFile(
    name,
    `// Shared classes and nodes. Use them from ${S.current} with:\n//   import "${importPath(name).replace(/^(\.\.\/)+/, './')}"\n\n.svc [blue]\n`,
  );
  status(`${added} added`);
};

/** replace every file with `state`'s, forgetting the undo history */
export function loadFiles(state: { files: Record<string, string>; current?: string }): void {
  typing.end();
  S.files = Object.keys(state.files ?? {}).length ? { ...state.files } : { [MAIN]: SAMPLE };
  S.current = state.current && state.current in S.files ? state.current : Object.keys(S.files)[0];
  S.source = S.files[S.current];
  histories.clear();
  resetUndoHistory();
}
