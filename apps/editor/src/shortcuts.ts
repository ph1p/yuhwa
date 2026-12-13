/** Keyboard shortcuts: save, zoom, undo, group, delete, arrow nudges and space-to-pan. */
import { GRID, type Point } from 'yuhwa';
import { deleteSelection, groupSelection } from './actions.ts';
import { drags } from './canvas-options.ts';
import { stage } from './dom.ts';
import { commitLayout, doRedo, doUndo } from './edits.ts';
import { host } from './session.ts';
import { app, S } from './state.ts';
import { currentScale, setZoom } from './zoom.ts';

let spaceDown = false;

/** space is held: a drag on the canvas pans */
export const spaceHeld = (): boolean => spaceDown;

document.addEventListener('keydown', (event) => {
  const inField =
    event.target instanceof HTMLTextAreaElement ||
    event.target instanceof HTMLSelectElement ||
    event.target instanceof HTMLInputElement;
  const mod = event.metaKey || event.ctrlKey;
  if (mod && event.key.toLowerCase() === 's') {
    event.preventDefault();
    void host.save();
    return;
  }
  if (inField) {
    return;
  }
  if (event.key === ' ' && !event.repeat && !(event.target instanceof HTMLButtonElement)) {
    spaceDown = true;
    stage.classList.add('can-pan');
    event.preventDefault();
    return;
  }
  // ⌘+ / ⌘- / ⌘0 fit / ⌘1 100%
  const zoomKey = mod && { '=': 1.25, '+': 1.25, '-': 0.8, _: 0.8, '0': 0, '1': -1 }[event.key];
  if (zoomKey !== undefined && zoomKey !== false) {
    event.preventDefault();
    setZoom(zoomKey === -1 ? 1 : zoomKey && currentScale() * zoomKey);
    return;
  }
  if (mod && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    event.shiftKey ? doRedo() : doUndo();
    return;
  }
  if (mod && event.key.toLowerCase() === 'g' && S.selectedNodes.size) {
    event.preventDefault();
    groupSelection();
    return;
  }
  if (event.key === 'Escape') {
    S.selection = null;
    S.selectedNodes.clear();
    app.rebuild(false);
    return;
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && S.selection) {
    event.preventDefault();
    deleteSelection();
    return;
  }
  const arrows: Record<string, Point> = {
    ArrowLeft: { x: -1, y: 0 },
    ArrowRight: { x: 1, y: 0 },
    ArrowUp: { x: 0, y: -1 },
    ArrowDown: { x: 0, y: 1 },
  };
  const step = event.shiftKey ? GRID : 1;
  if (arrows[event.key] && S.selectedNodes.size) {
    event.preventDefault();
    drags().nodes([...S.selectedNodes])(
      { x: 0, y: 0 },
      { x: arrows[event.key].x * step, y: arrows[event.key].y * step },
      { altKey: true },
    );
    commitLayout();
    return;
  }
  if (arrows[event.key] && (S.selection?.kind === 'node' || S.selection?.kind === 'panel')) {
    event.preventDefault();
    const { entry: override } = drags().pinned(S.selection.id, S.selection.kind === 'node');
    override.x! += arrows[event.key].x * step;
    override.y! += arrows[event.key].y * step;
    commitLayout();
  }
});

const releaseSpace = () => {
  spaceDown = false;
  stage.classList.remove('can-pan');
};
document.addEventListener('keyup', (event) => {
  if (event.key === ' ') {
    releaseSpace();
  }
});
window.addEventListener('blur', releaseSpace);
