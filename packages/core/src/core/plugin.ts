/**
 * Plugins extend yuhwa without touching the core: themes, card body rows
 * (charts, tables, …), node frames (browser / window chrome), diagram
 * decorations (footers, legends), panels (sequence, timeline, chart, git),
 * statements, node shapes, edge markers and hooks into parse, layout and
 * render. The built-in ones live in `src/plugins`.
 *
 *   import { use } from 'yuhwa';
 *   use({ name: 'my-plugin', rows: [myRow], themes: [myTheme] });
 */
import type { Measure } from './measure.ts';
import type { Diagram, Box, Props, Layout, PanelHandle, PanelPart, PartEdit, PartChange, Point } from './types.ts';
import type { InkColors } from './inline.ts';
import { registerTheme, type Theme, type ThemeInput } from './theme.ts';
import { NODE_PROPS, EDGE_PROPS, GROUP_PROPS, ENUMS, BOOLS, NUMBERS } from './lint.ts';
import { KNOWN_SETTINGS, PANELS, STATEMENTS, TRANSFORMS } from './parse.ts';
import { SHAPE_KINDS, MARKER_KINDS, AFTER_LAYOUT, POST_RENDER, type ShapeKind, type MarkerKind } from './extend.ts';

export type { ShapeKind, MarkerKind };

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
  measure(value: string, theme: Theme, m: Measure, d: Diagram): { top?: number; bottom?: number; w?: number } | null;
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
   * offsets the user dragged in, by part id (`layout { flow:c3 24 }`).
   * A part id is whatever the plugin hands out in `handles`. A one-axis part
   * has its distance in `x`.
   */
  offsets: Record<string, Point>;
}

/**
 * A diagram type drawn as a panel next to (or instead of) the graph:
 *
 *   sequence login "Login" { user -> api: POST /login }
 *
 * `parse` gets the dedented body lines and reports problems with `warn(i, msg)`,
 * `i` being the 0-based body line (-1 for the header line). `measure` returns the content size, `render`
 * draws into `box` (the content area, frame and title are drawn by the core).
 */
export interface PanelKind<P = any> {
  name: string;
  /** a short syntax example for docs and the guide */
  syntax?: string;
  /** the body lines in one short paragraph, for the AI guide (`yuhwa guide`); header props come from `options` */
  guide?: string;
  /** how `layout { id:part D }` names and moves this kind's parts, for the AI guide */
  layoutParts?: string;
  parse(body: string[], props: Props, warn: (i: number, msg: string) => void): P;
  measure(data: P, ctx: PanelCtx): { w: number; h: number };
  render(data: P, box: Box, ctx: PanelCtx): string;
  /**
   * Draggable points, in the same coordinates as `render`'s box. Editors show
   * them and use layout offsets for previews and for purely visual edits. Both `measure` and
   * `render` get it back as `ctx.offsets[part]`.
   */
  handles?(data: P, box: Box, ctx: PanelCtx): PanelHandle[];
  /**
   * header props an editor offers, e.g. `{ direction: ['right', 'down'] }`:
   * a select of the values, or a text field for an empty list
   */
  options?: Record<string, string[]>;
  /** the parts an editor lists with a colour picker */
  parts?(data: P): PanelPart[];
  /**
   * the body after one edit to a part (see `PanelPart.fields` and
   * `actions`; `color` is always a field), with the id the edited part has
   * afterwards; null when the edit does not apply. `recolor` builds one for
   * kinds whose parts only take a colour.
   */
  editPart?(body: string[], edit: PartEdit, data: P): PartChange | null;
  /** names what `editPart({ op: 'add' })` adds at the top level, e.g. `column` */
  adds?: string;
}

/**
 * A top-level statement starting with a keyword: `legend .svc Service`.
 * `parse` gets the rest of the line and may change the diagram; keep your own
 * data under `d.data[pluginName]`. A keyword followed by `->`, `:` or `,` is
 * still read as a node, so a node can be called like a statement.
 */
export interface StatementKind {
  keyword: string;
  /** a short syntax example for docs and the guide */
  syntax?: string;
  parse(
    args: string,
    d: Diagram,
    ctx: { line: number; warn: (msg: string, severity?: 'error' | 'warning') => void },
  ): void;
}

export interface YuhwaPlugin {
  name: string;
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
  /** change the parsed diagram (add nodes, derive classes, …); runs after every `parse` */
  transform?(d: Diagram): void;
  /** move or annotate laid out nodes and edges; runs at the end of `layout` */
  afterLayout?(L: Layout, d: Diagram): void;
  /** rewrite the finished SVG string */
  postRender?(svg: string, d: Diagram, L: Layout): string;
  /** extra diagram settings accepted without a warning */
  settings?: string[];
  /** extra props accepted on nodes, edges and groups */
  props?: { node?: string[]; edge?: string[]; group?: string[] };
  /** allowed values for enum props (checked against the first word) */
  enums?: Record<string, string[]>;
  bools?: string[];
  numbers?: string[];
}

export interface Registry {
  plugins: YuhwaPlugin[];
  rows: RowKind[];
  frames: Map<string, FrameKind>;
  decorations: Decoration[];
  panels: Map<string, PanelKind>;
}

/**
 * `fn` computed once per panel per layout pass: `measure`, `render` and
 * `handles` share one ctx, so a plugin's geometry wrapped in this is worked
 * out (and its text measured) once instead of three times.
 */
export function perPass<D, G>(fn: (data: D, ctx: PanelCtx) => G): (data: D, ctx: PanelCtx) => G {
  const cache = new WeakMap<PanelCtx, { data: D; g: G }>();
  return (data, ctx) => {
    const hit = cache.get(ctx);
    if (hit?.data === data) return hit.g;
    const g = fn(data, ctx);
    cache.set(ctx, { data, g });
    return g;
  };
}

/**
 * an `editPart` for kinds whose parts only take a colour: `fn` gets the part
 * id and the tone (a tone name or `#hex`; null removes it)
 */
export function recolor<P>(
  fn: (body: string[], id: string, tone: string | null, data: P) => string[] | null,
): (body: string[], edit: PartEdit, data: P) => PartChange | null {
  return (body, edit, data) => {
    if (edit.op !== 'set' || edit.key !== 'color') return null;
    const out = fn(body, edit.id, edit.value || null, data);
    return out && { body: out, id: edit.id };
  };
}

/** everything registered through `use` */
export const registry: Registry = { plugins: [], rows: [], frames: new Map(), decorations: [], panels: PANELS };

const addAll = (list: string[], items: string[] | undefined) => {
  for (const i of items ?? []) if (!list.includes(i)) list.push(i);
};

/** Register plugins. Registering the same plugin name twice is a no-op. */
export function use(...plugins: YuhwaPlugin[]): void {
  for (const p of plugins) {
    if (registry.plugins.some((q) => q.name === p.name)) continue;
    registry.plugins.push(p);
    for (const t of p.themes ?? []) registerTheme(t);
    registry.rows.push(...(p.rows ?? []));
    for (const fr of p.frames ?? []) registry.frames.set(fr.name, fr);
    for (const dec of p.decorations ?? []) {
      registry.decorations.push(dec);
      KNOWN_SETTINGS.add(dec.setting);
    }
    for (const pk of p.panels ?? []) PANELS.set(pk.name, pk);
    for (const st of p.statements ?? []) STATEMENTS.set(st.keyword, st);
    for (const sh of p.shapes ?? []) SHAPE_KINDS.set(sh.name, sh);
    for (const mk of p.markers ?? []) MARKER_KINDS.set(mk.name, mk);
    addAll(
      (ENUMS.shape ??= []),
      p.shapes?.map((x) => x.name),
    );
    addAll(
      (ENUMS.head ??= []),
      p.markers?.map((x) => x.name),
    );
    if (ENUMS.tail !== ENUMS.head)
      addAll(
        (ENUMS.tail ??= []),
        p.markers?.map((x) => x.name),
      );
    if (p.transform) TRANSFORMS.push(p.transform);
    if (p.afterLayout) AFTER_LAYOUT.push(p.afterLayout);
    if (p.postRender) POST_RENDER.push(p.postRender);
    for (const s of p.settings ?? []) KNOWN_SETTINGS.add(s);
    addAll(NODE_PROPS, p.props?.node);
    addAll(EDGE_PROPS, p.props?.edge);
    addAll(GROUP_PROPS, p.props?.group);
    for (const [k, v] of Object.entries(p.enums ?? {})) addAll((ENUMS[k] ??= []), v);
    addAll(BOOLS, p.bools);
    addAll(NUMBERS, p.numbers);
  }
  if (registry.frames.size) addAll((ENUMS.frame ??= []), [...registry.frames.keys()]);
}
