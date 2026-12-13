/** Pointer input on the canvas: pan, pinch zoom, wheel zoom and dragging elements. */
import { GRID, panelHandles, setProp, writePanelDrag, type PanelHandle, type Target } from 'yuhwa';
import { drags, snapInput } from './canvas-options.ts';
import { stage, svgEl, toSvg } from './dom.ts';
import { commit, commitLayout } from './edits.ts';
import type { Move } from './drag.ts';
import { collapseNodeSelection, panelIndex } from './selection.ts';
import { spaceHeld } from './shortcuts.ts';
import { app, laidPanel, panelDecl, S } from './state.ts';
import { currentScale, setZoom, startDragViewport } from './zoom.ts';

/** the pending redraw of a drag, one per animation frame */
let frame = 0;
/** a pan in progress: the pointer and scroll it started from */
let pan: { x: number; y: number; left: number; top: number; moved: boolean; clear: boolean } | null = null;
/** touch points on the stage, for pinch zoom */
const touches = new Map<number, { x: number; y: number }>();
let pinch: { distance: number; scale: number; mid: { x: number; y: number } } | null = null;

function startPan(event: PointerEvent, clear: boolean) {
  pan = { x: event.clientX, y: event.clientY, left: stage.scrollLeft, top: stage.scrollTop, moved: false, clear };
  stage.setPointerCapture(event.pointerId);
  stage.classList.add('panning');
  event.preventDefault();
}

const touchMid = () => {
  const [first, second] = [...touches.values()];
  return {
    x: (first.x + second.x) / 2,
    y: (first.y + second.y) / 2,
    distance: Math.hypot(first.x - second.x, first.y - second.y),
  };
};

stage.addEventListener(
  'wheel',
  (event) => {
    // ⌘/ctrl + wheel and trackpad pinch zoom; a plain wheel scrolls
    if (!(event.ctrlKey || event.metaKey) || S.drag || !svgEl()) {
      return;
    }
    event.preventDefault();
    const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
    setZoom(currentScale() * Math.min(2, Math.max(0.5, Math.exp(-delta * 0.01))), event);
  },
  { passive: false },
);

stage.addEventListener(
  'pointerdown',
  (event) => {
    if (event.pointerType !== 'touch') {
      return;
    }
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (touches.size !== 2) {
      return;
    }
    // a second finger: stop whatever the first one started and pinch instead
    stopDrag();
    pan = null;
    const touch = touchMid();
    pinch = { distance: touch.distance, scale: currentScale(), mid: touch };
    event.stopImmediatePropagation();
  },
  { capture: true },
);

stage.addEventListener(
  'pointermove',
  (event) => {
    if (!touches.has(event.pointerId)) {
      return;
    }
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (!pinch || touches.size !== 2) {
      return;
    }
    const touch = touchMid();
    setZoom((pinch.scale * touch.distance) / Math.max(1, pinch.distance), { clientX: touch.x, clientY: touch.y });
    stage.scrollLeft -= touch.x - pinch.mid.x;
    stage.scrollTop -= touch.y - pinch.mid.y;
    pinch.mid = touch;
    event.stopImmediatePropagation();
  },
  { capture: true },
);

const dropTouch = (event: PointerEvent) => {
  touches.delete(event.pointerId);
  if (touches.size < 2) {
    pinch = null;
  }
};
stage.addEventListener('pointerup', dropTouch, { capture: true });
stage.addEventListener('pointercancel', dropTouch, { capture: true });

/** the panel handle whose `areas` hold `point`, the one with the smallest area when they nest */
function grabAt(panel: ReturnType<typeof laidPanel>, point: { x: number; y: number }): PanelHandle | undefined {
  let best: PanelHandle | undefined;
  let bestSize = Infinity;
  for (const handle of panelHandles(panel)) {
    for (const area of handle.areas ?? []) {
      const inside = point.x >= area.x && point.x <= area.x + area.w && point.y >= area.y && point.y <= area.y + area.h;
      if (inside && area.w * area.h < bestSize) {
        best = handle;
        bestSize = area.w * area.h;
      }
    }
  }
  return best;
}

/** the diagram is one panel and nothing else */
const alone = () => S.L.panels.length === 1 && !S.L.nodes.size && !S.L.groups.length;

// a panel on its own does not move: only its cards and days show a grab cursor
stage.addEventListener('pointermove', (event) => {
  if (S.drag || pan || !svgEl()) {
    return;
  }
  const panel = (event.target as Element).closest?.('[data-panel]');
  const id = panel?.getAttribute('data-panel');
  const still = !!id && alone() && !grabAt(laidPanel({ id, k: panelIndex(panel!, id) }), toSvg(event));
  stage.classList.toggle('still', still);
});

stage.addEventListener('pointerdown', (event) => {
  if (!svgEl() || pinch) {
    return;
  }
  // middle button or space + drag pans from anywhere
  if (event.button === 1 || (event.button === 0 && spaceHeld())) {
    return startPan(event, false);
  }
  if (event.button !== 0) {
    return;
  }
  const clicked = event.target as Element;
  const hit = clicked.closest('[data-handle],[data-node],[data-edge-label],[data-edge],[data-group],[data-panel]');
  const toggle = event.shiftKey || event.metaKey || event.ctrlKey;
  // empty canvas: drag pans, a click clears the selection, shift + drag selects with a rubber band
  if (!hit) {
    return event.shiftKey ? startMarquee(event) : startPan(event, true);
  }
  const nodeId = hit.getAttribute('data-node');
  if (toggle && nodeId !== null) {
    if (S.selection?.kind === 'node') {
      S.selectedNodes.add(S.selection.id);
    }
    S.selection = null;
    if (!S.selectedNodes.delete(nodeId)) {
      S.selectedNodes.add(nodeId);
    }
    app.rebuild(false);
    event.preventDefault();
    return;
  }
  // a node of a multi-selection: the whole selection moves together
  const together = nodeId !== null && S.selectedNodes.size > 1 && S.selectedNodes.has(nodeId);
  if (!together) {
    S.selectedNodes.clear();
  }
  const start = toSvg(event);
  const viewport = startDragViewport(svgEl()!);
  const snapDistance = snapInput.checked ? Math.min(GRID / 2, 5 / viewport.scale) : 0;
  let finish = commitLayout;
  let move: Move = () => {};
  const drag = drags();

  if (hit.hasAttribute('data-handle')) {
    const kind = hit.getAttribute('data-handle')!;
    const index = Number(hit.getAttribute('data-i'));
    if (S.selection?.kind === 'panel' && kind === 'part') {
      const id = S.selection.id;
      const handle = panelHandles(laidPanel(S.selection))[index];
      finish = () => commit(writePanelDrag(S.source, S.diagram, id, handle));
      move = drag.part(id, handle);
    } else if (S.selection?.kind === 'panel' && kind === 'resize') {
      const target: Target = { kind: 'panel', id: S.selection.id };
      const decl = panelDecl(S.selection)!;
      move = drag.panelSize(decl, laidPanel(S.selection)!.box);
      finish = () => {
        const { width, height } = decl.props;
        commit(setProp(setProp(S.source, target, 'width', width), target, 'height', height));
      };
    } else if (S.selection?.kind === 'node' && kind === 'resize') {
      move = drag.resize(S.selection.id);
    } else if (S.selection?.kind === 'edge') {
      if (kind === 'via' || kind === 'mid') {
        move = drag.via(S.selection.id, index, kind === 'mid' ? start : null);
      } else if (kind === 'end') {
        move = drag.port(S.selection.id, index === 0 ? 0 : 1);
      }
    }
  } else if (together) {
    move = drag.nodes([...S.selectedNodes]);
  } else if (hit.hasAttribute('data-node')) {
    const id = hit.getAttribute('data-node')!;
    S.selection = { kind: 'node', id };
    move = drag.centre(id, true, snapDistance);
  } else if (hit.hasAttribute('data-edge-label')) {
    const key = hit.getAttribute('data-edge-label')!;
    S.selection = { kind: 'edge', id: key };
    move = drag.label(key);
  } else if (hit.hasAttribute('data-edge')) {
    const key = hit.getAttribute('data-edge')!;
    S.selection = { kind: 'edge', id: key };
    move = drag.bend(key, start);
  } else if (hit.hasAttribute('data-panel')) {
    const id = hit.getAttribute('data-panel')!;
    S.selection = { kind: 'panel', id, k: panelIndex(hit, id) };
    const grabbed = grabAt(laidPanel(S.selection), start);
    if (grabbed) {
      // a card or a day: the drop rewrites the panel body
      finish = () => commit(writePanelDrag(S.source, S.diagram, id, grabbed));
      move = drag.part(id, grabbed);
    } else if (!alone()) {
      // a panel on its own is drawn the same wherever it sits: nothing to move
      move = drag.centre(id, false, snapDistance);
    }
  } else if (hit.hasAttribute('data-group')) {
    const id = hit.getAttribute('data-group')!;
    S.selection = { kind: 'group', id };
    move = drag.group(id);
  }

  S.drag = { move, finish, moved: false, start, viewport };
  stage.setPointerCapture(event.pointerId);
  app.rebuild(false);
  event.preventDefault();
});

/** select the nodes a rubber band from the pointer touches, adding to the selection */
function startMarquee(event: PointerEvent) {
  const start = toSvg(event);
  const before = new Set(S.selectedNodes);
  if (S.selection?.kind === 'node') {
    before.add(S.selection.id);
  }
  const move: Move = (point) => {
    const band = {
      x: Math.min(start.x, point.x),
      y: Math.min(start.y, point.y),
      w: Math.abs(point.x - start.x),
      h: Math.abs(point.y - start.y),
    };
    S.drag!.marquee = band;
    S.selection = null;
    S.selectedNodes.clear();
    for (const id of before) {
      S.selectedNodes.add(id);
    }
    for (const node of S.L.nodes.values()) {
      const touches =
        node.x < band.x + band.w && node.x + node.w > band.x && node.y < band.y + band.h && node.y + node.h > band.y;
      if (touches) {
        S.selectedNodes.add(node.id);
      }
    }
  };
  const finish = () => {
    collapseNodeSelection();
    app.rebuild(false);
  };
  S.drag = { move, finish, moved: false, start, viewport: startDragViewport(svgEl()!) };
  stage.setPointerCapture(event.pointerId);
  event.preventDefault();
}

stage.addEventListener('pointermove', (event) => {
  if (pan) {
    const dx = event.clientX - pan.x;
    const dy = event.clientY - pan.y;
    if (!pan.moved && Math.hypot(dx, dy) < 3) {
      return;
    }
    pan.moved = true;
    stage.scrollLeft = pan.left - dx;
    stage.scrollTop = pan.top - dy;
    return;
  }
  if (!S.drag) {
    return;
  }
  const point = toSvg(event);
  const delta = { x: point.x - S.drag.start.x, y: point.y - S.drag.start.y };
  if (!S.drag.moved && Math.hypot(delta.x, delta.y) < 3) {
    return;
  }
  S.drag.moved = true;
  stage.classList.add('dragging');
  S.drag.feedback = S.drag.move(point, delta, event) || undefined;
  // one redraw per frame, however fast the pointer reports
  frame ||= requestAnimationFrame(() => {
    frame = 0;
    app.rebuild(false);
  });
});

function endDrag() {
  if (pan) {
    const { moved, clear } = pan;
    pan = null;
    stage.classList.remove('panning');
    if (!moved && clear && (S.selection || S.selectedNodes.size)) {
      S.selection = null;
      S.selectedNodes.clear();
      app.rebuild(false);
    }
    return;
  }
  stopDrag();
}

/** drop the drag in progress without finishing it */
export function cancelDrag(): void {
  S.drag = null;
  cancelAnimationFrame(frame);
  frame = 0;
  stage.classList.remove('dragging');
}

function stopDrag() {
  if (!S.drag) {
    return;
  }
  const { moved, finish, feedback } = S.drag;
  cancelDrag();
  if (moved && !feedback?.atOrigin) {
    finish();
  } else {
    // Discard temporary pins after a click or after returning to the starting position.
    app.rebuild();
  }
}
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);
