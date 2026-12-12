/** Resetting and relabelling on the canvas: right-click and double-click. */
import { panelHandles, setProp, type Target } from 'yuhwa';
import { addNodeAt } from './actions.ts';
import { stage, toSvg } from './dom.ts';
import { commit, commitLayout } from './edits.ts';
import { editLabelInline } from './inspector/fields.ts';
import { laidPanel, S } from './state.ts';

/** a waypoint handle drops that waypoint, an end handle goes back to auto */
function resetEdgeHandle(key: string, handle: Element): boolean {
  const override = S.diagram.layout.edges[key];
  const index = Number(handle.getAttribute('data-i'));
  if (!override) {
    return false;
  }
  if (handle.getAttribute('data-handle') === 'via' && override.via) {
    override.via.splice(index, 1);
    if (!override.via.length) {
      delete override.via;
    }
  } else if (handle.getAttribute('data-handle') === 'end' && override.ports) {
    override.ports[index] = 'auto';
  } else {
    return false;
  }
  commitLayout();
  return true;
}

// right-click: on a handle it resets that handle, on a bent edge it drops every waypoint
stage.addEventListener('contextmenu', (event) => {
  const clicked = event.target as Element;
  const handle = clicked.closest('[data-handle]');
  if (S.selection?.kind === 'edge' && handle) {
    if (resetEdgeHandle(S.selection.id, handle)) {
      event.preventDefault();
    }
    return;
  }
  const key = clicked.closest('[data-edge]')?.getAttribute('data-edge');
  const override = key ? S.diagram.layout.edges[key] : undefined;
  if (!key || !override?.via) {
    return;
  }
  event.preventDefault();
  delete override.via;
  S.selectedNodes.clear();
  S.selection = { kind: 'edge', id: key };
  commitLayout();
});

stage.addEventListener('dblclick', (event) => {
  if (event.shiftKey) {
    return;
  }
  const clicked = event.target as Element;
  const handle = clicked.closest('[data-handle]');
  const label = clicked.closest('[data-edge-label]');
  if (S.selection?.kind === 'panel' && handle?.getAttribute('data-handle') === 'part') {
    const id = S.selection.id;
    const laid = laidPanel(S.selection);
    const part = laid && panelHandles(laid)[Number(handle.getAttribute('data-i'))]?.part;
    const override = S.diagram.layout.panels?.[id];
    if (!part || !override?.parts?.[part]) {
      return;
    }
    delete override.parts[part];
    if (!Object.keys(override.parts).length) {
      delete override.parts;
    }
    commitLayout();
  } else if (S.selection?.kind === 'panel' && handle?.getAttribute('data-handle') === 'resize') {
    const target: Target = { kind: 'panel', id: S.selection.id };
    commit(setProp(setProp(S.source, target, 'width', null), target, 'height', null));
  } else if (S.selection?.kind === 'edge' && handle) {
    resetEdgeHandle(S.selection.id, handle);
  } else if (!handle) {
    const hit = label ?? clicked.closest('[data-node],[data-edge],[data-group],[data-panel]');
    // double-click the empty canvas: a new node there
    if (!hit) {
      return addNodeAt({}, toSvg(event));
    }
    const [kind, id] = label
      ? (['edge', label.getAttribute('data-edge-label')!] as const)
      : (['node', 'edge', 'group', 'panel'] as const)
          .map((candidate) => [candidate, hit.getAttribute(`data-${candidate}`)] as const)
          .find(([, value]) => value !== null)!;
    // an edge without a label: put the input where the label will go
    const at = kind === 'edge' && !label ? (stage.querySelector(`[data-edge-label="${CSS.escape(id!)}"]`) ?? hit) : hit;
    editLabelInline({ kind, id: id! }, at);
  }
});
