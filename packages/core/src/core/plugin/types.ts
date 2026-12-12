import type { Measure } from '../measure.ts';
import type { Diagram, Box, Props, Layout, PanelHandle, PanelPart, PartEdit, PartChange, Point } from '../types.ts';
import type { InkColors } from '../inline.ts';
import type { Theme, ThemeInput } from '../theme.ts';
import type { ShapeKind, MarkerKind } from '../extend.ts';

/** what a row needs to measure itself */
export interface RowCtx {
  /** body font size */
  fs: number;
  /** body line height */
  lh: number;
  mono: boolean;
  measure: Measure;
  theme: Theme;
}

/** what a row needs to draw itself */
export interface RowPaint extends RowCtx {
  col: InkColors;
}

/**
 * A kind of card body row. `parse` gets each trimmed line in order and claims it
 * by returning a row object, or `true` when it merged the line into `prev`
 * (multi-line rows such as tables). Return `null` to pass.
 */
export interface RowKind<R extends { kind: string } = any> {
  kind: string;
  /** a short syntax example for docs and the guide */
  syntax?: string;
  parse(line: string, prev: { kind: string } | undefined): R | true | null;
  /** called once after the whole body is parsed */
  finish?(row: R): void;
  measure(row: R, ctx: RowCtx): { w: number; h: number };
  /** `box` is the row's slot: x/y top left, w the card's inner width */
  render(row: R, box: Box, ctx: RowPaint): string;
}

/** Chrome drawn around a card node: `[frame: browser example.com]` */
export interface FrameKind {
  name: string;
  /** extra space the chrome takes inside the node */
  inset(fs: number): { top: number; bottom?: number };
  /** drawn over the node shape, under the content */
  render(box: Box, ctx: { theme: Theme; col: InkColors; arg: string; radius: number; fs: number }): string;
}

/** Something drawn around the whole diagram, driven by a setting. */
export interface Decoration {
  name: string;
  /** the setting that turns it on */
  setting: string;
  /** space to reserve; `null` when the setting is off */
  measure(
    value: string,
    theme: Theme,
    measure: Measure,
    diagram: Diagram,
  ): { top?: number; bottom?: number; w?: number } | null;
  /** `bounds` is the full canvas; `area` the strip reserved by measure */
  render(value: string, area: Box, theme: Theme, ctx: { pad: number; bounds: Box; d: Diagram }): string;
}

/** what a panel needs to measure and draw itself */
export interface PanelCtx {
  theme: Theme;
  measure: Measure;
  /** base font size of the diagram */
  fs: number;
  props: Props;
  /**
   * offsets the user dragged in, by part id (`layout { flow c3 by 24 }`).
   * A part id is whatever the plugin hands out in `handles`. A one-axis part
   * has its distance in `x`.
   */
  offsets: Record<string, Point>;
  /**
   * the content width the panel's `width` prop leaves inside the frame, when
   * it has one: kinds that flow their content (rows, wrapped text) fit it
   */
  width?: number;
  /**
   * unique per diagram and panel: prefix ids the panel defines (`<pattern
   * id>`, gradients) with it, so two diagrams on one page do not clash
   */
  idPrefix?: string;
  /** the color of series `index` (a color name): its own `tone`, else the theme's `series:` in turn */
  series(index: number, tone?: string): string;
}

/** a header prop's values, or the kind of field that edits it */
export type PanelOption = readonly string[] | 'color' | 'number' | 'flag' | 'text' | 'date';

/** what `options[key]` asks for: a select of values, or one kind of field */
export function optionKind(
  option: PanelOption,
): { kind: 'select'; values: readonly string[] } | { kind: Exclude<PanelOption, readonly string[]> } {
  return typeof option === 'string' ? { kind: option } : { kind: 'select', values: option };
}

/**
 * A diagram type drawn as a panel next to (or instead of) the graph:
 *
 *   sequence login "Login" { user -> api: POST /login }
 *
 * `parse` gets the dedented body lines and reports problems with `warn(line, msg)`,
 * `line` being the 0-based body line (-1 for the header line). `measure` returns the content size, `render`
 * draws into `box` (the content area, frame and title are drawn by the core).
 */
export interface PanelKind<P = any> {
  name: string;
  /** the display name (`Story map`): editors' insert menus, hover and the guide */
  title?: string;
  /** what the panel shows, in one sentence: hover, the guide and `yuhwa plugins` */
  description?: string;
  /**
   * other tools' names for this kind (`pie`, `fishbone`), each with the
   * body line that makes one (`type: pie`, or ''): a panel header with an
   * unknown keyword that matches one is told to write this kind instead
   */
  aliases?: Record<string, string>;
  /** a short syntax example for docs and the guide */
  syntax?: string;
  /** the body lines in one short paragraph, for the AI guide (`yuhwa guide`); header props come from `options` */
  guide?: string;
  /**
   * a whole panel in yuhwa source (`kind id [props] { … }`) that shows most of
   * the body syntax; `yuhwa guide <kind>` prints it, and it must render clean
   */
  example?: string;
  /** how `layout { id part by D }` names and moves this kind's parts, for the AI guide */
  layoutParts?: string;
  parse(body: string[], props: Props, warn: (line: number, msg: string) => void): P;
  measure(data: P, ctx: PanelCtx): { w: number; h: number };
  render(data: P, box: Box, ctx: PanelCtx): string;
  /**
   * Draggable points, in the same coordinates as `render`'s box. Editors show
   * them and use layout offsets for previews and for purely visual edits. Both `measure` and
   * `render` get it back as `ctx.offsets[part]`.
   */
  handles?(data: P, box: Box, ctx: PanelCtx): PanelHandle[];
  /**
   * header props an editor offers: a list of values is a select
   * (`{ direction: ['right', 'down'] }`), and `'color'`, `'number'`, `'text'`
   * or `'flag'` (off unless written, a checkbox) picks the field
   */
  options?: Record<string, PanelOption>;
  /** what each of `options` does, in a few words: shown by editors and on hover */
  help?: Record<string, string>;
  /**
   * where header prop `key` applies, when it does nothing on this panel (a
   * radar-only prop on a pie chart); lint then warns `kind: "key" only
   * applies to …`. Undefined when it applies or the kind does not know it.
   */
  applies?(data: P, key: string): string | undefined;
  /** the parts an editor lists with a color picker */
  parts?(data: P): PanelPart[];
  /**
   * the body after one edit to a part (see `PanelPart.fields` and
   * `actions`; `color` is always a field), with the id the edited part has
   * afterwards; null when the edit does not apply. `recolor` builds one for
   * kinds whose parts only take a color.
   */
  editPart?(body: string[], edit: PartEdit, data: P): PartChange | null;
  /** names what `editPart({ op: 'add' })` adds at the top level, e.g. `column` */
  adds?: string;
  /**
   * the words that start a statement in the body (`release`, `activity`).
   * Given, the language server highlights only these as keywords at the start
   * of a body line, and the rest as text; `[]` for a body of free text.
   * Without it, the first word of every body line reads as a keyword.
   */
  keywords?: readonly string[];
  /**
   * the panel as lines of text, for `yuhwa render --format text|ascii`;
   * `ascii` asks for ASCII characters only. Kinds without it get a placeholder line.
   */
  text?(data: P, opts: { ascii: boolean }): string[];
  /**
   * the body (dedented lines) laid out for reading, for the formatter; only
   * whitespace may change. null leaves it as it is.
   */
  format?(body: string[], props: Props): string[] | null;
}

/**
 * The part of a panel kind that only editors use. A plugin may put these on
 * its kind; the built-in kinds keep them apart (`plugins/editing.ts`), so a
 * page that only renders does not bundle them. Read them with `editingOf`.
 */
export type PanelEditing<P = any> = Pick<PanelKind<P>, 'handles' | 'parts' | 'editPart' | 'adds'>;

/**
 * A top-level statement starting with a keyword: `legend .svc Service`.
 * `parse` gets the rest of the line and may change the diagram; keep your own
 * data under `diagram.data[pluginName]`. A keyword followed by `->`, `:` or `,` is
 * still read as a node, so a node can be called like a statement.
 */
export interface StatementKind {
  keyword: string;
  /** a short syntax example for docs and the guide */
  syntax?: string;
  parse(
    args: string,
    diagram: Diagram,
    ctx: { line: number; warn: (msg: string, severity?: 'error' | 'warning') => void },
  ): void;
}

export interface YuhwaPlugin {
  name: string;
  /** what the plugin adds, in one sentence: `yuhwa plugins` lists it */
  description?: string;
  themes?: ThemeInput[];
  rows?: RowKind[];
  frames?: FrameKind[];
  decorations?: Decoration[];
  panels?: PanelKind[];
  statements?: StatementKind[];
  /** node shapes, usable as `[shape: name]` */
  shapes?: ShapeKind[];
  /** edge end markers, usable as `[head: name]` / `[tail: name]` */
  markers?: MarkerKind[];
  /** change the parsed diagram (add nodes, derive classes, …); runs once per `parse`, after imports are merged */
  transform?(diagram: Diagram): void;
  /** move or annotate laid out nodes and edges; runs at the end of `layout` */
  afterLayout?(layout: Layout, diagram: Diagram): void;
  /** rewrite the finished SVG string */
  postRender?(svg: string, diagram: Diagram, layout: Layout): string;
  /** extra diagram settings accepted without a warning */
  settings?: string[];
  /** extra props accepted on nodes, edges and groups */
  props?: { node?: string[]; edge?: string[]; group?: string[] };
  /** allowed values for enum props (checked against the first word) */
  enums?: Record<string, string[]>;
  bools?: string[];
  /** props that take a number of 0 or more */
  numbers?: string[];
}

export interface Registry {
  plugins: YuhwaPlugin[];
  rows: RowKind[];
  frames: Map<string, FrameKind>;
  decorations: Decoration[];
  panels: Map<string, PanelKind>;
}
