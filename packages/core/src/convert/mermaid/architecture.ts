/**
 * Mermaid `architecture-beta` → yuhwa groups, nodes and edges.
 *
 * Groups nest, services keep their icon, junctions become small dots. Each
 * edge's sides (`L`, `R`, `T`, `B`) become `exit` and `enter`, and also place
 * the far node next to the near one (`right-of`, `below`, …), so the grid
 * Mermaid draws carries over.
 */
import { Graph, type GNode } from './graph.ts';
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
const ITEM_RE = /^(group|service|junction)\s+([\w-]+)\s*(?:\(([^)]*)\))?\s*(?:\[([^\]]*)\])?\s*(?:in\s+([\w-]+))?$/;
// `a{group}:R <--> L:b{group}`
const EDGE_RE = /^([\w-]+)(\{group\})?\s*:\s*([LRTB])\s*(<?)--(>?)\s*([LRTB])\s*:\s*([\w-]+)(\{group\})?$/;
const ALIGN_RE = /^align\s+(row|column)\s+(.+)$/;

export const architecture: Converter = (lines, ctx) => {
  const g = new Graph();
  g.settings.push('direction: right');
  if (ctx.title) {
    g.settings.unshift(`title: ${JSON.stringify(ctx.title)}`);
  }
  const icon = (name: string | undefined, line: number): string | undefined => {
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
  const places: { a: string; s1: string; b: string; s2: string }[] = [];
  const aligns: string[] = [];

  readLines({ lines, index: 0 }, ctx, (l) => {
    const title = titleOf(l.text);
    if (title !== undefined) {
      g.settings.unshift(`title: ${JSON.stringify(title)}`);
      return true;
    }
    const item = l.text.match(ITEM_RE);
    if (item) {
      const [, kind, raw, iconName, label, parent] = item;
      const parentId = parent ? g.id(parent) : undefined;
      if (parent && !g.groups.has(parentId!)) {
        ctx.warn(l.line, `group "${parent}" is not declared before "${raw}"`);
      }
      const emoji = icon(iconName, l.line);
      const text = label !== undefined ? cleanLabel(label) : undefined;
      if (kind === 'group') {
        const grp = g.group(raw, parentId);
        grp.label = emoji ? `${emoji} ${text ?? raw}` : (text ?? raw);
      } else if (kind === 'service') {
        const node = g.node(raw, parentId);
        node.label = text ?? raw;
        if (emoji) {
          node.props.push(`icon: ${emoji}`);
        }
      } else {
        const node = g.node(raw, parentId);
        node.label = '';
        node.classes.push('junction');
      }
      return true;
    }
    const edge = l.text.match(EDGE_RE);
    if (edge) {
      const [, a, ga, s1, back, fwd, s2, b, gb] = edge;
      const exit = SIDES[s1].side;
      const enter = SIDES[s2].side;
      const arrow = back && fwd ? '<->' : back || fwd ? '->' : '--';
      // `a <-- b` points at a: write it as `b -> a`. An undirected edge that
      // leaves a's left or top side is turned round too, so it runs with the flow.
      const flip = arrow === '--' || arrow === '<->' ? s1 === 'L' || s1 === 'T' : Boolean(back);
      const props = flip ? [`exit: ${enter}`, `enter: ${exit}`] : [`exit: ${exit}`, `enter: ${enter}`];
      // a directed edge against the flow must not reorder the ranks
      const against = flip ? s2 === 'L' || s2 === 'T' : s1 === 'L' || s1 === 'T';
      if (against) {
        props.push('constraint: false');
      }
      pending.push({
        from: flip ? b : a,
        to: flip ? a : b,
        arrow,
        props,
        line: l.line,
      });
      if (ga || gb) {
        // yuhwa edges end on nodes, so `server{group}` ends on server itself
        ctx.warnOnce('group-edge', l.line, 'edges from a {group} end on the service instead of its group');
      } else {
        places.push({ a, s1, b, s2 });
      }
      return true;
    }
    const align = l.text.match(ALIGN_RE);
    if (align) {
      const ids = align[2]
        .split(/[\s,]+/)
        .filter(Boolean)
        .map((id) => g.id(id));
      aligns.push(`align ${align[1] === 'row' ? 'top' : 'left'} ${ids.join(' ')}`);
      return true;
    }
    return false;
  });

  for (const e of pending) {
    g.edge(known(g, e.from, e.line, ctx), known(g, e.to, e.line, ctx), e.arrow, undefined, e.props);
  }

  place(g, places);
  if (aligns.length) {
    g.layout.push(...aligns);
  }
  if ([...g.nodes.values()].some((n) => n.classes.includes('junction'))) {
    g.classDefs.push('.junction [shape: circle, width: 10, height: 10, fill: #94a3b8, stroke: #94a3b8]');
  }
  return g.emit();
};

function known(g: Graph, raw: string, line: number, ctx: Parameters<Converter>[1]): string {
  if (!g.has(raw)) {
    ctx.warn(line, `"${raw}" is not declared; it was added as a service`);
    g.node(raw).label = raw;
  }
  return g.id(raw);
}

/**
 * One placement per node from the edge sides, breadth first: the first node
 * stays put, each neighbour lands on the side its edge leaves from.
 */
function place(g: Graph, edges: { a: string; s1: string; b: string; s2: string }[]): void {
  const placed = new Set<string>();
  const nodeOf = (raw: string): GNode | undefined => g.nodes.get(g.id(raw));
  const next = (): boolean => {
    for (const { a, s1, b, s2 } of edges) {
      const na = nodeOf(a);
      const nb = nodeOf(b);
      if (!na || !nb || na === nb) {
        continue;
      }
      // a's side s1 faces b: b sits on that side of a
      if (placed.has(na.id) && !placed.has(nb.id) && na.group === nb.group) {
        nb.props.push(`${SIDES[s1].place}: ${na.id}`);
        placed.add(nb.id);
        return true;
      }
      if (placed.has(nb.id) && !placed.has(na.id) && na.group === nb.group) {
        na.props.push(`${SIDES[s2].place}: ${nb.id}`);
        placed.add(na.id);
        return true;
      }
    }
    return false;
  };
  for (const n of g.nodes.values()) {
    if (placed.has(n.id)) {
      continue;
    }
    placed.add(n.id);
    while (next()) {
      // keep placing from what is placed
    }
  }
}
