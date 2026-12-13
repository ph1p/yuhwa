import type { Diagram, LaidNode } from '../types.ts';
import { groupPath } from '../style.ts';
import { type GroupLayout, type RankEdge, type VNode } from '../order.ts';
import { EMPTY_LANE } from './lanes.ts';

/**
 * Bends a layout routes long edges through, summed: each is a node to order.
 * Past it, the longest edges are drawn straight instead, so a few edges that
 * span hundreds of ranks cannot take minutes to lay out.
 */
const MAX_DUMMIES = 20_000;

/** the edges, longest first, that must skip their bends to keep within MAX_DUMMIES */
function longEdgesOverBudget(edges: RankEdge[], rank: Map<string, number>): Set<number> {
  const span = (edge: RankEdge) => (edge.hidden ? 0 : Math.abs(rank.get(edge.to)! - rank.get(edge.from)!) - 1);
  let total = 0;
  for (const edge of edges) {
    total += Math.max(0, span(edge));
  }
  const out = new Set<number>();
  if (total <= MAX_DUMMIES) {
    return out;
  }
  const spans = edges
    .map((edge) => ({ idx: edge.idx, n: span(edge) }))
    .filter((entry) => entry.n > 0)
    .sort((left, right) => right.n - left.n);
  for (const entry of spans) {
    if (total <= MAX_DUMMIES) {
      break;
    }
    out.add(entry.idx);
    total -= entry.n;
  }
  return out;
}

export interface VirtualGraph {
  vnodes: Map<string, VNode>;
  /** edge idx to its dummy ids, in the order of the original edge */
  chains: Map<number, string[]>;
  layers: VNode[][];
  preds: Map<string, [string, number][]>;
  succs: Map<string, [string, number][]>;
}

/** the real nodes plus a dummy per rank a long edge crosses, grouped into one layer per rank */
export function buildVirtualGraph(
  diagram: Diagram,
  nodes: Map<string, LaidNode>,
  rank: Map<string, number>,
  rankEdges: RankEdge[],
  own: Map<string, GroupLayout>,
  horiz: boolean,
): VirtualGraph {
  const ids = [...nodes.keys()];
  const spans = (group: string | undefined) => group !== undefined && own.get(group)?.spansAllRanks === true;
  const vnodes = new Map<string, VNode>();
  for (const id of ids) {
    const node = nodes.get(id)!;
    vnodes.set(id, {
      id,
      real: true,
      path: groupPath(diagram, node.decl.group),
      oExt: horiz ? node.h : node.w,
      rExt: horiz ? node.w : node.h,
      rank: rank.get(id)!,
      pos: 0,
      u: 0,
    });
  }
  // an empty band still keeps its slot: a placeholder holds it open
  // built on the first band only: a graph without lanes skips it
  let filled: Set<string | undefined> | undefined;
  for (const group of own.keys()) {
    if (spans(group) && !(filled ??= new Set([...vnodes.values()].map((vnode) => vnode.path[0]))).has(group)) {
      const id = `\u0000lane:${group}`;
      vnodes.set(id, { id, real: false, path: [group], oExt: EMPTY_LANE, rExt: 0, rank: 0, pos: 0, u: 0 });
    }
  }
  const vedges: [string, string, number][] = []; // from, to, weight
  const chains = new Map<number, string[]>(); // edge idx -> dummy ids (source->target order of original edge)
  const direct = longEdgesOverBudget(rankEdges, rank);
  if (direct.size) {
    diagram.diagnostics.push({
      line: 0,
      message: `${direct.size} long edges are drawn straight: routing them around nodes would take more than ${MAX_DUMMIES} bends`,
      severity: 'warning',
      code: 'layout',
    });
  }
  // a long edge between two bands runs through its source band for the first half, then its target's
  const via = (common: string[], sourcePath: string[], targetPath: string[], step: number, steps: number) => {
    if (common.length) {
      return common;
    }
    const path = step * 2 <= steps ? sourcePath : targetPath;
    return spans(path[0]) ? [path[0]] : [];
  };
  for (const rankEdge of rankEdges) {
    const [source, target] = rankEdge.reversed ? [rankEdge.to, rankEdge.from] : [rankEdge.from, rankEdge.to];
    const sourceRank = rank.get(source)!;
    const targetRank = rank.get(target)!;
    // a placement edge draws nothing: no dummies, just a pull towards its anchor
    if (rankEdge.hidden) {
      vedges.push([source, target, 2]);
      continue;
    }
    if (targetRank - sourceRank <= 1 || direct.has(rankEdge.idx)) {
      vedges.push([source, target, 1]);
      continue;
    }
    const sourcePath = vnodes.get(source)!.path;
    const targetPath = vnodes.get(target)!.path;
    const common: string[] = [];
    for (let i = 0; i < Math.min(sourcePath.length, targetPath.length) && sourcePath[i] === targetPath[i]; i++) {
      common.push(sourcePath[i]);
    }
    let prev = source;
    const chain: string[] = [];
    for (let r = sourceRank + 1; r < targetRank; r++) {
      const id = `\u0000${rankEdge.idx}:${r}`;
      vnodes.set(id, {
        id,
        real: false,
        path: via(common, sourcePath, targetPath, r - sourceRank, targetRank - sourceRank),
        oExt: 6,
        rExt: 0,
        rank: r,
        pos: 0,
        u: 0,
      });
      vedges.push([prev, id, prev === source ? 1 : 2]);
      chain.push(id);
      prev = id;
    }
    vedges.push([prev, target, 1]);
    chains.set(rankEdge.idx, rankEdge.reversed ? chain.reverse() : chain);
  }

  // a loop, not Math.max(...): a spread of 100k+ nodes overflows the stack
  let maxRank = 0;
  for (const vnode of vnodes.values()) {
    maxRank = Math.max(maxRank, vnode.rank);
  }
  const layers: VNode[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (const vnode of vnodes.values()) {
    layers[vnode.rank].push(vnode);
  }

  const preds = new Map<string, [string, number][]>();
  const succs = new Map<string, [string, number][]>();
  for (const id of vnodes.keys()) {
    preds.set(id, []);
    succs.set(id, []);
  }
  for (const [from, to, weight] of vedges) {
    succs.get(from)!.push([to, weight]);
    preds.get(to)!.push([from, weight]);
  }
  return { vnodes, chains, layers, preds, succs };
}
