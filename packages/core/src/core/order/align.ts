/** Placement props and `align`: checks, rank constraints and in-rank alignment. */
import type { Align, Diagram, Direction, LaidNode } from '../types.ts';
import { effectiveProps } from '../style.ts';
import { placementOf, propLine } from '../lint.ts';
import { nodesByRank, isHorizontal } from '../metrics.ts';
import type { VNode } from '../order.ts';
import type { RankEdge } from './ranks.ts';

/**
 * A placement that loses to the edges (`a -> b` and `b [left-of: a]` in a
 * left-to-right diagram) gets a warning instead of failing silently.
 */
export function checkPlacements(
  diagram: Diagram,
  placed: ReturnType<typeof placements>,
  rank: Map<string, number>,
): void {
  const bad: [string, string][] = [];
  for (const edge of placed.edges) {
    if (rank.get(edge.to)! <= rank.get(edge.from)!) {
      bad.push([edge.byNode!, edge.from === edge.byNode ? edge.to : edge.from]);
    }
  }
  for (const [id, [anchor]] of placed.order) {
    if (rank.get(id) !== rank.get(anchor)) {
      bad.push([id, anchor]);
    }
  }
  for (const [id, anchor] of placed.same) {
    if (rank.get(id) !== rank.get(anchor)) {
      bad.push([id, anchor]);
    }
  }
  for (const [id, anchor] of bad) {
    const node = diagram.nodes.get(id)!;
    const key = placementOf(effectiveProps(diagram, node))?.[0];
    if (!node.ref || !key) {
      continue;
    }
    const line = propLine(node, key)! + 1;
    const message = `${id} [${key}: ${anchor}] cannot be met: the edges between them run the other way, and the edges win`;
    if (!diagram.diagnostics.some((diagnostic) => diagnostic.line === line && diagnostic.message === message)) {
      diagram.diagnostics.push({ line, message, severity: 'warning', code: 'layout' });
    }
  }
}

/**
 * Placement props, turned into what the ranking understands. Along the rank
 * axis (`right-of` in a left-to-right diagram) a node goes one rank past its
 * anchor: a hidden edge. Across it (`below` there) the node shares the
 * anchor's rank and sits right after it (+1) or before it (-1). `rank` only
 * shares the rank. Unknown ids and self references are skipped; lint reports them.
 */
export function placements(
  diagram: Diagram,
  nodes: Map<string, LaidNode>,
  dir: Direction,
): { edges: RankEdge[]; order: Map<string, [string, number]>; same: string[][] } {
  const edges: RankEdge[] = [];
  const order = new Map<string, [string, number]>();
  const same: string[][] = [];
  const horiz = isHorizontal(dir);
  // the screen direction that is "one rank further"
  const forward = { right: 'right-of', left: 'left-of', down: 'below', up: 'above' }[dir];
  const back = { right: 'left-of', left: 'right-of', down: 'above', up: 'below' }[dir];
  for (const node of nodes.values()) {
    const placement = placementOf(effectiveProps(diagram, node.decl));
    if (!placement) {
      continue;
    }
    const [key, anchor] = placement;
    if (anchor === node.id || !nodes.has(anchor)) {
      continue;
    }
    const edge = { idx: -1, reversed: false, len: 1, hidden: true, byNode: node.id };
    if (key === forward) {
      edges.push({ from: anchor, to: node.id, ...edge });
    } else if (key === back) {
      edges.push({ from: node.id, to: anchor, ...edge });
    } else if (key === 'rank') {
      same.push([node.id, anchor]);
    }
    // the order axis runs down (left-to-right diagrams) or right (top-to-bottom ones)
    else {
      order.set(node.id, [anchor, key === (horiz ? 'below' : 'right-of') ? 1 : -1]);
    }
  }
  return { edges, order, same };
}

/**
 * Pull each set onto one rank (the deepest of its members), then push
 * successors down again so every edge still points forward. Edges inside a
 * set are ignored: the set wins.
 */
export function alignRanks(rank: Map<string, number>, edges: RankEdge[], sets: string[][]): void {
  const setOf = new Map<string, number>();
  sets.forEach((set, i) => set.forEach((id) => setOf.set(id, i)));
  for (let round = 0; round < 50; round++) {
    let changed = false;
    for (const set of sets) {
      const setRank = Math.max(...set.map((id) => rank.get(id)!));
      for (const id of set) {
        if (rank.get(id) !== setRank) {
          rank.set(id, setRank);
          changed = true;
        }
      }
    }
    for (const edge of edges) {
      const [source, target] = edge.reversed ? [edge.to, edge.from] : [edge.from, edge.to];
      if (setOf.has(source) && setOf.get(source) === setOf.get(target)) {
        continue;
      }
      const need = rank.get(source)! + (edge.len ?? 1);
      if (rank.get(target)! < need) {
        rank.set(target, need);
        changed = true;
      }
    }
    if (!changed) {
      return;
    }
  }
}

/**
 * `align` along the order axis: each aligned node or group moves as one block
 * so its edge (or centre) sits on the mean line of its set. A group's own
 * members (`within`) that share a rank move together as one row, so each row
 * lines up like a line of text. Returns the moved vnodes, which stay pinned
 * while the rest of the layout follows them.
 */
export function alignOrder(aligns: Align[], vnodes: Map<string, VNode>): Set<VNode> {
  const moved = new Set<VNode>();
  // a group id stands for every vnode inside it
  const inGroup = new Map<string, VNode[]>();
  if (aligns.length) {
    for (const vnode of vnodes.values()) {
      for (const group of vnode.path) {
        inGroup.get(group)?.push(vnode) ?? inGroup.set(group, [vnode]);
      }
    }
  }
  for (const { side, ids, within } of aligns) {
    let units = ids
      .map((id) => (vnodes.has(id) ? [vnodes.get(id)!] : (inGroup.get(id) ?? [])))
      .filter((unit) => unit.some((vnode) => vnode.real));
    if (within) {
      units = rows(units);
    }
    if (units.length < 2) {
      continue;
    }
    const anchor = (unit: VNode[]) => {
      const real = unit.filter((vnode) => vnode.real);
      const lo = Math.min(...real.map((vnode) => vnode.pos - vnode.oExt / 2));
      const hi = Math.max(...real.map((vnode) => vnode.pos + vnode.oExt / 2));
      return side === 'left' || side === 'top' ? lo : side === 'right' || side === 'bottom' ? hi : (lo + hi) / 2;
    };
    const anchors = units.map(anchor);
    const line = anchors.reduce((total, value) => total + value, 0) / anchors.length;
    units.forEach((unit, i) => {
      for (const vnode of unit) {
        vnode.pos += line - anchors[i];
        moved.add(vnode);
      }
    });
  }
  return moved;
}

/** units that share a rank, joined into one: the rows of a group's members */
function rows(units: VNode[][]) {
  const result: VNode[][] = [];
  for (const unit of units) {
    const ranks = new Set(unit.filter((vnode) => vnode.real).map((vnode) => vnode.rank));
    const hit = result.filter((row) => row.some((vnode) => vnode.real && ranks.has(vnode.rank)));
    result.splice(0, result.length, ...result.filter((row) => !hit.includes(row)), [...hit.flat(), ...unit]);
  }
  return result;
}

/** `align top a b` in a down diagram: the nodes of one rank share their top edge */
export function alignInRank(aligns: Align[], nodes: Map<string, LaidNode>, rank: Map<string, number>): void {
  for (const { side, ids } of aligns) {
    const [key, extent] = side === 'top' || side === 'bottom' ? (['y', 'h'] as const) : (['x', 'w'] as const);
    for (const rankNodes of nodesByRank(ids, nodes, rank)) {
      if (side === 'top' || side === 'left') {
        const lo = Math.min(...rankNodes.map((node) => node[key]));
        rankNodes.forEach((node) => (node[key] = lo));
      } else {
        const hi = Math.max(...rankNodes.map((node) => node[key] + node[extent]));
        rankNodes.forEach((node) => (node[key] = hi - node[extent]));
      }
    }
  }
}
