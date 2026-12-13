/** Rank assignment and layer ordering: cycles, ranks, crossings and group bands. */
import type { Box, Side } from './types.ts';
import { byKey, groupRanks, keyOf, type SortKey } from './order/bands.ts';
export { enforceGroupBands, pinnedOrder } from './order/bands.ts';
export { assignRanks, breakCycles, type RankEdge } from './order/ranks.ts';
export { alignInRank, alignOrder, alignRanks, checkPlacements, placements } from './order/align.ts';

export interface VNode {
  id: string;
  real: boolean;
  path: string[];
  /** extent along the order axis / rank axis */
  oExt: number;
  rExt: number;
  rank: number;
  pos: number; // order-axis centre
  /** dense index into orderLayers' typed arrays */
  u: number;
}

/**
 * How a group lays out when it is more than a frame around its members,
 * worked out once per diagram. Swimlanes are the case that sets these.
 */
export interface GroupLayout {
  /** sorts ahead of its siblings, by this number */
  fixedOrder?: number;
  /** a band over every rank, members or not: it never opens or closes between two */
  spansAllRanks?: boolean;
  /** where the header sits and its thickness there (default top, GROUP_HEADER) */
  header?: GroupHeader;
  /** the least thickness on the order axis */
  minThickness?: number;
}

/** a group's header strip: the side it sits on and its thickness there */
export interface GroupHeader {
  side: Side;
  size: number;
}

/** Snap step for editors, in diagram units. The `grid: true` pattern is drawn every 2 steps. */
export const GRID = 12;

export function orderLayers(
  layers: VNode[][],
  preds: Map<string, [string, number][]>,
  succs: Map<string, [string, number][]>,
  attach: Map<string, [string, number]> = new Map(),
  pinned?: Map<string, number>,
): void {
  // this loop runs 24 sweeps over every layer: work on dense indices and
  // typed arrays rather than string-keyed maps
  const uid = new Map<string, number>();
  for (const layer of layers) {
    for (const vnode of layer) {
      vnode.u = uid.size;
      uid.set(vnode.id, vnode.u);
    }
  }
  const count = uid.size;
  const predU: number[][] = new Array(count);
  const succU: number[][] = new Array(count);
  for (const [id, slot] of uid) {
    predU[slot] = preds.get(id)!.map(([neighbourId]) => uid.get(neighbourId)!);
    succU[slot] = succs.get(id)!.map(([neighbourId]) => uid.get(neighbourId)!);
  }
  const index = new Int32Array(count);
  const reindex = (layer: VNode[]) => layer.forEach((vnode, i) => (index[vnode.u] = i));
  const bary = new Float64Array(count);
  // which layer each node sits in, so pin only touches pairs in the current one
  const layerOf = new Int32Array(count);
  layers.forEach((layer, rankIndex) => layer.forEach((vnode) => (layerOf[vnode.u] = rankIndex)));
  const pins: [number, number, number][] = [];
  for (const [loose, [anchor, side]] of attach) {
    const looseIndex = uid.get(loose);
    const anchorIndex = uid.get(anchor);
    if (looseIndex !== undefined && anchorIndex !== undefined) {
      pins.push([looseIndex, anchorIndex, side]);
    }
  }
  /** attached nodes ride right after (or before) their partner; repeat so chains follow */
  const pin = (rankIndex: number) => {
    for (let pass = 0; pass < Math.min(attach.size, 8); pass++) {
      for (const [looseIndex, anchorIndex, side] of pins) {
        if (layerOf[looseIndex] === rankIndex && layerOf[anchorIndex] === rankIndex) {
          bary[looseIndex] = bary[anchorIndex] + side * 0.001;
        }
      }
    }
  };

  // initial: keep declaration order but cluster groups
  layers.forEach((layer, rankIndex) => {
    layer.forEach((vnode, i) => (bary[vnode.u] = i));
    pin(rankIndex);
    sortLayer(layer, bary, pinned);
    reindex(layer);
  });

  // count strictly crossing edge pairs between adjacent layers in O(E log V):
  // walk the edges by source (layer order) then target, and a Fenwick tree
  // over target positions counts earlier edges whose target lies further on
  const crossings = () => {
    let crossingCount = 0;
    for (let r = 0; r < layers.length - 1; r++) {
      const size = layers[r + 1].length;
      const tree = new Int32Array(size + 1);
      let seen = 0;
      for (const vnode of layers[r]) {
        const targets = succU[vnode.u].map((neighbour) => index[neighbour]);
        if (targets.length > 1) {
          targets.sort((a, b) => a - b);
        }
        // edges sharing a source never cross: count them all before adding any
        for (const target of targets) {
          let before = 0;
          for (let i = target + 1; i > 0; i -= i & -i) {
            before += tree[i];
          }
          crossingCount += seen - before;
        }
        for (const target of targets) {
          for (let i = target + 1; i <= size; i += i & -i) {
            tree[i]++;
          }
        }
        seen += targets.length;
      }
    }
    return crossingCount;
  };
  let best = layers.map((layer) => [...layer]);
  let bestCrossings = crossings();
  for (let iter = 0; iter < 24 && bestCrossings > 0; iter++) {
    const down = iter % 2 === 0;
    const neighbourLists = down ? predU : succU;
    for (let k = 1; k < layers.length; k++) {
      const r = down ? k : layers.length - 1 - k;
      const layer = layers[r];
      for (const vnode of layer) {
        const neighbours = neighbourLists[vnode.u];
        let sum = 0;
        for (const neighbour of neighbours) {
          sum += index[neighbour];
        }
        bary[vnode.u] = neighbours.length ? sum / neighbours.length : index[vnode.u];
      }
      pin(r);
      sortLayer(layer, bary, pinned);
      reindex(layer);
    }
    const current = crossings();
    if (current < bestCrossings) {
      bestCrossings = current;
      best = layers.map((layer) => [...layer]);
    }
  }
  best.forEach((layer, i) => (layers[i] = layer));
  alignGroupOrder(layers, pinned);
}

/**
 * Sibling groups must sit in the same order on every layer: if one layer has
 * A before B and another B before A, the group bands push each other apart
 * forever and the diagram grows thousands of pixels tall. Rank each group by
 * its mean relative position, then reassign group blocks to the slots they
 * already occupy in that order (loose nodes stay put).
 */
function alignGroupOrder(layers: VNode[][], pinned?: Map<string, number>) {
  const ranks = groupRanks(layers, pinned);
  if (!ranks.size) {
    return;
  }
  const rank = (group: string) => ranks.get(group)!;
  const reorder = (segment: VNode[], depth: number): VNode[] => {
    // split into entities: a run of nodes sharing path[depth], or one loose node
    const entities: { group?: string; nodes: VNode[] }[] = [];
    for (const vnode of segment) {
      const group = vnode.path[depth];
      const last = entities[entities.length - 1];
      if (group !== undefined && last?.group === group) {
        last.nodes.push(vnode);
      } else {
        entities.push({ group, nodes: [vnode] });
      }
    }
    const slots = entities
      .map((entity, index) => (entity.group !== undefined ? index : -1))
      .filter((index) => index >= 0);
    const sorted = slots.map((slot) => entities[slot]).sort((left, right) => rank(left.group!) - rank(right.group!));
    slots.forEach((slot, index) => (entities[slot] = sorted[index]));
    return entities.flatMap((entity) => (entity.group !== undefined ? reorder(entity.nodes, depth + 1) : entity.nodes));
  };
  for (let r = 0; r < layers.length; r++) {
    layers[r] = reorder(layers[r], 0);
  }
}

const LOOSE: SortKey = [1, 0];

/**
 * Sort a layer by barycentre (indexed by `VNode.u`) while keeping members of
 * each group contiguous. Pinned groups keep their pinned order, ahead of
 * anything outside them.
 */
function sortLayer(layer: VNode[], bary: Float64Array, pinned?: Map<string, number>) {
  // decorate once so the comparator does no map lookups or allocation
  if (layer.every((vnode) => !vnode.path.length)) {
    const keyed = layer.map((vnode, orig) => ({ vnode, orig, bary: bary[vnode.u] }));
    keyed.sort((left, right) => left.bary - right.bary || left.orig - right.orig);
    keyed.forEach((entry, index) => (layer[index] = entry.vnode));
    return;
  }
  const groupKey = new Map<string, SortKey>();
  const sums = new Map<string, [number, number]>();
  for (const vnode of layer) {
    for (const group of vnode.path) {
      const sum = sums.get(group) ?? [0, 0];
      sum[0] += bary[vnode.u];
      sum[1]++;
      sums.set(group, sum);
    }
  }
  for (const [group, [sum, count]] of sums) {
    groupKey.set(group, keyOf(group, sum / count, pinned));
  }
  const keyed = layer.map((vnode, orig) => ({
    v: vnode,
    orig,
    ent: [...vnode.path, vnode.id],
    val: [...vnode.path.map((group) => groupKey.get(group)!), [1, bary[vnode.u]] as SortKey],
  }));
  keyed.sort((ka, kb) => {
    const depth = Math.max(ka.ent.length, kb.ent.length);
    for (let i = 0; i < depth; i++) {
      if (ka.ent[i] === kb.ent[i]) {
        continue;
      }
      const order = byKey(ka.val[i] ?? LOOSE, kb.val[i] ?? LOOSE);
      if (order) {
        return order;
      }
      // tie: keep stable by first appearance of the entity
      return ka.orig - kb.orig;
    }
    return ka.orig - kb.orig;
  });
  keyed.forEach((entry, i) => (layer[i] = entry.v));
}

/**
 * Weighted least squares placement with minimum separations:
 * minimise Σ weights_i (p_i - desired_i)^2  subject to  p_{i+1} - p_i >= seps_i  (pool adjacent violators).
 */
export function isotonic(desired: number[], weights: number[], seps: number[]): number[] {
  const count = desired.length;
  const offsets = new Array(count).fill(0);
  for (let i = 1; i < count; i++) {
    offsets[i] = offsets[i - 1] + seps[i - 1];
  }
  const blocks: { sum: number; w: number; start: number; end: number }[] = [];
  for (let i = 0; i < count; i++) {
    blocks.push({ sum: (desired[i] - offsets[i]) * weights[i], w: weights[i], start: i, end: i });
    while (blocks.length > 1) {
      const last = blocks[blocks.length - 1];
      const previous = blocks[blocks.length - 2];
      if (previous.sum / previous.w <= last.sum / last.w) {
        break;
      }
      blocks.splice(blocks.length - 2, 2, {
        sum: previous.sum + last.sum,
        w: previous.w + last.w,
        start: previous.start,
        end: last.end,
      });
    }
  }
  const result = new Array(count);
  for (const block of blocks) {
    for (let i = block.start; i <= block.end; i++) {
      result[i] = block.sum / block.w + offsets[i];
    }
  }
  return result;
}

export function overlaps(a: Box, b: Box, margin: number): boolean {
  return a.x < b.x + b.w + margin && b.x < a.x + a.w + margin && a.y < b.y + b.h + margin && b.y < a.y + a.h + margin;
}
