/**
 * What an editor can do with a panel: its drag handles, the parts it lists
 * and the edits to them. A plugin's kind carries these itself; the built-in
 * kinds keep them in `plugins/editing.ts`, which only code that edits pulls in.
 */
import { PANELS } from '../registry.ts';
import { guardedPanel, originalOf } from '../plugin/guarded.ts';
import type { PanelEditing, PanelKind } from '../plugin/types.ts';
import type { LaidPanel, PanelHandle } from '../types.ts';
import { BUILTIN_EDITING } from '../../plugins/editing.ts';

const editingCache = new WeakMap<PanelKind, PanelEditing>();
// a LaidPanel lives until the next layout, so its handles are worked out once
const handleCache = new WeakMap<LaidPanel, PanelHandle[]>();

/** the editing half of a registered panel kind: a built-in's from `BUILTIN_EDITING`, a plugin's own otherwise */
export function editingOf(kind: PanelKind): PanelEditing {
  let editing = editingCache.get(kind);
  if (!editing) {
    const builtin = BUILTIN_EDITING.get(originalOf(kind));
    editing = builtin ? guardedPanel(kind.name, { name: kind.name, ...builtin } as PanelKind) : kind;
    editingCache.set(kind, editing);
  }
  return editing;
}

/** the editing half of the panel kind named `name`, if one is registered */
export function editingFor(name: string): PanelEditing | undefined {
  const kind = PANELS.get(name);
  return kind && editingOf(kind);
}

/** a laid-out panel's draggable points, in diagram coordinates; none for no panel */
export function panelHandles(panel: LaidPanel | undefined): PanelHandle[] {
  if (!panel) {
    return [];
  }
  let handles = handleCache.get(panel);
  if (!handles) {
    const decl = panel.decl;
    handles = (!decl.failed && editingFor(decl.kind)?.handles?.(decl.data, panel.inner, panel.ctx)) || [];
    handleCache.set(panel, handles);
  }
  return handles;
}
