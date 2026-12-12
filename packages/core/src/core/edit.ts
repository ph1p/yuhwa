/**
 * Helpers that rewrite yuhwa source text in place. Editors use them so that
 * drags and inspector changes end up as small, readable diffs in the source.
 * The implementations live in `edit/`.
 */
export type { Target } from './edit/text.ts';
export { formatLayout, writeLayout } from './edit/layout.ts';
export { setLabel, setProp, setSetting } from './edit/props.ts';
export { editPart, setPartTone, writePanelDrag } from './edit/panel.ts';
export { addEdge, addNode, groupNodes } from './edit/add.ts';
export { removeElement } from './edit/remove.ts';
export { editingOf, editingFor, panelHandles } from './edit/editing.ts';
