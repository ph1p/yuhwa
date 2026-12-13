import './style.css';
import { app, S } from './state.ts';
import { saveBtn, status, ta } from './dom.ts';
import { addNodeAt, deleteSelection, groupSelection } from './actions.ts';
import { loadCanvasPreferences } from './canvas-options.ts';
import { cancelDrag } from './canvas-input.ts';
import { commit, commitLayout, resetUndoHistory, typing } from './edits.ts';
import { loadFiles, renderTabs, SAMPLE } from './files.ts';
import { readHash, type HostMessage, type Project } from './host.ts';
import { renderInspector } from './inspector.ts';
import { rebuild } from './rebuild.ts';
import { host, project } from './session.ts';
import { MAIN } from './state.ts';

import './canvas-edit.ts';
import './exporting.ts';
import './import-dialog.ts';
import './panes.ts';
import './shortcuts.ts';

// function declarations are hoisted, so the hooks are in place before any module calls them
Object.assign(app, { rebuild, commit, commitLayout, deleteSelection, groupSelection, addNodeAt, receive });

// a web font that finishes loading changes text widths: lay out again
document.fonts?.addEventListener('loadingdone', () => {
  rebuild(false);
  if (!S.selection) {
    renderInspector();
  }
});
saveBtn.hidden = !host.saves;
saveBtn.onclick = () => void host.save();
window.addEventListener('beforeunload', (event) => {
  if (host.dirty()) {
    event.preventDefault();
  }
});
window.addEventListener('resize', () => S.diagram && !S.zoom && rebuild(false));

async function boot() {
  loadCanvasPreferences();
  start(await host.start());
}

function start(loaded: Project | undefined) {
  loadFiles(loaded ?? { files: { [MAIN]: SAMPLE } });
  project.kit = loaded?.kit;
  project.shared = loaded?.shared;
  if (loaded?.label) {
    document.title = `${loaded.label} — yuhwa`;
    status(loaded.label);
  }
  ta.value = S.source;
  renderTabs();
  rebuild(true);
}

function receive(message: Exclude<HostMessage, { type: 'project' }>) {
  if (message.type === 'status') {
    status(message.text);
    return;
  }
  if (message.type === 'imports') {
    const existing = Object.keys(S.files).filter((file) => file !== S.current);
    if (
      project.kit === message.kit &&
      JSON.stringify(project.shared) === JSON.stringify(message.shared) &&
      existing.length === Object.keys(message.files).length &&
      existing.every((file) => S.files[file] === message.files[file])
    ) {
      return;
    }
    S.files = { [S.current]: S.source, ...message.files };
    project.kit = message.kit;
    project.shared = message.shared;
    if (S.drag) {
      renderTabs();
      return;
    }
  } else if (message.source !== S.source) {
    if (S.drag) {
      cancelDrag();
    }
    typing.end();
    resetUndoHistory();
    S.files[S.current] = S.source = message.source;
  } else {
    return;
  }
  if (ta.value !== S.source) {
    const { selectionStart, selectionEnd, scrollTop } = ta;
    ta.value = S.source;
    ta.setSelectionRange(selectionStart, selectionEnd);
    ta.scrollTop = scrollTop;
  }
  if (message.type === 'imports') {
    renderTabs();
  }
  rebuild(true);
}
void boot();

// a second "Open in editor" link opened in this tab only changes the hash
addEventListener('hashchange', () => {
  const linked = host.onDisk ? undefined : readHash(status);
  if (linked) {
    start(linked);
  }
});
