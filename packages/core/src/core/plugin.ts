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
import { registerTheme, THEMES, THEME_NAMES, type Theme, type ThemeInput } from './theme.ts';
import { NODE_PROPS, EDGE_PROPS, GROUP_PROPS, ENUMS, BOOLS, NUMBERS } from './lint.ts';
import { KNOWN_SETTINGS } from './settings.ts';
import { PANELS, STATEMENTS, TRANSFORMS } from './registry.ts';
import { SHAPE_KINDS, MARKER_KINDS, AFTER_LAYOUT, POST_RENDER, type ShapeKind, type MarkerKind } from './extend.ts';
import { SHAPES, SHAPE_ALIASES, rectPath } from './shapes.ts';
import { claim, clearOwners, guard } from './guard.ts';
import { PANEL_ALIASES } from './foreign.ts';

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

/**
 * `fn` computed once per panel per layout pass: `measure`, `render` and
 * `handles` share one ctx, so a plugin's geometry wrapped in this is worked
 * out (and its text measured) once instead of three times.
 */
export function perPass<D, G>(fn: (data: D, ctx: PanelCtx) => G): (data: D, ctx: PanelCtx) => G {
  const cache = new WeakMap<PanelCtx, { data: D; geometry: G }>();
  return (data, ctx) => {
    const hit = cache.get(ctx);
    if (hit && hit.data === data) {
      return hit.geometry;
    }
    const geometry = fn(data, ctx);
    cache.set(ctx, { data, geometry });
    return geometry;
  };
}

/**
 * an `editPart` for kinds whose parts only take a color: `fn` gets the part
 * id and the tone (a tone name or `#hex`; null removes it)
 */
export function recolor<P>(
  fn: (body: string[], id: string, tone: string | null, data: P) => string[] | null,
): (body: string[], edit: PartEdit, data: P) => PartChange | null {
  return (body, edit, data) => {
    if (edit.op !== 'set' || edit.key !== 'color') {
      return null;
    }
    const out = fn(body, edit.id, edit.value || null, data);
    return out && { body: out, id: edit.id };
  };
}

/** everything registered through `use` */
export const registry: Registry = { plugins: [], rows: [], frames: new Map(), decorations: [], panels: PANELS };

const addAll = (list: string[], items: string[] | undefined) => {
  for (const item of items ?? []) {
    if (!list.includes(item)) {
      list.push(item);
    }
  }
};

/** marker names go in front of `none`, so the choices list the drawn ones first */
const addMarkers = (list: string[], markers: MarkerKind[] | undefined) => {
  for (const marker of markers ?? []) {
    if (list.includes(marker.name)) {
      continue;
    }
    const none = list.indexOf('none');
    list.splice(none < 0 ? list.length : none, 0, marker.name);
  }
};

type Fallbacks = Record<string, (...args: any[]) => unknown>;

const none = () => {};
const empty = () => '';
const zero = () => ({ w: 0, h: 0 });

/** what each kind's functions return instead when they throw */
const FALLBACK = {
  row: { parse: () => null, finish: none, measure: zero, render: empty },
  frame: { inset: () => ({ top: 0 }), render: empty },
  decoration: { measure: () => null, render: empty },
  shape: {
    path: (box: Box) => rectPath(box.x, box.y, box.w, box.h, 0),
    size: (w: number, h: number) => ({ w, h }),
    detail: () => null,
    port: (box: Box) => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 }),
  },
  marker: { render: empty, inset: () => 0 },
  panel: { measure: zero, render: empty, handles: () => [], parts: () => [], editPart: () => null },
  hook: { transform: none, afterLayout: none, postRender: (svg: string) => svg },
} satisfies Record<string, Fallbacks>;

/** `kind` with each function named in `fallbacks` wrapped by `guard` */
function wrap<K extends object>(plugin: string, what: (method: string) => string, kind: K, fallbacks: Fallbacks): K {
  const out = { ...kind } as Record<string, unknown>;
  for (const [method, fallback] of Object.entries(fallbacks)) {
    const fn = out[method];
    if (typeof fn === 'function') {
      out[method] = guard(plugin, what(method), fn.bind(kind), fallback);
    }
  }
  return out as K;
}

/** copies of a plugin's parts whose every function reports a throw instead of passing it on */
function guarded(plugin: YuhwaPlugin) {
  const name = plugin.name;
  const kinds = <K extends object>(
    list: K[] | undefined,
    what: (kind: K, method: string) => string,
    fallbacks: Fallbacks,
  ) => (list ?? []).map((kind) => wrap(name, (method) => what(kind, method), kind, fallbacks));
  return {
    rows: kinds(plugin.rows, (row) => `row "${row.kind}"`, FALLBACK.row),
    frames: kinds(plugin.frames, (frame) => `frame "${frame.name}"`, FALLBACK.frame),
    decorations: kinds(plugin.decorations, (decoration) => `decoration "${decoration.name}"`, FALLBACK.decoration),
    shapes: kinds(plugin.shapes, (shape) => `shape "${shape.name}"`, FALLBACK.shape),
    markers: kinds(plugin.markers, (marker) => `marker "${marker.name}"`, FALLBACK.marker),
    // `parse` stays unwrapped: parse.ts reports a throw there and marks the panel failed
    panels: kinds(
      plugin.panels,
      (panel, method) => `${panel.name} panel ${method === 'editPart' ? 'edit' : method}`,
      FALLBACK.panel,
    ),
    // reported on the statement's line, as the statement's own warnings are
    statements: (plugin.statements ?? []).map((statement): StatementKind => ({
      ...statement,
      parse: guard(name, statement.keyword, statement.parse.bind(statement), none, (msg, [, , ctx]) =>
        ctx.warn(msg, 'error'),
      ),
    })),
    hooks: wrap(
      name,
      (hook) => hook,
      { transform: plugin.transform, afterLayout: plugin.afterLayout, postRender: plugin.postRender },
      FALLBACK.hook,
    ),
  };
}

/** the tables as they were before the first plugin, so `unuse` can rebuild them */
let baseline: (() => void) | undefined;

function snapshot() {
  const sets = [KNOWN_SETTINGS].map((set) => [set, [...set]] as const);
  const maps = [PANELS, PANEL_ALIASES, STATEMENTS, SHAPE_KINDS, MARKER_KINDS, registry.frames].map(
    (map) => [map, [...map]] as const,
  );
  const lists = [
    TRANSFORMS,
    AFTER_LAYOUT,
    POST_RENDER,
    NODE_PROPS,
    EDGE_PROPS,
    GROUP_PROPS,
    BOOLS,
    NUMBERS,
    THEME_NAMES,
    SHAPES,
    registry.rows,
    registry.decorations,
  ].map((list) => [list as unknown[], [...list]] as const);
  // ENUMS.head and ENUMS.tail may be one array: keep that
  const enums = Object.entries(ENUMS).map(([key, values]) => [key, values, [...values]] as const);
  const themes = { ...THEMES };
  const aliases = { ...SHAPE_ALIASES };
  return () => {
    for (const [set, values] of sets) {
      set.clear();
      for (const value of values) {
        set.add(value);
      }
    }
    for (const [map, entries] of maps) {
      map.clear();
      for (const [key, value] of entries) {
        (map as Map<string, unknown>).set(key, value);
      }
    }
    for (const [list, values] of lists) {
      list.splice(0, list.length, ...values);
    }
    for (const key of Object.keys(ENUMS)) {
      delete ENUMS[key];
    }
    for (const [key, array, values] of enums) {
      array.splice(0, array.length, ...values);
      ENUMS[key] = array;
    }
    for (const key of Object.keys(THEMES)) {
      delete THEMES[key];
    }
    Object.assign(THEMES, themes);
    for (const key of Object.keys(SHAPE_ALIASES)) {
      delete SHAPE_ALIASES[key];
    }
    Object.assign(SHAPE_ALIASES, aliases);
    clearOwners();
  };
}

/** `item` replaces the entry with the same name where it was (order matters for rows), or goes last */
function place<T>(list: T[], item: T, same: (entry: T) => boolean) {
  const at = list.findIndex(same);
  if (at >= 0) {
    list[at] = item;
  } else {
    list.push(item);
  }
}

let changes = 0;
/** counts `use` and `unuse` calls that changed the registry, to know when a cached answer is stale */
export const registryVersion = (): number => changes;

/** a panel kind's display name: its title, else its keyword */
export const panelTitle = (kind: PanelKind): string => kind.title ?? kind.name;

/** the kind's example with its panel renamed to `id`, for adding it next to other panels */
export const panelExample = (kind: PanelKind, id: string): string | undefined =>
  kind.example?.trim().replace(new RegExp(`^(${kind.name}\\s+)[\\w-]+`, 'm'), `$1${id}`);

/** Register plugins. Registering the same plugin name twice is a no-op. */
export function use(...plugins: YuhwaPlugin[]): void {
  baseline ??= snapshot();
  for (const plugin of plugins) {
    if (registry.plugins.some((other) => other.name === plugin.name)) {
      continue;
    }
    changes++;
    registry.plugins.push(plugin);
    const wrapped = guarded(plugin);
    /** each item, under its name, into `into`: a map, or a function for more work */
    const own = <T>(
      what: string,
      items: T[],
      key: (item: T) => string,
      into: Map<string, T> | ((item: T, name: string) => void),
    ) => {
      for (const item of items) {
        const name = key(item);
        claim(what, name, plugin.name);
        if (typeof into === 'function') {
          into(item, name);
        } else {
          into.set(name, item);
        }
      }
    };
    for (const theme of plugin.themes ?? []) {
      registerTheme(theme);
    }
    own(
      'row',
      wrapped.rows,
      (row) => row.kind,
      (row, name) => place(registry.rows, row, (existing) => existing.kind === name),
    );
    own(
      'decoration',
      wrapped.decorations,
      (decoration) => decoration.name,
      (decoration, name) => {
        place(registry.decorations, decoration, (entry) => entry.name === name);
        KNOWN_SETTINGS.add(decoration.setting);
      },
    );
    own('frame', wrapped.frames, (frame) => frame.name, registry.frames);
    own('panel', wrapped.panels, (panel) => panel.name, PANELS);
    own(
      'panel alias',
      (plugin.panels ?? []).flatMap((panel) =>
        Object.entries(panel.aliases ?? {}).map(([alias, line]) => [alias, panel.name, line]),
      ),
      ([alias]) => alias,
      ([, kind, line], alias) => PANEL_ALIASES.set(alias, { kind, line: line || undefined }),
    );
    own('statement', wrapped.statements, (statement) => statement.keyword, STATEMENTS);
    own('marker', wrapped.markers, (marker) => marker.name, MARKER_KINDS);
    own(
      'shape',
      wrapped.shapes,
      (shape) => shape.name,
      (shape, name) => {
        SHAPE_KINDS.set(name, shape);
        if (!SHAPES.includes(name)) {
          SHAPES.push(name);
        }
        for (const alias of shape.aliases ?? []) {
          SHAPE_ALIASES[alias] = name;
        }
      },
    );
    addAll(
      (ENUMS.shape ??= []),
      plugin.shapes?.map((shape) => shape.name),
    );
    addMarkers((ENUMS.head ??= []), plugin.markers);
    if (ENUMS.tail !== ENUMS.head) {
      addMarkers((ENUMS.tail ??= []), plugin.markers);
    }
    const { transform, afterLayout, postRender } = wrapped.hooks;
    if (transform) {
      TRANSFORMS.push(transform);
    }
    if (afterLayout) {
      AFTER_LAYOUT.push(afterLayout);
    }
    if (postRender) {
      POST_RENDER.push(postRender);
    }
    for (const setting of plugin.settings ?? []) {
      KNOWN_SETTINGS.add(setting);
    }
    addAll(NODE_PROPS, plugin.props?.node);
    addAll(EDGE_PROPS, plugin.props?.edge);
    addAll(GROUP_PROPS, plugin.props?.group);
    for (const [key, values] of Object.entries(plugin.enums ?? {})) {
      addAll((ENUMS[key] ??= []), values);
    }
    addAll(BOOLS, plugin.bools);
    addAll(NUMBERS, plugin.numbers);
  }
  if (registry.frames.size) {
    addAll((ENUMS.frame ??= []), [...registry.frames.keys()]);
  }
}

/**
 * Unregister a plugin by name: every table is rebuilt from the state before
 * the first `use` and the other plugins are registered again, in order.
 * Returns false when no plugin has that name.
 */
export function unuse(name: string): boolean {
  if (!baseline || !registry.plugins.some((plugin) => plugin.name === name)) {
    return false;
  }
  const keep = registry.plugins.filter((plugin) => plugin.name !== name);
  changes++;
  registry.plugins.length = 0;
  baseline();
  use(...keep);
  return true;
}
