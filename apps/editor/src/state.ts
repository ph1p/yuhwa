/** The editor's shared state and the selection helpers that read it. */
import { type Box, type Diagram, type Layout, type Point, type Target } from 'yuhwa';
import { type BoxDragFeedback, type Move } from './drag.ts';
import { type UndoStep } from './edits.ts';
import { type HostMessage } from './host.ts';
import { type Spacing } from './spacing.ts';

/** k: which of the declarations sharing the id (0 when unset) */
export type Sel = (Target & { k?: number }) | null;
// several files: the open one is `current`, its text lives in `source`;
// `import "./other.yu"` reads the others
export const MAIN = 'main.yu';

export type DragViewport = {
  initial: Box;
  bounds: Box;
  scale: number;
  leading: Point;
  trailing: Point;
  scrollShift: Point;
};

type Drag = {
  finish: () => void;
  move: Move;
  moved: boolean;
  start: Point;
  viewport: DragViewport;
  feedback?: BoxDragFeedback;
  /** the rubber band of a shift-drag on empty canvas */
  marquee?: Box;
};

/** the editor's shared state: one object, so every module reads and writes the same values */
export const S: {
  source: string;
  diagram: Diagram;
  L: Layout;
  selection: Sel;
  selectedNodes: Set<string>;
  /** the spacing field under the pointer or in focus: its spaces are shaded on the canvas */
  spacing: Spacing | null;
  /** 0 = fit */
  zoom: number;
  files: Record<string, string>;
  current: string;
  drag: Drag | null;
} = {
  source: '',
  diagram: undefined as unknown as Diagram,
  L: undefined as unknown as Layout,
  selection: null,
  selectedNodes: new Set(),
  spacing: null,
  zoom: 0,
  files: { [MAIN]: '' },
  current: MAIN,
  drag: null,
};
export const histories: Map<string, { undo: UndoStep[]; redo: UndoStep[] }> = new Map();
export const selKey = (selection: Sel): string =>
  selection ? `${selection.kind}:${selection.id}${selection.k ? `#${selection.k}` : ''}` : '';

/** the k-th of `list` with the selection's id */
const nth = <T>(list: T[], id: (item: T) => string, selection: { id: string; k?: number }) => {
  let skip = selection.k ?? 0;
  for (const item of list) {
    if (id(item) === selection.id && !skip--) {
      return item;
    }
  }
  return undefined;
};
export const panelDecl = (selection: { id: string; k?: number }): Diagram['panels'][number] | undefined =>
  nth(S.diagram.panels, (panel) => panel.id, selection);
export const laidPanel = (selection: { id: string; k?: number }): Layout['panels'][number] | undefined =>
  nth(S.L.panels, (panel) => panel.decl.id, selection);

/**
 * What main.ts does for the other modules. It fills these in at start-up, so
 * the inspector can commit an edit without importing main.ts back.
 */
export const app: {
  rebuild(reparse?: boolean): void;
  commit(next: string): void;
  commitLayout(): void;
  deleteSelection(): void;
  groupSelection(): void;
  addNodeAt(opts: { from?: string; group?: string }, at?: Point): void;
  /** a message from the host after the project */
  receive(message: Exclude<HostMessage, { type: 'project' }>): void;
} = {
  rebuild: unset,
  commit: unset,
  commitLayout: unset,
  deleteSelection: unset,
  groupSelection: unset,
  addNodeAt: unset,
  receive: unset,
};

function unset(): never {
  throw new Error('editor: app hooks are not installed yet');
}
