/**
 * Edit an element where it is written. An imported panel carries no source
 * refs in the open file (there is no override syntax for a panel body), so its
 * edits go to the file it is imported from; everything else is edited in the
 * open file.
 */
import {
  dropPartOffset,
  setLabel,
  setProps,
  writePanelDrag,
  writePanelDrop,
  type Diagram,
  type PanelHandle,
  type Target,
} from 'yuhwa';
import { commit, commitFiles } from './edits.ts';
import { parseFile } from './session.ts';
import { panelDecl, S, type Sel } from './state.ts';

/** an element picked in the editor: `k` tells apart panels that share an id */
type Pick = NonNullable<Sel>;

type Decl =
  | NonNullable<ReturnType<Diagram['nodes']['get']>>
  | NonNullable<ReturnType<Diagram['groups']['get']>>
  | Diagram['edges'][number]
  | Diagram['panels'][number];

export interface EditHome {
  /** the file the element is written in */
  file: string;
  /** the element as `source` names it: an import alias may rename a panel in the open file */
  target: Target;
  /** the text of the file the element is written in */
  source: string;
  /** `source` parsed on its own: its declaration carries the refs edits need */
  diagram: Diagram;
  /** the declaration there, with its refs; undefined when it cannot be found */
  decl: Decl | undefined;
  /** write the edited `source` back and redraw */
  commit(next: string): void;
}

/** the picked element's declaration in the open diagram */
function declIn(pick: Pick): Decl | undefined {
  const diagram = S.diagram;
  switch (pick.kind) {
    case 'node':
      return diagram.nodes.get(pick.id);
    case 'group':
      return diagram.groups.get(pick.id);
    case 'panel':
      return panelDecl(pick);
    default:
      return diagram.edges.find((edge) => edge.key === pick.id);
  }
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

/** where the picked element is written: the open file, or the tab an imported panel comes from */
export function editHome(pick: Pick): EditHome {
  const decl = declIn(pick);
  const home = decl && 'home' in decl ? decl.home : undefined;
  const source = home && S.files[home.file];
  if (!home || source === undefined || home.file === S.current) {
    const target = { kind: pick.kind, id: pick.id };
    return { file: S.current, target, source: S.source, diagram: S.diagram, decl, commit };
  }
  const diagram = parseHome(home.file, source);
  return {
    file: home.file,
    target: { kind: 'panel', id: home.id },
    source,
    diagram,
    // its own panel, not one it imports under the same id
    decl: diagram.panels.find((panel) => panel.id === home.id && !panel.home),
    commit: (next) => commitFiles({ [home.file]: next }),
  };
}

/** set (or with null, remove) props in one edit, such as a resize's width and height */
export function writeProps(pick: Pick, props: Record<string, string | null>): void {
  const home = editHome(pick);
  home.commit(setProps(home.source, home.target, props));
}

/** rewrite the element's label (a panel's title) */
export function writeLabel(pick: Pick, text: string): void {
  const home = editHome(pick);
  home.commit(setLabel(home.source, home.target, text, home.diagram));
}

/**
 * Finish dragging one of a panel's parts. A drop that rewrites the body (a
 * card moved to another column) is written where the panel is; one that only
 * nudges a part stays in the open file's `layout { }`, which draws it.
 */
export function commitPanelDrag(pick: Pick, handle: PanelHandle): void {
  const home = editHome(pick);
  const offset = S.diagram.layout.panels?.[pick.id]?.parts?.[handle.part];
  const next =
    home.file !== S.current && offset && writePanelDrop(home.source, home.diagram, home.target.id, handle, offset);
  if (next) {
    // the drop is written where the panel is: an earlier nudge saved in the open file goes too, in one undo step
    return commitFiles({ [S.current]: dropPartOffset(S.source, S.diagram, pick.id, handle.part), [home.file]: next });
  }
  commit(writePanelDrag(S.source, S.diagram, pick.id, handle));
}
