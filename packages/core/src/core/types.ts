import type { PanelCtx, PanelOption } from './plugin.ts';
import type { Theme } from './theme.ts';
import type { TextBlock } from './metrics.ts';
export type Direction = 'right' | 'down' | 'left' | 'up';
export type Curve = 'smooth' | 'orthogonal' | 'straight';
export type Side = 'top' | 'right' | 'bottom' | 'left';
export type LineStyle = 'solid' | 'dashed' | 'dotted' | 'thick';
export type Props = Record<string, string>;

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * What kind of problem a diagnostic reports. Stable across releases, so tools
 * can filter or count findings without matching message text:
 *
 * - `syntax`: the parser could not read a line (an error)
 * - `parse`: the parser read a line but dropped or doubted part of it
 * - `lint`: an unknown prop, setting or value
 * - `layout`: a layout request that cannot be met
 * - `limit`: an input limit was hit, so part of the diagram was cut
 * - `convert`: Mermaid or JSON input that did not carry over
 * - `unsupported-diagram`: a Mermaid diagram type yuhwa cannot draw
 * - `unformatted`: `yuhwa lint` found the file unformatted
 * - `overflow`, `overlap`: text past its box, or over other text, in the
 *   drawn SVG (`checkFit`, `yuhwa check --fit`)
 *
 * `yuhwa lint` findings (`tidy`) carry their own codes, such as `unused-class`.
 */
export type DiagnosticCode =
  | 'syntax'
  | 'parse'
  | 'lint'
  | 'layout'
  | 'limit'
  | 'convert'
  | 'unsupported-diagram'
  | 'unformatted'
  | 'overflow'
  | 'overlap';

export interface Diagnostic {
  line: number; // 1-based
  message: string;
  severity: 'error' | 'warning';
  /** stable id for the finding kind: a `DiagnosticCode`, or a `yuhwa lint` code such as `unused-class` */
  code?: DiagnosticCode | (string & {});
}

/** Where a statement lives in the source, so tools can edit it in place. */
export interface SourceRef {
  line: number; // 0-based line index
  /** char range of the `[...]` props block on that line, if present */
  props?: [number, number];
  /** char offset where a props block could be inserted */
  insertAt: number;
  /** text to put before a newly inserted props block (edges without a colon need ":") */
  prefix?: string;
  /**
   * the statement came from a variable or a component call: `line` is right
   * for messages, but the text there is not what was parsed, so edits must
   * not splice into it
   */
  generated?: boolean;
  /** props written on indented `key: value` lines below the statement: key → 0-based line */
  propLines?: Record<string, number>;
  /** groups: the 0-based line of the `}` that closes the block */
  end?: number;
}

/** Where a label sits in the source, so editors can rewrite it in place. */
export interface LabelRef {
  line: number; // 0-based line index
  /** char offset where a missing label goes */
  at: number;
  /** char range of the current label text (quotes included), if there is one */
  range?: [number, number];
  /** an edge statement without a colon: a new label needs `:` first */
  colon?: false;
  /** `group "Label" {` derived its id from the label: keep that id when the label changes */
  id?: string;
  /** see SourceRef.generated */
  generated?: boolean;
}

/** `def name(a, b: x) { ... }`: lines stamped out by `name(1, 2)` */
export interface Component {
  name: string;
  params: { name: string; default?: string }[];
  /** dedented body; `${param}` marks where arguments go */
  body: string[];
}

export interface NodeDecl {
  id: string;
  label: string;
  props: Props;
  classes: string[];
  group?: string;
  /** declared only through an edge reference */
  implicit: boolean;
  /** rich text lines from a `{ ... }` block after the node (dedented) */
  body?: string[];
  /** 0-based inclusive line range of that block */
  bodyLines?: [number, number];
  ref?: SourceRef;
  labelRef?: LabelRef;
  /** the 0-based line each `[prop]` was last written on, for messages: `ref` is only the latest declaration */
  propAt?: Record<string, number>;
}

export interface EdgeDecl {
  key: string;
  from: string;
  to: string;
  label?: string;
  startHead: boolean;
  endHead: boolean;
  line: LineStyle;
  props: Props;
  classes: string[];
  ref?: SourceRef;
  labelRef?: LabelRef;
}

export interface GroupDecl {
  id: string;
  label: string;
  props: Props;
  classes?: string[];
  parent?: string;
  ref?: SourceRef;
  labelRef?: LabelRef;
}

export interface NodeOverride {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}

export interface EdgeOverride {
  via?: Point[];
  label?: Point;
  ports?: [Side | 'auto', Side | 'auto'];
}

export type AlignSide = 'center' | 'left' | 'right' | 'top' | 'bottom';

export interface Align {
  side: AlignSide;
  ids: string[];
  /**
   * set by a group's lone `align: side`: the ids are that group's members,
   * which line up inside it and keep their ranks
   */
  within?: string;
}

export interface LayoutOverrides {
  nodes: Record<string, NodeOverride>;
  edges: Record<string, EdgeOverride>;
  /** `rank a b c`: node sets kept in the same rank (row or column) */
  ranks?: string[][];
  /** `align left a b g`: nodes or groups lined up on one edge or centre line */
  aligns?: Align[];
  /** panel pins and part nudges, by panel id */
  panels?: Record<string, PanelOverride>;
}

export interface PanelOverride {
  /** `flow at x y`: pinned top-left corner */
  at?: Point;
  /** `flow c3 by 24` / `flow c3 by 24 -6`: per-part nudges; one-axis parts keep their number in x */
  parts?: Record<string, Point>;
}

export interface Diagram {
  settings: Props;
  nodes: Map<string, NodeDecl>;
  edges: EdgeDecl[];
  groups: Map<string, GroupDecl>;
  classes: Record<string, Props>;
  /** 0-based line where each class was (last) defined */
  classLines?: Record<string, number>;
  /** 0-based line where each `$variable` and `def` component was (last) defined */
  varLines?: Record<string, number>;
  defLines?: Record<string, number>;
  /** variables (`$x`) and components (`f`) this file uses, for `yuhwa lint` */
  used?: Set<string>;
  layout: LayoutOverrides;
  /** 0-based inclusive line range of the `layout { ... }` block */
  layoutBlock?: [number, number];
  /** extra diagram panels (sequence, timeline, chart, …) next to the graph */
  panels: PanelDecl[];
  /** files pulled in with `import`, resolved paths in order */
  imports?: string[];
  /**
   * names this file offers to importers (`export api`, `export .svc`); when
   * absent everything is importable. Classes carry their leading dot.
   */
  exports?: string[];
  /**
   * settings this file shares with importers (`export theme: midnight`).
   * Other settings stay in their file: importing never takes them.
   */
  sharedSettings?: string[];
  /** `$name: value` variables, by name without the `$` */
  vars?: Record<string, string>;
  /** `def` components by name */
  defs?: Record<string, Component>;
  /** `theme name extends base` definitions: flat props (see `THEME_KEYS`) by theme name */
  themes?: Record<string, Props>;
  /** free space for plugin statements to keep what they parsed, keyed by plugin */
  data?: Record<string, unknown>;
  diagnostics: Diagnostic[];
}

/** `sequence checkout "Checkout" [props] { ... }`: a panel drawn by a plugin */
export interface PanelDecl {
  kind: string;
  id: string;
  label?: string;
  props: Props;
  /** dedented body lines */
  body: string[];
  /** what the panel plugin's `parse` returned */
  data: unknown;
  /** its `parse` threw: the panel is drawn empty and its kind is not asked again */
  failed?: true;
  /** 0-based line range of the block, absent when imported */
  lines?: [number, number];
  /**
   * 0-based source line of `body[0]`, when each body line is one source line
   * (blank and comment lines around the body are not in it): absent when the
   * body cannot be edited in place
   */
  bodyAt?: number;
  /** where the header's `[...]` props sit, for editors */
  ref?: SourceRef;
  labelRef?: LabelRef;
  /**
   * an imported panel: the file it is written in and its id there (an import
   * alias renames it), so editors can edit it in that file
   */
  home?: { file: string; id: string };
}

/** a part of a panel an editor offers a color for */
export interface PanelPart {
  id: string;
  label: string;
  /** what it is, for grouping: `participant`, `message`, `event`, … */
  kind: string;
  /** how deep it nests, for parts that form a tree: 0 at the top */
  depth?: number;
  tone?: string;
  /** false: the part takes no color, so editors offer no palette for it */
  color?: false;
  /**
   * what an editor can set through the kind's `editPart`, by key, as for a
   * panel's `options`: a select of the values, `'text'`, `'flag'` (`true` or
   * empty), `'date'` (`YYYY-MM-DD`), `'number'` or `'color'`. `text` is the
   * part's own text. `editPart` is only asked to set these keys and `color`.
   * Older forms still read: an empty list is `'text'`, `['', 'true']` a flag.
   */
  fields?: Record<string, PanelOption>;
  /** the current value of each field */
  values?: Props;
  /** the moves `editPart` takes for this part */
  actions?: PartAction[];
  /** what its `add` action adds, e.g. `card` */
  adds?: string;
}

/** `add` on a part adds a child (a card to a column) */
export type PartAction = 'up' | 'down' | 'remove' | 'add';

/** one edit to a panel part; `add` without an id adds a top-level part */
export type PartEdit =
  | { op: 'set'; id: string; key: string; value: string | null }
  | { op: 'up' | 'down' | 'remove'; id: string }
  | { op: 'add'; id?: string };

/** a panel body after a part edit, and the id the edited (or added) part has now */
export interface PartChange {
  body: string[];
  id?: string;
}

export interface LaidPanel {
  decl: PanelDecl;
  /** outer box including the frame and title */
  box: Box;
  /** content area handed to the plugin */
  inner: Box;
  /** this panel's part offsets from the layout block */
  offsets: Record<string, Point>;
  /** what the plugin got in `measure`; `render` and `handles` get the same one (see `panelHandles`) */
  ctx: PanelCtx;
}

/**
 * A draggable point inside a panel. Dragging it changes the offset stored as
 * `panel part by dx dy` in the layout block; `axis` limits the drag.
 */
export interface PanelHandle {
  part: string;
  x: number;
  y: number;
  /**
   * the direction the handle moves in; default `xy`. A one-axis handle's
   * offset is a single number, the distance along that axis, stored in `x`,
   * so it keeps meaning the same thing when the plugin turns its drawing.
   */
  axis?: 'x' | 'y' | 'xy';
  /** Rewrite existing body values from the final pixel offset, when the handle represents data. */
  editPosition?(body: string[], offset: Point): string[] | null;
  /**
   * Header props to write from the final pixel offset, when the handle shapes
   * the panel (a `null` value removes the prop); null keeps the offset in the
   * layout block.
   */
  editProps?(offset: Point): Record<string, string | null> | null;
  /** tooltip, e.g. "move commit" */
  title?: string;
  /**
   * where the thing the handle moves is drawn (a card, a day), in the same
   * coordinates as `x`/`y`: an editor starts this handle's drag from a press
   * anywhere in them, without selecting the panel first. A drop that
   * `editPosition` refuses is dropped too, never kept as a layout offset.
   */
  areas?: Box[];
}

export type ShapeName =
  | 'box'
  | 'rounded'
  | 'pill'
  | 'circle'
  | 'ellipse'
  | 'diamond'
  | 'hexagon'
  | 'cylinder'
  | 'parallelogram'
  | 'document'
  | 'note'
  | 'plain'
  // a shape a plugin registered
  | (string & {});

export interface LaidNode extends Box {
  id: string;
  decl: NodeDecl;
  shape: ShapeName;
  style: ResolvedNodeStyle;
  pinned: boolean;
}

export interface LaidGroup extends Box {
  id: string;
  decl: GroupDecl;
  depth: number;
  style: { fill: string; stroke: string; text: string; dash: string | null };
  /** the label's lines, when it wraps (or has `\n`) */
  lines?: string[];
  /** header height when it is taller than one line (default GROUP_HEADER) */
  header?: number;
  /** line height of `lines` */
  lineHeight?: number;
  /** set on a swimlane: its place among the lanes and where its header strip sits */
  lane?: { index: number; count: number; side: Side };
}

export interface LaidEdge {
  key: string;
  decl: EdgeDecl;
  /** SVG path data for the line */
  d: string;
  /** polyline approximation of the drawn path (for hit tests, bounds, labels) */
  samples: Point[];
  start: Point;
  end: Point;
  sides: [Side, Side];
  /** the points the route passes through, incl. user waypoints */
  via: Point[];
  manualVia: boolean;
  /** bounding box of the label (and caption); `pill` is the box behind the label text */
  label?: {
    text: string;
    caption?: string;
    x: number;
    y: number;
    w: number;
    h: number;
    anchor: Point;
    pill: { w: number; h: number };
    /** line height of the label text and of the caption */
    lineHeight: number;
    captionLineHeight: number;
    rotate: boolean;
  };
  heads: { at: Point; angle: number; kind: HeadKind }[];
  style: ResolvedEdgeStyle;
}

export type HeadKind = 'arrow' | 'open' | 'dot' | 'diamond' | 'bar' | 'none' | (string & {});

export interface ResolvedNodeStyle {
  fill: string;
  stroke: string;
  text: string;
  sub: string;
  strokeWidth: number;
  dash: string | null;
  radius: number;
  fontSize: number;
  fontWeight: number;
  /** card body: text color, font size, weight and row height (× bodySize) */
  body: string;
  bodySize: number;
  bodyWeight: number;
  lineHeight: number;
  italic: boolean;
  /** the `font` prop as a stack (unset: the theme's), and whether the label is monospace */
  family?: string;
  mono: boolean;
  shadow: boolean;
  opacity: number;
}

export interface ResolvedEdgeStyle {
  stroke: string;
  width: number;
  dash: string | null;
  curve: Curve;
  text: string;
  /** label font: `font-size`, `font-weight`, `italic`, `font` */
  fontSize: number;
  fontWeight: number;
  italic: boolean;
  family?: string;
  mono: boolean;
  labelBg: string;
  flow: boolean;
  opacity: number;
}

export interface Layout {
  nodes: Map<string, LaidNode>;
  groups: LaidGroup[];
  edges: LaidEdge[];
  bounds: Box;
  direction: Direction;
  theme: Theme;
  /** measured label text per node id */
  blocks: Map<string, TextBlock>;
  /** strips reserved for plugin decorations */
  decor: { name: string; value: string; area: Box }[];
  panels: LaidPanel[];
}
