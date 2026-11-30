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
import { KNOWN_SETTINGS, PANELS, STATEMENTS, TRANSFORMS } from './parse.ts';
import { SHAPE_KINDS, MARKER_KINDS, AFTER_LAYOUT, POST_RENDER, type ShapeKind, type MarkerKind } from './extend.ts';
import { SHAPES, SHAPE_ALIASES } from './shapes.ts';
import { guard } from './guard.ts';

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
   * unique per diagram and panel: prefix ids the panel defines (`<pattern
   * id>`, gradients) with it, so two diagrams on one page do not clash
   */
  idPrefix?: string;
}

/** a header prop's values, or the kind of field that edits it */
export type PanelOption = readonly string[] | 'color' | 'number' | 'flag' | 'text';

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
    if (hit && hit.data === data) return hit.g;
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

/** marker names go in front of `none`, so the choices list the drawn ones first */
const addMarkers = (list: string[], markers: MarkerKind[] | undefined) => {
  for (const m of markers ?? []) {
    if (list.includes(m.name)) continue;
    const none = list.indexOf('none');
    list.splice(none < 0 ? list.length : none, 0, m.name);
  }
};

/** data of a panel whose `parse` threw: measure, render and friends skip it */
export const FAILED_PANEL: unique symbol = Symbol('yuhwa.failedPanel');

const none = () => {};

/** copies of a plugin's parts whose every function reports a throw instead of passing it on */
function guarded(p: YuhwaPlugin) {
  const n = p.name;
  const g = <A extends any[], R>(what: string, fn: (...a: A) => R, fb: (...a: any[]) => NoInfer<R>) =>
    guard(n, what, fn, fb);
  const opt = <A extends any[], R>(what: string, fn: ((...a: A) => R) | undefined, fb: (...a: any[]) => NoInfer<R>) =>
    fn && g(what, fn.bind(undefined), fb);
  const live = <A extends any[], R>(what: string, fn: ((data: any, ...a: A) => R) | undefined, fb: NoInfer<R>) =>
    fn &&
    g(
      what,
      (data: any, ...a: A) => (data === FAILED_PANEL ? fb : fn(data, ...a)),
      () => fb,
    );
  return {
    rows: (p.rows ?? []).map((r): RowKind => ({
      ...r,
      parse: g(`row "${r.kind}"`, r.parse.bind(r), () => null),
      finish: opt(`row "${r.kind}"`, r.finish?.bind(r), none),
      measure: g(`row "${r.kind}"`, r.measure.bind(r), () => ({ w: 0, h: 0 })),
      render: g(`row "${r.kind}"`, r.render.bind(r), () => ''),
    })),
    frames: (p.frames ?? []).map((fr): FrameKind => ({
      ...fr,
      inset: g(`frame "${fr.name}"`, fr.inset.bind(fr), () => ({ top: 0 })),
      render: g(`frame "${fr.name}"`, fr.render.bind(fr), () => ''),
    })),
    decorations: (p.decorations ?? []).map((dc): Decoration => ({
      ...dc,
      measure: g(`decoration "${dc.name}"`, dc.measure.bind(dc), () => null),
      render: g(`decoration "${dc.name}"`, dc.render.bind(dc), () => ''),
    })),
    panels: (p.panels ?? []).map((pk): PanelKind => {
      const what = `${pk.name} panel`;
      return {
        ...pk,
        parse(body, props, warn) {
          try {
            return pk.parse(body, props, warn);
          } catch (e) {
            // the header line, as an error: parse.ts's warn takes a severity
            (warn as (i: number, msg: string, sev: 'error') => void)(
              -1,
              `plugin "${n}": ${what} failed to parse: ${e instanceof Error ? e.message : String(e)}`,
              'error',
            );
            return FAILED_PANEL;
          }
        },
        measure: live(`${what} measure`, pk.measure.bind(pk), { w: 0, h: 0 })!,
        render: live(`${what} render`, pk.render.bind(pk), '')!,
        handles: live(`${what} handles`, pk.handles?.bind(pk), []),
        parts: live(`${what} parts`, pk.parts?.bind(pk), []),
        editPart:
          pk.editPart &&
          g(
            `${what} edit`,
            (body, edit, data) => (data === FAILED_PANEL ? null : pk.editPart!(body, edit, data)),
            () => null,
          ),
      };
    }),
    statements: (p.statements ?? []).map((st): StatementKind => ({
      ...st,
      parse(args, d, ctx) {
        try {
          st.parse(args, d, ctx);
        } catch (e) {
          ctx.warn(`plugin "${n}": ${st.keyword} failed: ${e instanceof Error ? e.message : String(e)}`, 'error');
        }
      },
    })),
    shapes: (p.shapes ?? []).map((sh): ShapeKind => ({
      ...sh,
      path: g(`shape "${sh.name}"`, sh.path.bind(sh), (b) => `M${b.x},${b.y}h${b.w}v${b.h}h${-b.w}Z`),
      size:
        sh.size &&
        g(
          `shape "${sh.name}"`,
          (cw: number, ch: number) => sh.size!(cw, ch),
          (w, h) => ({ w, h }),
        ),
      detail:
        sh.detail &&
        g(
          `shape "${sh.name}"`,
          (b: Box) => sh.detail!(b),
          () => null,
        ),
      port: sh.port && g(`shape "${sh.name}"`, sh.port.bind(sh), (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })),
    })),
    markers: (p.markers ?? []).map((mk): MarkerKind => ({
      ...mk,
      render: g(`marker "${mk.name}"`, mk.render.bind(mk), () => ''),
      inset: typeof mk.inset === 'function' ? g(`marker "${mk.name}"`, mk.inset.bind(mk), () => 0) : mk.inset,
    })),
    transform: p.transform && g('transform', (d: Diagram) => p.transform!(d), none),
    afterLayout: p.afterLayout && g('afterLayout', (L: Layout, d: Diagram) => p.afterLayout!(L, d), none),
    postRender:
      p.postRender &&
      g(
        'postRender',
        (svg: string, d: Diagram, L: Layout) => p.postRender!(svg, d, L),
        (svg) => svg,
      ),
  };
}

/** who registered each panel, statement, shape, marker, frame and row kind */
const owners = new Map<string, string>();

/** a plugin replacing what another one registered is allowed, but worth a word */
function claim(what: string, name: string, plugin: string): void {
  const key = `${what} ${name}`;
  const prev = owners.get(key);
  if (prev && prev !== plugin) console.warn(`yuhwa: plugin "${plugin}" replaces ${what} "${name}" of plugin "${prev}"`);
  owners.set(key, plugin);
}

/** the tables as they were before the first plugin, so `unuse` can rebuild them */
let baseline: (() => void) | undefined;

function snapshot(): () => void {
  const sets = [KNOWN_SETTINGS].map((s) => [s, [...s]] as const);
  const maps = [PANELS, STATEMENTS, SHAPE_KINDS, MARKER_KINDS, registry.frames].map((m) => [m, [...m]] as const);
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
  ].map((l) => [l as unknown[], [...l]] as const);
  // ENUMS.head and ENUMS.tail may be one array: keep that
  const enums = Object.entries(ENUMS).map(([k, v]) => [k, v, [...v]] as const);
  const themes = { ...THEMES };
  const aliases = { ...SHAPE_ALIASES };
  return () => {
    for (const [s, v] of sets) {
      s.clear();
      for (const x of v) s.add(x);
    }
    for (const [m, v] of maps) {
      m.clear();
      for (const [k, x] of v) (m as Map<string, unknown>).set(k, x);
    }
    for (const [l, v] of lists) l.splice(0, l.length, ...v);
    for (const k of Object.keys(ENUMS)) delete ENUMS[k];
    for (const [k, arr, v] of enums) {
      arr.splice(0, arr.length, ...v);
      ENUMS[k] = arr;
    }
    for (const k of Object.keys(THEMES)) delete THEMES[k];
    Object.assign(THEMES, themes);
    for (const k of Object.keys(SHAPE_ALIASES)) delete SHAPE_ALIASES[k];
    Object.assign(SHAPE_ALIASES, aliases);
    owners.clear();
  };
}

/** Register plugins. Registering the same plugin name twice is a no-op. */
export function use(...plugins: YuhwaPlugin[]): void {
  baseline ??= snapshot();
  for (const p of plugins) {
    if (registry.plugins.some((q) => q.name === p.name)) continue;
    registry.plugins.push(p);
    const w = guarded(p);
    for (const t of p.themes ?? []) registerTheme(t);
    for (const r of w.rows) {
      claim('row', r.kind, p.name);
      // a row kind registered again replaces the old one where it was: parse order matters
      const at = registry.rows.findIndex((x) => x.kind === r.kind);
      if (at >= 0) registry.rows[at] = r;
      else registry.rows.push(r);
    }
    for (const fr of w.frames) {
      claim('frame', fr.name, p.name);
      registry.frames.set(fr.name, fr);
    }
    for (const dec of w.decorations) {
      const at = registry.decorations.findIndex((x) => x.name === dec.name);
      if (at >= 0) registry.decorations[at] = dec;
      else registry.decorations.push(dec);
      KNOWN_SETTINGS.add(dec.setting);
    }
    for (const pk of w.panels) {
      claim('panel', pk.name, p.name);
      PANELS.set(pk.name, pk);
    }
    for (const st of w.statements) {
      claim('statement', st.keyword, p.name);
      STATEMENTS.set(st.keyword, st);
    }
    for (const sh of w.shapes) {
      claim('shape', sh.name, p.name);
      SHAPE_KINDS.set(sh.name, sh);
      if (!SHAPES.includes(sh.name)) SHAPES.push(sh.name);
      for (const a of sh.aliases ?? []) SHAPE_ALIASES[a] = sh.name;
    }
    for (const mk of w.markers) {
      claim('marker', mk.name, p.name);
      MARKER_KINDS.set(mk.name, mk);
    }
    addAll(
      (ENUMS.shape ??= []),
      // names first, then aliases: the choices read as the shapes, then the other spellings
      [...(p.shapes?.map((x) => x.name) ?? []), ...(p.shapes?.flatMap((x) => x.aliases ?? []) ?? [])],
    );
    addMarkers((ENUMS.head ??= []), p.markers);
    if (ENUMS.tail !== ENUMS.head) addMarkers((ENUMS.tail ??= []), p.markers);
    if (w.transform) TRANSFORMS.push(w.transform);
    if (w.afterLayout) AFTER_LAYOUT.push(w.afterLayout);
    if (w.postRender) POST_RENDER.push(w.postRender);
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

/**
 * Unregister a plugin by name: every table is rebuilt from the state before
 * the first `use` and the other plugins are registered again, in order.
 * Returns false when no plugin has that name.
 */
export function unuse(name: string): boolean {
  if (!baseline || !registry.plugins.some((p) => p.name === name)) return false;
  const keep = registry.plugins.filter((p) => p.name !== name);
  registry.plugins.length = 0;
  baseline();
  use(...keep);
  return true;
}
