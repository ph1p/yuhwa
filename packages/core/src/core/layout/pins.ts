/** Pinned nodes: `layout { a at x y }` overrides and the group layout they keep. */
import type { Align, Box, Diagram, LaidNode } from '../types.ts';
import { groupGap } from '../style.ts';
import { nodesByRank } from '../metrics.ts';
import { alignInRank, overlaps } from '../order.ts';

export function applyOverrides(diagram: Diagram, nodes: Map<string, LaidNode>, horiz: boolean, gap: number): void {
  let dx = 0;
  let dy = 0;
  let count = 0;
  for (const node of nodes.values()) {
    const override = diagram.layout.nodes[node.id];
    if (override?.x === undefined || override.y === undefined) {
      continue;
    }
    dx += override.x - node.x;
    dy += override.y - node.y;
    count++;
    node.x = override.x;
    node.y = override.y;
    node.pinned = true;
  }
  if (!count || count === nodes.size) {
    return;
  }
  // move un-pinned nodes along with the pinned ones, then push them out of the way
  dx = Math.round(dx / count);
  dy = Math.round(dy / count);
  const placed: Box[] = [...nodes.values()].filter((node) => node.pinned);
  for (const node of nodes.values()) {
    if (node.pinned) {
      continue;
    }
    node.x += dx;
    node.y += dy;
    for (let guard = 0; guard < 200; guard++) {
      const hit = placed.find((other) => overlaps(node, other, gap / 2));
      if (!hit) {
        break;
      }
      if (horiz) {
        node.y = hit.y + hit.h + gap;
      } else {
        node.x = hit.x + hit.w + gap;
      }
    }
    placed.push(node);
  }
}

/**
 * Pinned nodes (`layout { a at x y }`, written by editor drags) still follow
 * their group's `gap` and the `align` props: members of a rank restack along
 * the order axis with the group gap, then the align sets snap again. The
 * first member of each rank keeps its pinned place.
 */
export function keepGroupLayout(
  diagram: Diagram,
  nodes: Map<string, LaidNode>,
  rank: Map<string, number>,
  horiz: boolean,
  orderAligns: Align[],
  rankAligns: Align[],
): void {
  const [pos, extent] = horiz ? (['y', 'h'] as const) : (['x', 'w'] as const);
  const byRank = (ids: string[]) =>
    nodesByRank(ids, nodes, rank).map((rankNodes) => rankNodes.sort((a, b) => a[pos] - b[pos]));
  const members = new Map<string, string[]>();
  for (const node of nodes.values()) {
    if (node.decl.group) {
      members.get(node.decl.group)?.push(node.id) ?? members.set(node.decl.group, [node.id]);
    }
  }
  for (const [groupId, ids] of members) {
    if (!ids.some((id) => nodes.get(id)!.pinned)) {
      continue;
    }
    const gap = groupGap(diagram, groupId, NaN);
    if (Number.isNaN(gap)) {
      continue;
    }
    for (const rankNodes of byRank(ids)) {
      rankNodes.forEach((node, i) => i && (node[pos] = rankNodes[i - 1][pos] + rankNodes[i - 1][extent] + gap));
    }
  }
  for (const { side, ids, within } of orderAligns) {
    // a group's members line up each rank's first node; an id set lines up every node
    const sets = within ? byRank(ids) : ids.flatMap((id) => (nodes.has(id) ? [[nodes.get(id)!]] : []));
    const edgeOf = (rankNodes: LaidNode[]) =>
      side === 'center'
        ? rankNodes[0][pos] + rankNodes[0][extent] / 2
        : side === 'top' || side === 'left'
          ? rankNodes[0][pos]
          : rankNodes[0][pos] + rankNodes[0][extent];
    const positions = sets.map(edgeOf);
    const target =
      side === 'center'
        ? positions.reduce((total, position) => total + position, 0) / positions.length
        : side === 'top' || side === 'left'
          ? Math.min(...positions)
          : Math.max(...positions);
    sets.forEach((rankNodes, i) => rankNodes.forEach((node) => (node[pos] += target - positions[i])));
  }
  alignInRank(rankAligns, nodes, rank);
}
