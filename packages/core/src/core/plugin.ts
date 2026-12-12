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
import { registerTheme } from './theme.ts';
import { NODE_PROPS, EDGE_PROPS, GROUP_PROPS, ENUMS, BOOLS, NUMBERS } from './lint.ts';
import { KNOWN_SETTINGS } from './settings.ts';
import { PANELS, STATEMENTS, TRANSFORMS } from './registry.ts';
import { SHAPE_KINDS, MARKER_KINDS, AFTER_LAYOUT, POST_RENDER, type ShapeKind, type MarkerKind } from './extend.ts';
import { SHAPES, SHAPE_ALIASES } from './shapes.ts';
import { claim } from './guard.ts';
import { PANEL_ALIASES } from './foreign.ts';
import type { PartEdit, PartChange } from './types.ts';
import type { PanelCtx, PanelKind, Registry, YuhwaPlugin } from './plugin/types.ts';
import { guarded } from './plugin/guarded.ts';
import { snapshot } from './plugin/snapshot.ts';

export type { ShapeKind, MarkerKind };
export { optionKind } from './plugin/types.ts';
export type {
  RowCtx,
  RowPaint,
  RowKind,
  FrameKind,
  Decoration,
  PanelCtx,
  PanelOption,
  PanelKind,
  PanelEditing,
  StatementKind,
  YuhwaPlugin,
  Registry,
} from './plugin/types.ts';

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

/** the tables as they were before the first plugin, so `unuse` can rebuild them */
let baseline: (() => void) | undefined;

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
  baseline ??= snapshot(registry);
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
