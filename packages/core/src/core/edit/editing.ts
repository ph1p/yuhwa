/**
 * What an editor can do with a panel: its drag handles, the parts it lists
 * and the edits to them. A plugin's kind carries these itself; the built-in
 * kinds keep them in `plugins/editing.ts`, which only code that edits pulls in.
 */
import { PANELS } from '../registry.ts';
import { guarded } from '../plugin/guarded.ts';
import type { PanelEditing, PanelKind } from '../plugin/types.ts';
import type { LaidPanel, PanelHandle } from '../types.ts';
import { BUILTIN_EDITING } from '../../plugins/editing.ts';

const builtinByName = new Map(BUILTIN_EDITING.map(([kind, editing]) => [kind.name, { kind, editing }]));
const editingCache = new WeakMap<PanelKind, PanelEditing>();
const handleCache = new WeakMap<LaidPanel, PanelHandle[]>();

/** the editing half of a registered panel kind */
export function editingOf(kind: PanelKind): PanelEditing {
  let editing = editingCache.get(kind);
  if (!editing) {
    const builtin = builtinByName.get(kind.name);
    // `use` registers a guarded copy of each kind but never wraps `parse`, so
    // it tells a built-in kind apart from a plugin's replacement of it
    editing =
      builtin && builtin.kind.parse === kind.parse
        ? guarded({ name: kind.name, panels: [{ ...builtin.kind, ...builtin.editing }] }).panels[0]
        : kind;
    editingCache.set(kind, editing);
  }
  return editing;
}

/** the editing half of the panel kind named `name`, if one is registered */
export function editingFor(name: string): PanelEditing | undefined {
  const kind = PANELS.get(name);
  return kind && editingOf(kind);
}

/** a laid-out panel's draggable points, in diagram coordinates */
export function panelHandles(panel: LaidPanel): PanelHandle[] {
  let handles = handleCache.get(panel);
  if (!handles) {
    const decl = panel.decl;
    handles = (!decl.failed && editingFor(decl.kind)?.handles?.(decl.data, panel.inner, panel.ctx)) || [];
    handleCache.set(panel, handles);
  }
  return handles;
}
