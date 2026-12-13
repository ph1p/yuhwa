import type { Box } from '../types.ts';
import { guard } from '../guard.ts';
import { rectPath } from '../shapes.ts';
import type { Decoration, FrameKind, PanelKind, RowKind, StatementKind, YuhwaPlugin } from './types.ts';
import type { MarkerKind, ShapeKind } from '../extend.ts';

/** a plugin's parts, each function wrapped so a throw becomes a diagnostic */
export interface GuardedPlugin {
  rows: RowKind[];
  frames: FrameKind[];
  decorations: Decoration[];
  shapes: ShapeKind[];
  markers: MarkerKind[];
  panels: PanelKind[];
  statements: StatementKind[];
  hooks: Pick<YuhwaPlugin, 'transform' | 'afterLayout' | 'postRender'>;
}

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

/** the kind each guarded panel copy was made from */
const ORIGINAL = new WeakMap<PanelKind, PanelKind>();

/** the kind `panel` was copied from by `guarded`, or `panel` itself */
export const originalOf = (panel: PanelKind): PanelKind => ORIGINAL.get(panel) ?? panel;

/** `panel` with its functions guarded; `parse` stays unwrapped: parse.ts reports a throw there and marks the panel failed */
export function guardedPanel(plugin: string, panel: PanelKind): PanelKind {
  const copy = wrap(
    plugin,
    (method) => `${panel.name} panel ${method === 'editPart' ? 'edit' : method}`,
    panel,
    FALLBACK.panel,
  );
  ORIGINAL.set(copy, panel);
  return copy;
}

/** copies of a plugin's parts whose every function reports a throw instead of passing it on */
export function guarded(plugin: YuhwaPlugin): GuardedPlugin {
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
    panels: (plugin.panels ?? []).map((panel) => guardedPanel(name, panel)),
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
