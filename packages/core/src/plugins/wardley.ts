/**
 * Wardley maps as a panel, in the OWM / Mermaid wardley-beta syntax:
 *
 *   wardley tea "Tea shop" {
 *     anchor Business [0.95, 0.63]
 *     component Cup of Tea [0.79, 0.61]
 *     component Kettle [0.43, 0.35] (build)
 *     component Power [0.1, 0.7] [amber]
 *     Business -> Cup of Tea
 *     Cup of Tea -> Kettle
 *     Kettle -> Power
 *     evolve Kettle 0.62
 *     note Standardising power allows Kettles to evolve faster [0.3, 0.49]
 *   }
 *
 * Coordinates are `[visibility, evolution]` from 0 to 1: visibility runs from
 * the bottom (invisible) to the top (visible to the user), evolution from
 * genesis on the left to commodity on the right. `evolution A -> B -> C -> D`
 * renames the stages (`Custom@0.4` sets where one ends). Links: `A -> B` is
 * a value-chain dependency, `A -.-> B` dashed, `A +> B` / `A +< B` /
 * `A +<> B` / `A +'label'> B` flows; `; label` after a link labels it. A
 * `pipeline Name` line followed by indented `component X [evolution]` lines
 * draws the components in a box under Name.
 *
 * Draggable parts (`layout { tea:kettle 12 -8 }`): a component, by its name in
 * lower case with `-` for spaces when that is unique, else `c<n>`, moves by
 * that many px and the drag writes new coordinates; `size DX DY` makes the map
 * larger.
 */
import type { PanelHandle, PanelKind, YuhwaPlugin } from '../plugin.ts';
import { onlyColor, recolor, setTrailingProp } from '../plugin.ts';
import { parseWardley, type Wardley, type WNode } from './wardley/parse.ts';
import { geometry, renderWardley } from './wardley/render.ts';

const COORD2_RE = /\[\s*(-?\d*\.?\d+)\s*,\s*(-?\d*\.?\d+)\s*\]/d;
const COORD1_RE = /\[\s*(-?\d*\.?\d+)\s*\]/d;

const round = (v: number) => Number(Math.min(1, Math.max(0, v)).toFixed(3));

/** write a component's new place into its line, keeping everything else */
function moveNode(body: string[], n: WNode, vis: number, evo: number): string[] | null {
  const line = body[n.line];
  if (line === undefined) {
    return null;
  }
  const out = [...body];
  if (n.pipeline) {
    const m = COORD1_RE.exec(line);
    if (!m?.indices?.[1]) {
      return null;
    }
    const [a, b] = m.indices[1];
    out[n.line] = line.slice(0, a) + round(evo) + line.slice(b);
    return out;
  }
  const m = COORD2_RE.exec(line);
  if (!m?.indices?.[1] || !m.indices[2]) {
    return null;
  }
  const [a, b] = m.indices[1];
  const [c, d] = m.indices[2];
  out[n.line] = line.slice(0, a) + round(vis) + line.slice(b, c) + round(evo) + line.slice(d);
  return out;
}

export const wardleyKind: PanelKind<Wardley> = {
  name: 'wardley',
  guide:
    "A Wardley map in the OWM / Mermaid wardley-beta syntax. Coordinates are `[visibility, evolution]` from 0 to 1 (top is visible, right is commodity). `anchor Name [v, e]` is a user need, `component Name [v, e]` a component, followed by decorators `(build)`, `(buy)`, `(outsource)`, `(market)` or `(inertia)`, `label [dx, dy]` and a `[color]`. `A -> B` links the value chain, `A -.-> B` dashed, `A +> B`, `A +< B`, `A +<> B` and `A +'label'> B` are flows, `; text` labels a link. `evolve Name 0.8` draws where a component is heading, `note text [v, e]` a note, `accelerator text [v, e]` / `deaccelerator text [v, e]` a force, `annotation 1,[v, e] text` numbered markers (listed under the map, or at `annotations [v, e]`). `pipeline Name` followed by indented `component X [e]` lines puts components in a box under Name. `evolution Genesis -> Custom -> Product -> Commodity` renames the stages; `Custom@0.4` sets where one ends.",
  layoutParts:
    'a component or anchor by its name (lower case, `-` for spaces), else `c<n>`, moves by `DX DY`; `size DX DY` grows the map',
  syntax:
    'wardley id "Title" { anchor User [0.95, 0.6]; component Kettle [0.4, 0.35]; User -> Kettle; evolve Kettle 0.6 }',
  parse: (body, _props, warn) => parseWardley(body, warn),
  measure(w, ctx) {
    const g = geometry(w, ctx);
    return { w: g.w, h: g.h };
  },
  render: renderWardley,
  parts: (w) => w.nodes.map((n) => ({ id: n.id, label: n.name, kind: n.kind, tone: n.tone })),
  editPart: recolor((body, id, tone, w) => {
    const n = w.nodes.find((x) => x.id === id);
    if (!n || body[n.line] === undefined) {
      return null;
    }
    const out = [...body];
    out[n.line] = setTrailingProp(body[n.line], 'color', tone || null, onlyColor);
    return out;
  }),
  handles(w, box, ctx) {
    const g = geometry(w, ctx);
    const ox = box.x + g.left;
    const oy = box.y + g.top;
    return [
      ...w.nodes.map((n): PanelHandle => {
        const p = g.pos.get(n.name)!;
        return {
          part: n.id,
          x: ox + p.x,
          y: oy + p.y,
          axis: n.pipeline ? 'x' : 'xy',
          title: `move ${n.name}`,
          editPosition: (body, offset) => moveNode(body, n, n.vis - offset.y / g.H, n.evo + offset.x / g.W),
        };
      }),
      { part: 'size', x: ox + g.W, y: oy + g.H, title: 'resize' },
    ];
  },
};

export const wardley: YuhwaPlugin = {
  name: 'wardley',
  panels: [wardleyKind],
};
