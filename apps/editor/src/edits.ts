/** Changing the source: undo history, typing groups and the commit that re-parses. */
import { writeLayout } from 'yuhwa';
import { closeIndent, enterEdit, shiftLines, type KeyEdit } from 'yuhwa/lsp';
import { ta } from './dom.ts';
import { SourceTyping } from './editing.ts';
import { persist } from './session.ts';
import { app, histories, S } from './state.ts';

const MAX_UNDO = 200;

/**
 * A step to go back to: each changed file's text by name. Mostly just the
 * open file's; an imported panel is edited in the file it is written in.
 */
export type UndoStep = Record<string, string>;

/** the open file's undo and redo stacks */
export const undoHistory: { undo: UndoStep[]; redo: UndoStep[] } = { undo: [], redo: [] };

export function resetUndoHistory(): void {
  undoHistory.undo = [];
  undoHistory.redo = [];
}

const sameStep = (first: UndoStep | undefined, second: UndoStep) =>
  !!first &&
  Object.keys(first).length === Object.keys(second).length &&
  Object.entries(second).every(([file, text]) => first[file] === text);

/** a renamed tab: undo steps name files, so every stack follows the new name */
export function renameInHistory(old: string, next: string): void {
  for (const history of [undoHistory, ...histories.values()]) {
    for (const step of [...history.undo, ...history.redo]) {
      if (old in step) {
        step[next] = step[old];
        delete step[old];
      }
    }
  }
}

export function pushUndo(prev: UndoStep): void {
  if (!sameStep(undoHistory.undo[undoHistory.undo.length - 1], prev)) {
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
    pushUndo({ [S.current]: S.source });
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

/** a tab's text: the open file's lives in the source box */
const textOf = (file: string): string | undefined => (file === S.current ? S.source : S.files[file]);

function writeText(file: string, text: string): void {
  if (file === S.current) {
    setSource(text, false);
  } else {
    persist(file, text);
  }
}

/**
 * Change several tabs' files (the open one too) as one undo step, and redraw:
 * an imported panel is edited in the file it is written in.
 */
export function commitFiles(changes: Record<string, string>): void {
  typing.end();
  const before: Record<string, string> = {};
  for (const [file, next] of Object.entries(changes)) {
    const text = textOf(file);
    if (text !== undefined && text !== next) {
      before[file] = text;
    }
  }
  const files = Object.keys(before);
  if (!files.length) {
    return;
  }
  pushUndo(before);
  for (const file of files) {
    writeText(file, changes[file]);
  }
  app.rebuild(true);
}

/** Go back (or forward) to `step`; returns the step that undoes it again, none when its files are gone. */
function restore(step: UndoStep): UndoStep | undefined {
  const back: Record<string, string> = {};
  // a file renamed or deleted since has nothing to go back to
  for (const [file, text] of Object.entries(step)) {
    const current = textOf(file);
    if (current !== undefined) {
      back[file] = current;
      writeText(file, text);
    }
  }
  return Object.keys(back).length ? back : undefined;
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
  const back = restore(prev);
  if (back !== undefined) {
    undoHistory.redo.push(back);
  }
  app.rebuild(true);
}

export function doRedo(): void {
  const next = undoHistory.redo.pop();
  if (next === undefined) {
    return;
  }
  const back = restore(next);
  if (back !== undefined) {
    undoHistory.undo.push(back);
  }
  app.rebuild(true);
}

/** typing in the source box: one undo step per burst, one re-parse after it */
export const typing: SourceTyping = new SourceTyping(
  (next, startGroup) => {
    if (startGroup) {
      pushUndo({ [S.current]: S.source });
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
