import type { Align, Diagram, Direction, LaidNode } from '../types.ts';
import { num } from '../style.ts';
import { alignSets } from '../align.ts';
import { isHorizontal } from '../metrics.ts';
import { type RankEdge, checkPlacements, placements, alignRanks, breakCycles, assignRanks } from '../order.ts';

export interface Ranking {
  rankEdges: RankEdge[];
  rank: Map<string, number>;
  /** `align` lines along the order axis: lined up across ranks */
  orderAligns: Align[];
  /** `align` lines along the rank axis: their nodes share a rank */
  rankAligns: Align[];
  /** nodes ordered next to an anchor: id to [anchor, offset] */
  attach: Map<string, [string, number]>;
}

/** edges to rank edges, cycles broken, ranks assigned and placement props (`rank:`, `below:`, `align`) applied */
export function rankNodes(diagram: Diagram, nodes: Map<string, LaidNode>, dir: Direction): Ranking {
  const horiz = isHorizontal(dir);
  const ids = [...nodes.keys()];
  const rankEdges: RankEdge[] = [];
  diagram.edges.forEach((edge, idx) => {
    if (edge.from === edge.to || !nodes.has(edge.from) || !nodes.has(edge.to)) {
      return;
    }
    if (edge.props.constraint === 'false') {
      return;
    }
    // `length: 3` keeps the ends at least 3 ranks apart
    const len = Math.max(1, Math.min(12, Math.round(num(edge.props.length, 1))));
    rankEdges.push({ from: edge.from, to: edge.to, idx, reversed: false, len });
  });
  // placement props: a hidden rank edge, or a shared rank plus a fixed order
  const placed = placements(diagram, nodes, dir);
  // first in the list, so a cycle with a real edge turns the real edge round
  rankEdges.unshift(...placed.edges);
  breakCycles(ids, rankEdges);
  const rank = assignRanks(ids, rankEdges);
  // `align` lines: one along the order axis lines up across ranks, one along
  // the rank axis (`align top` in a down diagram) needs its nodes in one rank.
  // A group's own members (`within`) keep their ranks and line up in each.
  const orderSides = horiz ? ['center', 'top', 'bottom'] : ['center', 'left', 'right'];
  const orderAligns: Align[] = [];
  const rankAligns: Align[] = [];
  for (const align of alignSets(diagram)) {
    (orderSides.includes(align.side) ? orderAligns : rankAligns).push(align);
  }
  // `rank: a, b, c` in the layout block: those nodes share a rank
  const sameRank = [
    ...(diagram.layout.ranks ?? []),
    ...placed.same,
    ...rankAligns.filter((align) => !align.within).map((align) => align.ids),
  ]
    .map((set) => set.filter((id) => nodes.has(id)))
    .filter((set) => set.length > 1);
  if (sameRank.length) {
    alignRanks(rank, rankEdges, sameRank);
  }
  // a node tied in only by constraint:false edges (a note, a legend) sits in
  // its partner's rank, next to it, instead of drifting to rank 0
  const ranked = new Set(rankEdges.flatMap((edge) => [edge.from, edge.to]));
  const attach = new Map<string, [string, number]>();
  for (const edge of diagram.edges) {
    if (edge.props.constraint !== 'false' || !nodes.has(edge.from) || !nodes.has(edge.to)) {
      continue;
    }
    for (const [loose, anchor] of [
      [edge.from, edge.to],
      [edge.to, edge.from],
    ]) {
      if (!ranked.has(loose) && ranked.has(anchor) && !attach.has(loose)) {
        attach.set(loose, [anchor, 1]);
        rank.set(loose, rank.get(anchor)!);
      }
    }
  }
  // `below: a` in a left-to-right diagram: same rank as a, right after it
  if (placed.order.size) {
    // the `rank` sets again, so pushing these along cannot split them
    alignRanks(rank, rankEdges, [...sameRank, ...[...placed.order].map(([id, [anchor]]) => [id, anchor])]);
    for (const [id, placement] of placed.order) {
      attach.set(id, placement);
    }
  }
  checkPlacements(diagram, placed, rank);
  return { rankEdges, rank, orderAligns, rankAligns, attach };
}
