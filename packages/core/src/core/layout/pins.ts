/** Pinned nodes: `layout { a at x y }` overrides and the group layout they keep. */
import type { Align, Box, Diagram, LaidNode } from '../types.ts';
import { groupGap } from '../style.ts';
import { nodesByRank } from '../metrics.ts';
import { alignInRank, overlaps } from '../order.ts';

export function applyOverrides(d: Diagram, nodes: Map<string, LaidNode>, horiz: boolean, gap: number): void {
  let dx = 0;
  let dy = 0;
  let count = 0;
  for (const n of nodes.values()) {
    const o = d.layout.nodes[n.id];
    if (o?.x === undefined || o.y === undefined) {
      continue;
    }
    dx += o.x - n.x;
    dy += o.y - n.y;
    count++;
    n.x = o.x;
    n.y = o.y;
    n.pinned = true;
  }
  if (!count || count === nodes.size) {
    return;
  }
  // move un-pinned nodes along with the pinned ones, then push them out of the way
  dx = Math.round(dx / count);
  dy = Math.round(dy / count);
  const placed: Box[] = [...nodes.values()].filter((n) => n.pinned);
  for (const n of nodes.values()) {
    if (n.pinned) {
      continue;
    }
    n.x += dx;
    n.y += dy;
    for (let guard = 0; guard < 200; guard++) {
      const hit = placed.find((p) => overlaps(n, p, gap / 2));
      if (!hit) {
        break;
      }
      if (horiz) {
        n.y = hit.y + hit.h + gap;
      } else {
        n.x = hit.x + hit.w + gap;
      }
    }
    placed.push(n);
  }
}

/**
 * Pinned nodes (`layout { a at x y }`, written by editor drags) still follow
 * their group's `gap` and the `align` props: members of a rank restack along
 * the order axis with the group gap, then the align sets snap again. The
 * first member of each rank keeps its pinned place.
 */
export function keepGroupLayout(
  d: Diagram,
  nodes: Map<string, LaidNode>,
  rank: Map<string, number>,
  horiz: boolean,
  orderAligns: Align[],
  rankAligns: Align[],
): void {
  const [pos, len] = horiz ? (['y', 'h'] as const) : (['x', 'w'] as const);
  const byRank = (ids: string[]) => nodesByRank(ids, nodes, rank).map((ns) => ns.sort((a, b) => a[pos] - b[pos]));
  const members = new Map<string, string[]>();
  for (const n of nodes.values()) {
    if (n.decl.group) {
      members.get(n.decl.group)?.push(n.id) ?? members.set(n.decl.group, [n.id]);
    }
  }
  for (const [gid, ids] of members) {
    if (!ids.some((id) => nodes.get(id)!.pinned)) {
      continue;
    }
    const gap = groupGap(d, gid, NaN);
    if (Number.isNaN(gap)) {
      continue;
    }
    for (const ns of byRank(ids)) {
      ns.forEach((n, i) => i && (n[pos] = ns[i - 1][pos] + ns[i - 1][len] + gap));
    }
  }
  for (const { side, ids, within } of orderAligns) {
    // a group's members line up each rank's first node; an id set lines up every node
    const sets = within ? byRank(ids) : ids.flatMap((id) => (nodes.has(id) ? [[nodes.get(id)!]] : []));
    const at = (ns: LaidNode[]) =>
      side === 'center'
        ? ns[0][pos] + ns[0][len] / 2
        : side === 'top' || side === 'left'
          ? ns[0][pos]
          : ns[0][pos] + ns[0][len];
    const ats = sets.map(at);
    const target =
      side === 'center'
        ? ats.reduce((a, b) => a + b, 0) / ats.length
        : side === 'top' || side === 'left'
          ? Math.min(...ats)
          : Math.max(...ats);
    sets.forEach((ns, i) => ns.forEach((n) => (n[pos] += target - ats[i])));
  }
  alignInRank(rankAligns, nodes, rank);
}
