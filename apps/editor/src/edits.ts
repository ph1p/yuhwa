/** Changing the source: undo history, typing groups and the commit that re-parses. */
import { writeLayout } from 'yuhwa';
import { closeIndent, enterEdit, shiftLines, type KeyEdit } from 'yuhwa/lsp';
import { ta } from './dom.ts';
import { SourceTyping } from './editing.ts';
import { persist } from './session.ts';
import { app, S } from './state.ts';

const MAX_UNDO = 200;

/** the open file's undo and redo stacks */
export const undoHistory: { undo: string[]; redo: string[] } = { undo: [], redo: [] };

export function resetUndoHistory(): void {
  undoHistory.undo = [];
  undoHistory.redo = [];
}

export function pushUndo(prev: string): void {
  if (undoHistory.undo[undoHistory.undo.length - 1] !== prev) {
    undoHistory.undo.push(prev);
  }
  if (undoHistory.undo.length > MAX_UNDO) {
    undoHistory.undo.shift();
  }
  undoHistory.redo.length = 0;
}

export function setSource(next: string, recordUndo = true): void {
  if (next === S.source) {
    return;
  }
  typing.end();
  if (recordUndo) {
    pushUndo(S.source);
  }
  S.source = next;
  const scroll = ta.scrollTop;
  ta.value = next;
  ta.scrollTop = scroll;
  persist();
}

export function commit(next: string): void {
  setSource(next);
  app.rebuild(true);
}

/** Write the (mutated) diagram.layout back into the source. */
export function commitLayout(): void {
  commit(writeLayout(S.source, S.diagram.layout, S.diagram));
}

export function doUndo(): void {
  const prev = undoHistory.undo.pop();
  if (prev === undefined) {
    return;
  }
  undoHistory.redo.push(S.source);
  setSource(prev, false);
  app.rebuild(true);
}

export function doRedo(): void {
  const next = undoHistory.redo.pop();
  if (next === undefined) {
    return;
  }
  undoHistory.undo.push(S.source);
  setSource(next, false);
  app.rebuild(true);
}

/** typing in the source box: one undo step per burst, one re-parse after it */
export const typing: SourceTyping = new SourceTyping(
  (next, startGroup) => {
    if (startGroup) {
      pushUndo(S.source);
    }
    S.source = next;
    persist();
  },
  () => app.rebuild(true),
);
ta.addEventListener('input', () => typing.input(ta.value));
ta.addEventListener('keydown', (event) => {
  if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) {
    return;
  }
  const { value, selectionStart: from, selectionEnd: to } = ta;
  if (event.key === 'Tab') {
    // Tab moves the whole line (an outline item nests deeper), Shift+Tab lifts it
    event.preventDefault();
    const next = shiftLines(value, from, to, event.shiftKey);
    if (next.text === value) {
      return;
    }
    const scroll = ta.scrollTop;
    ta.value = next.text;
    ta.setSelectionRange(next.from, next.to);
    ta.scrollTop = scroll;
    ta.dispatchEvent(new Event('input'));
    return;
  }
  const lineStart = value.lastIndexOf('\n', from - 1) + 1;
  let edit: KeyEdit | undefined;
  if (event.key === 'Enter' && !event.shiftKey) {
    edit = enterEdit(value, from, to);
  } else if (event.key === '}' && from === to && !value.slice(lineStart, from).trim()) {
    // a `}` alone on its line lines up with its opener
    edit = { start: lineStart, end: to, insert: closeIndent(value, from) + '}' };
  }
  if (!edit) {
    return;
  }
  event.preventDefault();
  ta.setRangeText(edit.insert, edit.start, edit.end, 'end');
  if (edit.caret !== undefined) {
    ta.setSelectionRange(edit.caret, edit.caret);
  }
  ta.dispatchEvent(new Event('input'));
});

/** an id for a new element that nothing in the diagram or source uses yet */
export function freeId(prefix: string): string {
  const taken = new Set([
    ...S.diagram.nodes.keys(),
    ...S.diagram.panels.map((panel) => panel.id),
    ...S.diagram.groups.keys(),
    ...Object.keys(S.diagram.classes),
    ...Object.keys(S.diagram.vars ?? {}),
    ...Object.keys(S.diagram.defs ?? {}),
  ]);
  for (let attempt = 1; ; attempt++) {
    const id = attempt === 1 ? prefix : `${prefix}${attempt}`;
    if (!taken.has(id) && !S.source.includes(`${id} `)) {
      return id;
    }
  }
}
