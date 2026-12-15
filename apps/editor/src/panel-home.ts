/**
 * Edit a panel where it is written. An imported panel carries no source refs
 * in the open file (there is no override syntax for a panel body), so its
 * edits go to the file it is imported from.
 */
import {
  dropPartOffset,
  setLabel,
  setProp,
  writePanelDrag,
  writePanelDrop,
  type Diagram,
  type PanelDecl,
  type PanelHandle,
} from 'yuhwa';
import { commit, commitFiles } from './edits.ts';
import { parseFile } from './session.ts';
import { panelDecl, S } from './state.ts';

/** a panel picked on the canvas: its id, and which one when several share it */
type PanelPick = { id: string; k?: number };

export interface PanelHome {
  /** the file the panel is written in */
  file: string;
  /** the panel's id in `source`: an import alias may rename it in the open file */
  id: string;
  /** the text of the file the panel is written in */
  source: string;
  /** `source` parsed on its own: its panel carries the refs edits need */
  diagram: Diagram;
  /** the panel there, with its refs; undefined when it cannot be found */
  decl: PanelDecl | undefined;
  /** write the edited `source` back and redraw */
  commit(next: string): void;
}

/** the last home file parsed, for the diagram it was parsed beside: the inspector asks again on every render */
let parsed: { base: Diagram; file: string; diagram: Diagram } | undefined;

/** the home file parsed on its own; a new open diagram means some tab may have changed */
function parseHome(file: string, source: string): Diagram {
  if (parsed?.base !== S.diagram || parsed.file !== file) {
    parsed = { base: S.diagram, file, diagram: parseFile(file, source) };
  }
  return parsed.diagram;
}

/** where the selected panel is written: the open file, or the tab it is imported from */
export function panelHome(selection: PanelPick): PanelHome {
  const decl = panelDecl(selection);
  const home = decl?.home;
  const source = home && S.files[home.file];
  if (!home || source === undefined || home.file === S.current) {
    return { file: S.current, id: selection.id, source: S.source, diagram: S.diagram, decl, commit };
  }
  const diagram = parseHome(home.file, source);
  return {
    file: home.file,
    id: home.id,
    source,
    diagram,
    // its own panel, not one it imports under the same id
    decl: diagram.panels.find((panel) => panel.id === home.id && !panel.home),
    commit: (next) => commitFiles({ [home.file]: next }),
  };
}

/** set (or with null, remove) props in one edit, such as a resize's width and height */
export function setPanelProps(selection: PanelPick, props: Record<string, string | null>): void {
  const home = panelHome(selection);
  let next = home.source;
  for (const [key, value] of Object.entries(props)) {
    next = setProp(next, { kind: 'panel', id: home.id }, key, value);
  }
  home.commit(next);
}

/** rewrite the panel's title */
export function setPanelLabel(selection: PanelPick, text: string): void {
  const home = panelHome(selection);
  home.commit(setLabel(home.source, { kind: 'panel', id: home.id }, text, home.diagram));
}

/**
 * Finish dragging one of the panel's parts. A drop that rewrites the body (a
 * card moved to another column) is written where the panel is; one that only
 * nudges a part stays in the open file's `layout { }`, which draws it.
 */
export function commitPanelDrag(selection: PanelPick, handle: PanelHandle): void {
  const home = panelHome(selection);
  const offset = S.diagram.layout.panels?.[selection.id]?.parts?.[handle.part];
  const next = home.file !== S.current && offset && writePanelDrop(home.source, home.diagram, home.id, handle, offset);
  if (next) {
    // the drop is written where the panel is: an earlier nudge saved in the open file goes too, in one undo step
    return commitFiles({
      [S.current]: dropPartOffset(S.source, S.diagram, selection.id, handle.part),
      [home.file]: next,
    });
  }
  commit(writePanelDrag(S.source, S.diagram, selection.id, handle));
}
