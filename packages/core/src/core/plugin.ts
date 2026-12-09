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
import {
  registerTheme,
  registerScheme,
  THEMES,
  SCHEMES,
  THEME_NAMES,
  PLAIN_THEMES,
  type Scheme,
  type Theme,
  type ThemeInput,
} from './theme.ts';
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
}

/** a header prop's values, or the kind of field that edits it */
export type PanelOption = readonly string[] | 'color' | 'number' | 'flag' | 'text' | 'date';

/** what `options[key]` asks for: a select of values, or one kind of field */
export function optionKind(
  o: PanelOption,
): { kind: 'select'; values: readonly string[] } | { kind: Exclude<PanelOption, readonly string[]> } {
  return typeof o === 'string' ? { kind: o } : { kind: 'select', values: o };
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
  /**
   * other tools' names for this kind (`pie`, `fishbone`), each with the
   * header props that make one (`[type: pie]`, or ''): a panel header with an
   * unknown keyword that matches one is told to write this kind instead
   */
  aliases?: Record<string, string>;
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
  /** light/dark pairs that follow the reader's colour scheme, like `auto`: `{ brand: { light: 'day', dark: 'night' } }` */
  schemes?: Record<string, Scheme>;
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
  const cache = new WeakMap<PanelCtx, { data: D; g: G }>();
  return (data, ctx) => {
    const hit = cache.get(ctx);
    if (hit && hit.data === data) {
      return hit.g;
    }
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
  for (const i of items ?? []) {
    if (!list.includes(i)) {
      list.push(i);
    }
  }
};

/** marker names go in front of `none`, so the choices list the drawn ones first */
const addMarkers = (list: string[], markers: MarkerKind[] | undefined) => {
  for (const m of markers ?? []) {
    if (list.includes(m.name)) {
      continue;
    }
    const none = list.indexOf('none');
    list.splice(none < 0 ? list.length : none, 0, m.name);
  }
};

type Fallbacks = Record<string, (...a: any[]) => unknown>;

const none = () => {};
const empty = () => '';
const zero = () => ({ w: 0, h: 0 });

/** what each kind's functions return instead when they throw */
const FALLBACK = {
  row: { parse: () => null, finish: none, measure: zero, render: empty },
  frame: { inset: () => ({ top: 0 }), render: empty },
  decoration: { measure: () => null, render: empty },
  shape: {
    path: (b: Box) => rectPath(b.x, b.y, b.w, b.h, 0),
    size: (w: number, h: number) => ({ w, h }),
    detail: () => null,
    port: (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 }),
  },
  marker: { render: empty, inset: () => 0 },
  panel: { measure: zero, render: empty, handles: () => [], parts: () => [], editPart: () => null },
  hook: { transform: none, afterLayout: none, postRender: (svg: string) => svg },
} satisfies Record<string, Fallbacks>;

/** `k` with each function named in `fb` wrapped by `guard` */
function wrap<K extends object>(plugin: string, what: (method: string) => string, k: K, fb: Fallbacks): K {
  const out = { ...k } as Record<string, unknown>;
  for (const [m, f] of Object.entries(fb)) {
    const fn = out[m];
    if (typeof fn === 'function') {
      out[m] = guard(plugin, what(m), fn.bind(k), f);
    }
  }
  return out as K;
}

/** copies of a plugin's parts whose every function reports a throw instead of passing it on */
function guarded(p: YuhwaPlugin) {
  const n = p.name;
  const kinds = <K extends object>(list: K[] | undefined, what: (k: K, method: string) => string, fb: Fallbacks) =>
    (list ?? []).map((k) => wrap(n, (m) => what(k, m), k, fb));
  return {
    rows: kinds(p.rows, (r) => `row "${r.kind}"`, FALLBACK.row),
    frames: kinds(p.frames, (f) => `frame "${f.name}"`, FALLBACK.frame),
    decorations: kinds(p.decorations, (d) => `decoration "${d.name}"`, FALLBACK.decoration),
    shapes: kinds(p.shapes, (s) => `shape "${s.name}"`, FALLBACK.shape),
    markers: kinds(p.markers, (k) => `marker "${k.name}"`, FALLBACK.marker),
    // `parse` stays unwrapped: parse.ts reports a throw there and marks the panel failed
    panels: kinds(p.panels, (pk, m) => `${pk.name} panel ${m === 'editPart' ? 'edit' : m}`, FALLBACK.panel),
    // reported on the statement's line, as the statement's own warnings are
    statements: (p.statements ?? []).map((st): StatementKind => ({
      ...st,
      parse: guard(n, st.keyword, st.parse.bind(st), none, (msg, [, , ctx]) => ctx.warn(msg, 'error')),
    })),
    hooks: wrap(
      n,
      (m) => m,
      { transform: p.transform, afterLayout: p.afterLayout, postRender: p.postRender },
      FALLBACK.hook,
    ),
  };
}

/** the tables as they were before the first plugin, so `unuse` can rebuild them */
let baseline: (() => void) | undefined;

function snapshot(): () => void {
  const sets = [KNOWN_SETTINGS].map((s) => [s, [...s]] as const);
  const maps = [PANELS, PANEL_ALIASES, STATEMENTS, SHAPE_KINDS, MARKER_KINDS, registry.frames].map(
    (m) => [m, [...m]] as const,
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
    PLAIN_THEMES,
    SHAPES,
    registry.rows,
    registry.decorations,
  ].map((l) => [l as unknown[], [...l]] as const);
  // ENUMS.head and ENUMS.tail may be one array: keep that
  const enums = Object.entries(ENUMS).map(([k, v]) => [k, v, [...v]] as const);
  const themes = { ...THEMES };
  const schemes = { ...SCHEMES };
  const aliases = { ...SHAPE_ALIASES };
  return () => {
    for (const [s, v] of sets) {
      s.clear();
      for (const x of v) {
        s.add(x);
      }
    }
    for (const [m, v] of maps) {
      m.clear();
      for (const [k, x] of v) {
        (m as Map<string, unknown>).set(k, x);
      }
    }
    for (const [l, v] of lists) {
      l.splice(0, l.length, ...v);
    }
    for (const k of Object.keys(ENUMS)) {
      delete ENUMS[k];
    }
    for (const [k, arr, v] of enums) {
      arr.splice(0, arr.length, ...v);
      ENUMS[k] = arr;
    }
    for (const k of Object.keys(THEMES)) {
      delete THEMES[k];
    }
    Object.assign(THEMES, themes);
    for (const k of Object.keys(SCHEMES)) {
      delete SCHEMES[k];
    }
    Object.assign(SCHEMES, schemes);
    for (const k of Object.keys(SHAPE_ALIASES)) {
      delete SHAPE_ALIASES[k];
    }
    Object.assign(SHAPE_ALIASES, aliases);
    clearOwners();
  };
}

/** `item` replaces the entry with the same name where it was (order matters for rows), or goes last */
function place<T>(list: T[], item: T, same: (x: T) => boolean): void {
  const at = list.findIndex(same);
  if (at >= 0) {
    list[at] = item;
  } else {
    list.push(item);
  }
}

/** Register plugins. Registering the same plugin name twice is a no-op. */
export function use(...plugins: YuhwaPlugin[]): void {
  baseline ??= snapshot();
  for (const p of plugins) {
    if (registry.plugins.some((q) => q.name === p.name)) {
      continue;
    }
    registry.plugins.push(p);
    const w = guarded(p);
    /** each item, under its name, into `into`: a map, or a function for more work */
    const own = <T>(
      what: string,
      items: T[],
      key: (x: T) => string,
      into: Map<string, T> | ((x: T, k: string) => void),
    ) => {
      for (const x of items) {
        const k = key(x);
        claim(what, k, p.name);
        if (typeof into === 'function') {
          into(x, k);
        } else {
          into.set(k, x);
        }
      }
    };
    for (const t of p.themes ?? []) {
      registerTheme(t);
    }
    for (const [name, pair] of Object.entries(p.schemes ?? {})) {
      registerScheme(name, pair);
    }
    own(
      'row',
      w.rows,
      (r) => r.kind,
      (r, k) => place(registry.rows, r, (x) => x.kind === k),
    );
    own(
      'decoration',
      w.decorations,
      (dec) => dec.name,
      (dec, k) => {
        place(registry.decorations, dec, (x) => x.name === k);
        KNOWN_SETTINGS.add(dec.setting);
      },
    );
    own('frame', w.frames, (f) => f.name, registry.frames);
    own('panel', w.panels, (pk) => pk.name, PANELS);
    own(
      'panel alias',
      (p.panels ?? []).flatMap((pk) => Object.entries(pk.aliases ?? {}).map(([a, props]) => [a, pk.name, props])),
      ([a]) => a,
      ([, kind, props], a) => PANEL_ALIASES.set(a, `${kind} ID${props ? ` ${props}` : ''}`),
    );
    own('statement', w.statements, (st) => st.keyword, STATEMENTS);
    own('marker', w.markers, (mk) => mk.name, MARKER_KINDS);
    own(
      'shape',
      w.shapes,
      (sh) => sh.name,
      (sh, k) => {
        SHAPE_KINDS.set(k, sh);
        if (!SHAPES.includes(k)) {
          SHAPES.push(k);
        }
        for (const a of sh.aliases ?? []) {
          SHAPE_ALIASES[a] = k;
        }
      },
    );
    addAll(
      (ENUMS.shape ??= []),
      // names first, then aliases: the choices read as the shapes, then the other spellings
      [...(p.shapes?.map((x) => x.name) ?? []), ...(p.shapes?.flatMap((x) => x.aliases ?? []) ?? [])],
    );
    addMarkers((ENUMS.head ??= []), p.markers);
    if (ENUMS.tail !== ENUMS.head) {
      addMarkers((ENUMS.tail ??= []), p.markers);
    }
    const { transform, afterLayout, postRender } = w.hooks;
    if (transform) {
      TRANSFORMS.push(transform);
    }
    if (afterLayout) {
      AFTER_LAYOUT.push(afterLayout);
    }
    if (postRender) {
      POST_RENDER.push(postRender);
    }
    for (const s of p.settings ?? []) {
      KNOWN_SETTINGS.add(s);
    }
    addAll(NODE_PROPS, p.props?.node);
    addAll(EDGE_PROPS, p.props?.edge);
    addAll(GROUP_PROPS, p.props?.group);
    for (const [k, v] of Object.entries(p.enums ?? {})) {
      addAll((ENUMS[k] ??= []), v);
    }
    addAll(BOOLS, p.bools);
    addAll(NUMBERS, p.numbers);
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
  if (!baseline || !registry.plugins.some((p) => p.name === name)) {
    return false;
  }
  const keep = registry.plugins.filter((p) => p.name !== name);
  registry.plugins.length = 0;
  baseline();
  use(...keep);
  return true;
}
