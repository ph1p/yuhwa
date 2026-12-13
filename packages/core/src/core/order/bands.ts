/** Group bands on the order axis: sibling order and band constraints. */
import type { GroupLayout, VNode } from '../order.ts';

/** a sort key in tiers: groups with a pinned order (tier 0) ahead of the rest (tier 1) */
export type SortKey = readonly [tier: number, value: number];
export const byKey = (a: SortKey, b: SortKey): number => a[0] - b[0] || a[1] - b[1];
/** the pinned key when `group` has a fixed order, else `value` in the second tier */
export const keyOf = (group: string, value: number, pinned?: Map<string, number>): SortKey => {
  const pinnedPlace = pinned?.get(group);
  return pinnedPlace !== undefined ? [0, pinnedPlace] : [1, value];
};

/** the groups with a fixed place among their siblings, and that place */
export function pinnedOrder(own: Map<string, GroupLayout>): Map<string, number> {
  const result = new Map<string, number>();
  for (const [group, layout] of own) {
    if (layout.fixedOrder !== undefined) {
      result.set(group, layout.fixedOrder);
    }
  }
  return result;
}

/**
 * Each group's place among its siblings. Layers where two siblings meet vote
 * on their order; the mean relative position only breaks ties, because a group
 * alone in a short layer would otherwise jump ahead of the groups it follows.
 */
export function groupRanks(layers: VNode[][], pinned?: Map<string, number>): Map<string, number> {
  // mean relative position: only the tie-break, since layers differ in size
  const sum = new Map<string, [number, number]>();
  // votes.get(a).get(b): layers where sibling a comes before sibling b
  const votes = new Map<string, Map<string, number>>();
  for (const layer of layers) {
    const seen = new Set<string>();
    const siblings = new Map<string, string[]>();
    layer.forEach((vnode, i) => {
      vnode.path.forEach((group, depth) => {
        const totals = sum.get(group) ?? [0, 0];
        totals[0] += (i + 0.5) / layer.length;
        totals[1]++;
        sum.set(group, totals);
        if (!seen.has(group)) {
          seen.add(group);
          const parent = depth ? vnode.path[depth - 1] : '';
          siblings.set(parent, [...(siblings.get(parent) ?? []), group]);
        }
      });
    });
    for (const list of siblings.values()) {
      list.forEach((earlier, i) => {
        const earlierVotes = votes.get(earlier) ?? new Map<string, number>();
        votes.set(earlier, earlierVotes);
        for (const later of list.slice(i + 1)) {
          earlierVotes.set(later, (earlierVotes.get(later) ?? 0) + 1);
        }
      });
    }
  }
  const mean = new Map([...sum].map(([group, [total, count]]) => [group, total / count]));
  // a before b when more shared layers say so (Kahn's order); the mean breaks ties and cycles
  const after = new Map<string, string[]>();
  const indeg = new Map([...mean.keys()].map((group) => [group, 0]));
  for (const [earlier, earlierVotes] of votes) {
    for (const [later, count] of earlierVotes) {
      if (count > (votes.get(later)?.get(earlier) ?? 0)) {
        after.set(earlier, [...(after.get(earlier) ?? []), later]);
        indeg.set(later, indeg.get(later)! + 1);
      }
    }
  }
  const left = [...mean.keys()].sort((first, second) => mean.get(first)! - mean.get(second)!);
  const voted: string[] = [];
  while (left.length) {
    const ready = Math.max(
      0,
      left.findIndex((group) => indeg.get(group) === 0),
    );
    const next = left.splice(ready, 1)[0];
    voted.push(next);
    for (const follower of after.get(next) ?? []) {
      indeg.set(follower, indeg.get(follower)! - 1);
    }
  }
  // pinned groups come first, in their pinned order; the rest follow the votes
  const keyed = voted.map((group, index) => ({ group, key: keyOf(group, index, pinned) }));
  keyed.sort((first, second) => byKey(first.key, second.key));
  return new Map(keyed.map(({ group }, index) => [group, index]));
}

/**
 * A group's box spans every rank between its first and last member, so on the
 * order axis it is a band: non-members in those ranks stay outside it, and
 * sibling groups that share a rank stay apart. Each rule is a constraint
 * `x + w <= y` over node positions and two band edges per group (`bandLow`, `bandHigh`). One
 * longest-path pass over that graph only moves things forward, so it settles
 * in one go; pushing nodes layer by layer instead can make two bands shove
 * each other apart forever.
 */
export function enforceGroupBands(
  layers: VNode[][],
  inset: { low: (group: string) => number; high: (group: string) => number },
  gap: number,
  sep: (before: VNode, after: VNode) => number,
  own: Map<string, GroupLayout> = new Map(),
): Map<string, [number, number]> {
  const spans = (group: string) => own.get(group)?.spansAllRanks === true;
  const all = layers.flat();
  // one pass: each group's members, path from the root, rank span and parent
  const info = new Map<string, { members: VNode[]; gPath: string[]; r0: number; r1: number }>();
  for (const vnode of all) {
    vnode.path.forEach((group, i) => {
      let entry = info.get(group);
      if (!entry) {
        info.set(group, (entry = { members: [], gPath: vnode.path.slice(0, i + 1), r0: vnode.rank, r1: vnode.rank }));
      }
      entry.members.push(vnode);
      entry.r0 = Math.min(entry.r0, vnode.rank);
      entry.r1 = Math.max(entry.r1, vnode.rank);
    });
  }
  const groups = [...info.keys()];
  if (!groups.length) {
    return new Map();
  }
  // a band across the whole diagram: every rank, members or not
  for (const [group, entry] of info) {
    if (spans(group)) {
      entry.r0 = 0;
      entry.r1 = layers.length - 1;
    }
  }
  // first and last index of each group in each layer
  const extent = layers.map((layer) => {
    const firstLast = new Map<string, [number, number]>();
    layer.forEach((vnode, i) => {
      for (const group of vnode.path) {
        const range = firstLast.get(group);
        if (range) {
          range[1] = i;
        } else {
          firstLast.set(group, [i, i]);
        }
      }
    });
    return firstLast;
  });
  const margin = gap * 0.5 + 6;
  const fixed = pinnedOrder(own);
  const rank = groupRanks(layers, fixed);
  const bandLow = (group: string) => `\0L${group}`;
  const bandHigh = (group: string) => `\0R${group}`;

  const pos = new Map<string, number>(all.map((vnode) => [vnode.id, vnode.pos]));
  for (const group of groups) {
    pos.set(bandLow(group), -Infinity).set(bandHigh(group), -Infinity);
  }
  const successors = new Map<string, [string, number][]>([...pos.keys()].map((id) => [id, []]));
  const indeg = new Map<string, number>([...pos.keys()].map((id) => [id, 0]));
  const add = (from: string, to: string, weight: number) => {
    successors.get(from)!.push([to, weight]);
    indeg.set(to, indeg.get(to)! + 1);
  };

  for (const layer of layers) {
    for (let i = 1; i < layer.length; i++) {
      add(layer[i - 1].id, layer[i].id, sep(layer[i - 1], layer[i]));
    }
  }

  for (const [group, { members, gPath, r0, r1 }] of info) {
    let lo = Infinity;
    let hi = -Infinity;
    for (const member of members) {
      // the group's frame and the frames of the groups between it and the member
      const within = member.path.slice(member.path.indexOf(group));
      const left = member.oExt / 2 + within.reduce((total, inner) => total + inset.low(inner), 0);
      const right = member.oExt / 2 + within.reduce((total, inner) => total + inset.high(inner), 0);
      add(bandLow(group), member.id, left);
      add(member.id, bandHigh(group), right);
      lo = Math.min(lo, member.pos - left);
      hi = Math.max(hi, member.pos + right);
    }
    if (spans(group) && Number.isFinite(lo)) {
      // a spanning band starts at its members, so its minimum thickness has a base to grow from
      pos.set(bandLow(group), lo);
    }
    const mid = (lo + hi) / 2;
    // which side of the group a non-member's block belongs on, when the order is fixed
    const fixedSide = (vnode: VNode): boolean | undefined => {
      const depth = gPath.findIndex((ancestor, i) => vnode.path[i] !== ancestor);
      const other = vnode.path[depth];
      if (other === undefined) {
        // a node outside every group sits after the groups with a fixed place
        return depth === 0 && fixed.has(gPath[0]) ? false : undefined;
      }
      return rank.get(other)! < rank.get(gPath[depth])!;
    };
    for (let r = r0; r <= r1; r++) {
      const layer = layers[r];
      const here = extent[r].get(group);
      let split: [number, number];
      if (here) {
        split = [here[0] - 1, here[1] + 1];
      } else {
        // no member here: split the layer between "before" and "after"
        let lowS = 0;
        let highS = layer.length;
        layer.forEach((vnode, i) => {
          const side = fixedSide(vnode);
          if (side === true) {
            lowS = Math.max(lowS, i + 1);
          }
          if (side === false) {
            highS = Math.min(highS, i);
          }
        });
        let slot = lowS;
        while (slot < highS && layer[slot].pos < mid) {
          slot++;
        }
        split = [slot - 1, slot];
      }
      const [before, after] = split;
      if (before >= 0) {
        add(layer[before].id, bandLow(group), layer[before].oExt / 2 + margin);
      }
      if (after < layer.length) {
        add(bandHigh(group), layer[after].id, layer[after].oExt / 2 + margin);
      }
    }
  }

  // a least thickness, such as a lane's header label needs
  for (const [group, layout] of own) {
    if (layout.minThickness !== undefined && info.has(group)) {
      add(bandLow(group), bandHigh(group), layout.minThickness);
    }
  }

  // sibling groups whose rank spans overlap keep a margin between their boxes
  const siblings = new Map<string, string[]>();
  for (const [group, entry] of info) {
    const parentKey = entry.gPath.slice(0, -1).join('\0');
    siblings.set(parentKey, [...(siblings.get(parentKey) ?? []), group]);
  }
  for (const siblingGroups of siblings.values()) {
    for (const group of siblingGroups) {
      for (const other of siblingGroups) {
        const [groupInfo, otherInfo] = [info.get(group)!, info.get(other)!];
        if (rank.get(group)! >= rank.get(other)! || groupInfo.r1 < otherInfo.r0 || otherInfo.r1 < groupInfo.r0) {
          continue;
        }
        add(bandHigh(group), bandLow(other), margin);
      }
    }
  }

  // longest path in topological order; on a cycle, release the least-blocked node
  const queue = [...indeg].filter(([, count]) => count === 0).map(([id]) => id);
  const done = new Set<string>();
  while (done.size < pos.size) {
    if (!queue.length) {
      let pick = '';
      let best = Infinity;
      for (const [id, count] of indeg) {
        if (!done.has(id) && count < best) {
          [pick, best] = [id, count];
        }
      }
      queue.push(pick);
    }
    const id = queue.pop()!;
    if (done.has(id)) {
      continue;
    }
    done.add(id);
    for (const [to, weight] of successors.get(id)!) {
      if (done.has(to)) {
        continue;
      }
      pos.set(to, Math.max(pos.get(to)!, pos.get(id)! + weight));
      indeg.set(to, indeg.get(to)! - 1);
      if (indeg.get(to) === 0) {
        queue.push(to);
      }
    }
  }
  for (const vnode of all) {
    vnode.pos = pos.get(vnode.id)!;
  }
  // each spanning band's edges; a band nothing pushes from below has none there
  const bands = new Map<string, [number, number]>();
  for (const group of own.keys()) {
    if (spans(group) && info.has(group)) {
      bands.set(group, [pos.get(bandLow(group))!, pos.get(bandHigh(group))!]);
    }
  }
  return bands;
}
