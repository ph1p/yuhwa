/** Element edits: delete, group and add a node. */
import { addNode, groupNodes, removeElement, writeLayout, type Point } from 'yuhwa';
import { drags, snap } from './canvas-options.ts';
import { stage, status } from './dom.ts';
import { commit, freeId, setSource } from './edits.ts';
import { editLabelInline } from './inspector/fields.ts';
import { app, S } from './state.ts';

/** Delete the selected element from the source; refused when it shares a line it can't be cut from. */
export function deleteSelection(): void {
  if (!S.selection) {
    return;
  }
  const { kind, id } = S.selection;
  const next = removeElement(S.source, { kind, id }, S.diagram);
  if (next === S.source) {
    return status(`this ${kind} cannot be deleted here, edit the source`);
  }
  S.selection = null;
  commit(next);
  status(`${kind} ${id} deleted`);
}

export function groupSelection(): void {
  const id = freeId('group');
  const next = groupNodes(S.source, id, S.selectedNodes, S.diagram);
  if (next === S.source) {
    return;
  }
  S.selectedNodes.clear();
  S.selection = { kind: 'group', id };
  commit(next);
}

/**
 * Add a node (linked from `from`, inside `group`), select it and open its label.
 * `at`: pin its centre there, in one undo step with the insert.
 */
export function addNodeAt(opts: { from?: string; group?: string }, at?: Point): void {
  const id = freeId('node');
  const next = addNode(S.source, { id, label: 'New node', ...opts }, S.diagram);
  if (next === S.source) {
    return status('cannot add a node here');
  }
  S.selectedNodes.clear();
  S.selection = { kind: 'node', id };
  commit(next);
  if (at && S.L.nodes.has(id)) {
    const { entry: override, w: width, h: height } = drags().pinned(id, true);
    override.x = Math.round(snap(at.x) - width / 2);
    override.y = Math.round(snap(at.y) - height / 2);
    // the same undo step as the insert
    setSource(writeLayout(S.source, S.diagram.layout, S.diagram), false);
    app.rebuild(true);
  }
  const element = stage.querySelector(`[data-node="${CSS.escape(id)}"]`);
  if (element) {
    editLabelInline({ kind: 'node', id }, element);
  }
}
