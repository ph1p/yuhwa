/**
 * Mermaid `architecture-beta` → yuhwa groups, nodes and edges.
 *
 * Groups nest, services keep their icon, junctions become small dots. Each
 * edge's sides (`L`, `R`, `T`, `B`) become `exit` and `enter`, and also place
 * the far node next to the near one (`right-of`, `below`, …), so the grid
 * Mermaid draws carries over.
 */
import { Graph } from './graph.ts';
import { type Converter, cleanLabel, readLines, titleOf } from './util.ts';

const ICONS: Record<string, string> = {
  cloud: '☁️',
  database: '🗄️',
  disk: '💾',
  internet: '🌐',
  server: '🖥️',
};

const SIDES: Record<string, { side: string; place: string }> = {
  L: { side: 'left', place: 'left-of' },
  R: { side: 'right', place: 'right-of' },
  T: { side: 'top', place: 'above' },
  B: { side: 'bottom', place: 'below' },
};

// `group id(icon)[Title] in parent`, `service id(icon)[Title] in parent`, `junction id in parent`
const ITEM_RE = /^(group|service|junction)\s+([\w-]+)(?:\s*\(([^)]*)\))?(?:\s*\[([^\]]*)\])?(?:\s*in\s+([\w-]+))?\s*$/;
// `a{group}:R <--> L:b{group}`
const EDGE_RE = /^([\w-]+)(\{group\})?\s*:\s*([LRTB])\s*(<?)--(>?)\s*([LRTB])\s*:\s*([\w-]+)(\{group\})?$/;
const ALIGN_RE = /^align\s+(row|column)\s+(.+)$/;

/** an edge between two services and the sides it leaves and enters by */
interface Placement {
  from: string;
  fromSide: string;
  to: string;
  toSide: string;
}

export const architecture: Converter = (lines, ctx) => {
  const graph = new Graph();
  graph.settings.push('direction: right');
  if (ctx.title) {
    graph.settings.unshift(`title: ${JSON.stringify(ctx.title)}`);
  }
  const icon = (name: string | undefined, line: number) => {
    if (!name) {
      return undefined;
    }
    const emoji = ICONS[name.trim()];
    if (!emoji) {
      ctx.warnOnce(`icon:${name}`, line, `icon "${name}" has no equivalent and was dropped`);
    }
    return emoji;
  };
  const pending: { from: string; to: string; arrow: string; props: string[]; line: number }[] = [];
  const places: Placement[] = [];
  const aligns: string[] = [];

  readLines({ lines, index: 0 }, ctx, (line) => {
    const title = titleOf(line.text);
    if (title !== undefined) {
      graph.settings.unshift(`title: ${JSON.stringify(title)}`);
      return true;
    }
    const item = line.text.match(ITEM_RE);
    if (item) {
      const [, kind, raw, iconName, label, parent] = item;
      const parentId = parent ? graph.id(parent) : undefined;
      if (parent && !graph.groups.has(parentId!)) {
        ctx.warn(line.line, `group "${parent}" is not declared before "${raw}"`);
      }
      const emoji = icon(iconName, line.line);
      const text = label !== undefined ? cleanLabel(label) : undefined;
      if (kind === 'group') {
        const group = graph.group(raw, parentId);
        group.label = emoji ? `${emoji} ${text ?? raw}` : (text ?? raw);
      } else if (kind === 'service') {
        const node = graph.node(raw, parentId);
        node.label = text ?? raw;
        if (emoji) {
          node.props.push(`icon: ${emoji}`);
        }
      } else {
        const node = graph.node(raw, parentId);
        node.label = '';
        node.classes.push('junction');
      }
      return true;
    }
    const edge = line.text.match(EDGE_RE);
    if (edge) {
      const [, from, fromGroup, fromSide, back, forward, toSide, to, toGroup] = edge;
      const exit = SIDES[fromSide].side;
      const enter = SIDES[toSide].side;
      const arrow = back && forward ? '<->' : back || forward ? '->' : '--';
      // `a <-- b` points at a: write it as `b -> a`. An undirected edge that
      // leaves a's left or top side is turned round too, so it runs with the flow.
      const flip = arrow === '--' || arrow === '<->' ? fromSide === 'L' || fromSide === 'T' : Boolean(back);
      const props = flip ? [`exit: ${enter}`, `enter: ${exit}`] : [`exit: ${exit}`, `enter: ${enter}`];
      // a directed edge against the flow must not reorder the ranks
      const against = flip ? toSide === 'L' || toSide === 'T' : fromSide === 'L' || fromSide === 'T';
      if (against) {
        props.push('constraint: false');
      }
      pending.push({
        from: flip ? to : from,
        to: flip ? from : to,
        arrow,
        props,
        line: line.line,
      });
      if (fromGroup || toGroup) {
        // yuhwa edges end on nodes, so `server{group}` ends on server itself
        ctx.warnOnce('group-edge', line.line, 'edges from a {group} end on the service instead of its group');
      } else {
        places.push({ from, fromSide, to, toSide });
      }
      return true;
    }
    const align = line.text.match(ALIGN_RE);
    if (align) {
      const ids = align[2]
        .split(/[\s,]+/)
        .filter(Boolean)
        .map((id) => graph.id(id));
      aligns.push(`align ${align[1] === 'row' ? 'top' : 'left'} ${ids.join(' ')}`);
      return true;
    }
    return false;
  });

  for (const pendingEdge of pending) {
    graph.edge(
      known(graph, pendingEdge.from, pendingEdge.line, ctx),
      known(graph, pendingEdge.to, pendingEdge.line, ctx),
      pendingEdge.arrow,
      undefined,
      pendingEdge.props,
    );
  }

  place(graph, places);
  if (aligns.length) {
    graph.layout.push(...aligns);
  }
  if ([...graph.nodes.values()].some((node) => node.classes.includes('junction'))) {
    graph.classDefs.push('.junction [shape: circle, width: 10, height: 10, fill: #94a3b8, stroke: #94a3b8]');
  }
  return graph.emit();
};

function known(graph: Graph, raw: string, line: number, ctx: Parameters<Converter>[1]) {
  if (!graph.has(raw)) {
    ctx.warn(line, `"${raw}" is not declared; it was added as a service`);
    graph.node(raw).label = raw;
  }
  return graph.id(raw);
}

/**
 * One placement per node from the edge sides, breadth first: the first node
 * stays put, each neighbour lands on the side its edge leaves from.
 */
function place(graph: Graph, edges: Placement[]) {
  const placed = new Set<string>();
  const nodeOf = (raw: string) => graph.nodes.get(graph.id(raw));
  const next = () => {
    for (const { from, fromSide, to, toSide } of edges) {
      const fromNode = nodeOf(from);
      const toNode = nodeOf(to);
      if (!fromNode || !toNode || fromNode === toNode) {
        continue;
      }
      // from's side faces to: to sits on that side of from
      if (placed.has(fromNode.id) && !placed.has(toNode.id) && fromNode.group === toNode.group) {
        toNode.props.push(`${SIDES[fromSide].place}: ${fromNode.id}`);
        placed.add(toNode.id);
        return true;
      }
      if (placed.has(toNode.id) && !placed.has(fromNode.id) && fromNode.group === toNode.group) {
        fromNode.props.push(`${SIDES[toSide].place}: ${toNode.id}`);
        placed.add(fromNode.id);
        return true;
      }
    }
    return false;
  };
  for (const node of graph.nodes.values()) {
    if (placed.has(node.id)) {
      continue;
    }
    placed.add(node.id);
    while (next()) {
      // keep placing from what is placed
    }
  }
}
