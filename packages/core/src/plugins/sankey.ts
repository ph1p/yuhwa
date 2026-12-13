/**
 * Sankey diagrams as a panel:
 *
 *   sankey energy "Energy" {
 *     links: gradient
 *     unit: " TWh"
 *     Coal -> Electricity: 40
 *     Gas -> Electricity: 25
 *     Electricity -> Homes: 38
 *     Electricity, Industry, 27
 *     Electricity [amber]
 *   }
 *
 * A flow is `Source -> Target: value`, or a CSV row `Source,Target,value` as in
 * Mermaid (fields with commas in double quotes, `""` for a quote). A line with
 * just a name, `Name [color]`, colors that node (and fixes its place in the
 * order). `[color]` at the end of a flow colors that one link.
 *
 * Nodes fall into columns by the longest path from a source, stack in each
 * column and grow with their total (the larger of what flows in and out).
 * Links are ribbons as wide as their value. A flow that would close a loop is
 * dropped with a warning.
 *
 * Editors list the nodes (rename, color, remove, add a flow from it) and the
 * links (source, target, value, color, order); see `sankey-edit.ts`.
 *
 * Draggable part (`layout { energy size by 80 40 }`): the bottom right corner
 * makes the plot wider and taller.
 */
import type { YuhwaPlugin, PanelEditing, PanelKind } from '../plugin.ts';
import { plainText } from '../plugin.ts';
import { editSankey, sankeyParts } from './sankey-edit.ts';
import { maxOf, formatNumber } from './shared.ts';
import { renderSankey } from './sankey/render.ts';
import { geometry } from './sankey/geometry.ts';
import { ALIGNS, csvFields, LINK_MODES, parseSankey, type Sankey } from './sankey/parse.ts';

export { csvFields };

const SANKEY_EXAMPLE = `sankey energy "Energy" {
  unit: " TWh"

  Coal -> Electricity: 40
  Gas -> Electricity: 25
  Gas -> Heat: 18
  Solar -> Electricity: 12
  Electricity -> Homes: 30
  Electricity -> Industry: 32
  Electricity -> Losses: 15
  Heat -> Homes: 18
  Solar [#f59e0b]
}`;

function sankeyText(chart: Sankey, opts: { ascii: boolean }): string[] {
  const arrow = opts.ascii ? '->' : '→';
  const nodeName = (index: number) => plainText(chart.nodes[index].name);
  const out: string[] = [];
  chart.nodes.forEach((_, index) => {
    const inflow = chart.links.filter((link) => link.t === index).reduce((acc, link) => acc + link.value, 0);
    const flows = chart.links.filter((link) => link.s === index);
    const outflow = flows.reduce((acc, link) => acc + link.value, 0);
    out.push(`${nodeName(index)}  ${formatNumber(Math.max(inflow, outflow))}`);
    const width = maxOf(
      flows.map((link) => nodeName(link.t).length),
      0,
    );
    for (const link of flows) {
      out.push(`  ${arrow} ${nodeName(link.t).padEnd(width)}  ${formatNumber(link.value)}`);
    }
  });
  return out;
}

export const sankeyKind: PanelKind<Sankey> = {
  name: 'sankey',
  title: 'Sankey diagram',
  description: 'Flows between nodes, with band width set by the value.',
  guide:
    'one flow per line, `Source -> Target: value` or the Mermaid CSV row `Source,Target,value` (quote fields with commas); `Name [color]` colors a node; `[color]` after a flow colors that link. Columns follow the flows; loops are dropped.',
  layoutParts: '`size DX DY` makes the plot wider and taller',
  syntax: 'sankey id "Title" { links: gradient; Coal -> Power: 40; Power -> Homes: 30 }',
  parse: parseSankey,
  example: SANKEY_EXAMPLE,
  text: sankeyText,
  measure(chart, ctx) {
    if (!chart.nodes.length) {
      return { w: 0, h: 0 };
    }
    const geom = geometry(chart, ctx);
    return { w: geom.width, h: geom.height };
  },
  render: (chart, box, ctx) => (chart.nodes.length ? renderSankey(chart, box, ctx) : ''),
  options: {
    links: [...LINK_MODES],
    'link-color': 'color',
    align: [...ALIGNS],
    values: ['show', 'hide'],
    unit: 'text',
    'node-width': 'number',
    gap: 'number',
  },
  help: {
    links: 'link color: of the source node, the target node, or a gradient between them',
    'link-color': 'one color for every link, instead of `links`',
    align: 'which column nodes go to: sinks to the right (justify), as early or as late as possible, or centred',
    values: 'show each node total after its name',
    unit: 'appended to every value as written: quote it to keep a leading space (" TWh"), "%" or k sit flush; a currency sign ($, €, £) goes in front',
    'node-width': 'width of the node bars in px',
    gap: 'space between nodes in one column in px',
  },
};

/** The editor's half of {@link sankeyKind}: drag handles and part edits. */
export const sankeyEditing: PanelEditing<Sankey> = {
  parts: sankeyParts,
  editPart: editSankey,
  adds: 'link',
  handles(chart, box, ctx) {
    if (!chart.nodes.length) {
      return [];
    }
    const geom = geometry(chart, ctx);
    return [{ part: 'size', x: box.x + geom.width, y: box.y + geom.height, title: 'resize sankey' }];
  },
};

export const sankey: YuhwaPlugin = {
  name: 'sankey',
  description: 'Adds the sankey diagram panel.',
  panels: [sankeyKind],
};
