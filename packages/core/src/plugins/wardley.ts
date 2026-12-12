/**
 * Wardley maps as a panel, after the OWM / Mermaid wardley-beta model:
 *
 *   wardley tea "Tea shop" {
 *     anchor Business at 0.95 0.63
 *     component Cup of Tea at 0.79 0.61
 *     component Kettle at 0.43 0.35 [build]
 *     component Power at 0.1 0.7 [amber]
 *     Business -> Cup of Tea
 *     Cup of Tea -> Kettle
 *     Kettle -> Power
 *     evolve Kettle to 0.62
 *     note Standardising power allows Kettles to evolve faster at 0.3 0.49
 *   }
 *
 * Places are `at visibility evolution` from 0 to 1: visibility runs from
 * the bottom (invisible) to the top (visible to the user), evolution from
 * genesis on the left to commodity on the right. `evolution A -> B -> C -> D`
 * renames the stages (`Custom@0.4` sets where one ends). Links: `A -> B` is
 * a value-chain dependency, `[dashed]` after it dashes it, `A +> B` / `A +< B` /
 * `A +<> B` / `A +'label'> B` are flows; `: label` after a link labels it. A
 * `pipeline Name` line followed by indented `component X at evolution` lines
 * draws the components in a box under Name; `pipeline Name 0.3..0.7` draws
 * just the box.
 *
 * Draggable parts (`layout { tea:kettle 12 -8 }`): a component, by its name in
 * lower case with `-` for spaces when that is unique, else `c<n>`, moves by
 * that many px and the drag writes new coordinates; so do `evolve-<id>` (the
 * ghost an evolve points at), `note<n>` and `force<n>`
 * (accelerators and deaccelerators, counted together). `size DX DY` makes the map larger.
 *
 * Header props: `grid: hide` drops the stage lines, `x-label` / `y-label`
 * rename the axis titles (`none` hides one), `components: filled` fills the
 * dots.
 */
import type { PanelHandle, PanelEditing, PanelKind, YuhwaPlugin } from '../plugin.ts';
import { editWardley } from './wardley/edit.ts';
import { extraHandles, moveNode } from './wardley/handles.ts';
import { wardleyParts } from './wardley/parts.ts';
import { parseWardley, type Wardley } from './wardley/parse.ts';
import { geometry, renderWardley } from './wardley/render.ts';

const EXAMPLE = `wardley tea "Tea shop" {
  anchor Business at 0.95 0.63
  component Cup of Tea at 0.79 0.61
  component Kettle at 0.43 0.35 [build]
  component Power at 0.1 0.7 [#f59e0b]
  Business -> Cup of Tea
  Cup of Tea -> Kettle
  Kettle -> Power
  evolve Kettle to 0.62
  note Standardising power allows kettles to evolve faster at 0.3 0.49
}`;

function stageAt(data: Wardley, evolution: number) {
  return (data.stages.find((stage) => evolution <= stage.end) ?? data.stages[data.stages.length - 1])?.label ?? '';
}

function wardleyText(data: Wardley, opts: { ascii: boolean }): string[] {
  const arrow = opts.ascii ? '->' : '→';
  const flows = { none: arrow, to: '+>', from: '+<', both: '+<>' };
  const place = (visibility: number, evolution: number) => `${visibility} ${evolution}`;
  const lines: string[] = [];
  const nameWidth = Math.max(0, ...data.nodes.map((node) => node.name.length));
  for (const node of data.nodes) {
    const tags = [...node.decorators, ...(node.tone ? [node.tone] : [])];
    const pipeline = node.pipeline ? ` in pipeline ${node.pipeline}` : '';
    const suffix = `${tags.length ? ` [${tags.join(', ')}]` : ''}${pipeline}`;
    lines.push(
      `${node.kind.padEnd(9)} ${node.name.padEnd(nameWidth)}  vis ${String(node.vis).padEnd(4)}  evo ${String(node.evo).padEnd(4)}  ${stageAt(data, node.evo)}${suffix}`,
    );
  }
  for (const pipeline of data.pipelines) {
    const span = pipeline.span ? ` ${pipeline.span[0]}..${pipeline.span[1]}` : '';
    lines.push(`pipeline ${pipeline.parent}${span}`);
  }
  for (const link of data.links) {
    const label = link.label ? `: ${link.label}` : '';
    lines.push(
      `${link.from} ${link.arrow === 'none' ? arrow : flows[link.arrow]} ${link.to}${link.dashed ? ' [dashed]' : ''}${label}`,
    );
  }
  for (const evolve of data.evolves) {
    lines.push(`evolve ${evolve.name} ${arrow} evo ${evolve.evo}`);
  }
  for (const note of data.notes) {
    lines.push(`note (${place(note.vis, note.evo)}): ${note.text}`);
  }
  for (const force of data.forces) {
    lines.push(`${force.kind} (${place(force.vis, force.evo)}): ${force.text}`);
  }
  for (const annotation of data.annotations) {
    lines.push(`annotation ${annotation.n}: ${annotation.text}`);
  }
  return lines;
}

export const wardleyKind: PanelKind<Wardley> = {
  name: 'wardley',
  title: 'Wardley map',
  description: 'Components placed by visibility and evolution, with their links.',
  guide:
    "A Wardley map. Places are `at visibility evolution`, both from 0 to 1 (top is visible, right is commodity). `anchor Name at v e` is a user need, `component Name at v e` a component; a trailing `[ ]` takes the decorators `build`, `buy`, `outsource`, `market` and `inertia`, a color and `label: dx dy` (e.g. `component Kettle at 0.43 0.35 [build, #f59e0b]`). `A -> B` links the value chain, `A -> B [dashed]` dashed, `A +> B`, `A +< B`, `A +<> B` and `A +'label'> B` are flows, `: text` labels a link. `evolve Name to 0.8` draws where a component is heading, `note text at v e` a note, `accelerator text at v e` / `deaccelerator text at v e` a force, `annotation 1 at v e: text` numbered markers (several places separated by commas; listed under the map, or at `annotations at v e`). `pipeline Name` followed by indented `component X at e` lines puts components in a box under Name; `pipeline Name 0.3..0.7` draws only the box. `evolution Genesis -> Custom -> Product -> Commodity` renames the stages; `Custom@0.4` sets where one ends.",
  layoutParts:
    'a component or anchor by its name (lower case, `-` for spaces), else `c<n>`, moves by `DX DY`, as do `evolve-<id>`, `note<n>` and `force<n>` (accelerators and deaccelerators, counted together); `size DX DY` grows the map',
  syntax:
    'wardley id "Title" { anchor User at 0.95 0.6; component Kettle at 0.4 0.35; User -> Kettle; evolve Kettle to 0.6 }',
  options: {
    grid: ['show', 'hide'],
    components: ['ring', 'filled'],
    'x-label': 'text',
    'y-label': 'text',
  },
  help: {
    grid: 'the dashed lines between the evolution stages',
    components: 'components as rings (default) or filled dots',
    'x-label': 'the evolution axis title (default Evolution; none hides it)',
    'y-label': 'the value chain axis title (default Value chain; none hides it)',
  },
  example: EXAMPLE,
  text: wardleyText,
  parse: (body, props, warn) => parseWardley(body, warn, props),
  measure(data, ctx) {
    const layout = geometry(data, ctx);
    return { w: layout.w, h: layout.h };
  },
  render: renderWardley,
};

/** The editor's half of {@link wardleyKind}: drag handles and part edits. */
export const wardleyEditing: PanelEditing<Wardley> = {
  parts: wardleyParts,
  editPart: editWardley,
  adds: 'component',
  handles(data, box, ctx) {
    const layout = geometry(data, ctx);
    const ox = box.x + layout.left;
    const oy = box.y + layout.top;
    return [
      ...data.nodes.map((node): PanelHandle => {
        const place = layout.pos.get(node.name)!;
        return {
          part: node.id,
          x: ox + place.x,
          y: oy + place.y,
          axis: node.pipeline ? 'x' : 'xy',
          title: `move ${node.name}`,
          editPosition: (body, offset) =>
            moveNode(body, node, node.vis - offset.y / layout.H, node.evo + offset.x / layout.W),
        };
      }),
      ...extraHandles(data, layout, ox, oy),
      { part: 'size', x: ox + layout.W, y: oy + layout.H, title: 'resize' },
    ];
  },
};

export const wardley: YuhwaPlugin = {
  name: 'wardley',
  description: 'Adds the Wardley map panel.',
  panels: [wardleyKind],
};
