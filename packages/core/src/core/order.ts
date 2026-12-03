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
  for (const l of layers) {
    for (const v of l) {
      v.u = uid.size;
      uid.set(v.id, v.u);
    }
  }
  const n = uid.size;
  const predU: number[][] = new Array(n);
  const succU: number[][] = new Array(n);
  for (const [id, u] of uid) {
    predU[u] = preds.get(id)!.map(([w]) => uid.get(w)!);
    succU[u] = succs.get(id)!.map(([w]) => uid.get(w)!);
  }
  const index = new Int32Array(n);
  const reindex = (l: VNode[]) => l.forEach((v, i) => (index[v.u] = i));
  const bary = new Float64Array(n);
  // which layer each node sits in, so pin only touches pairs in the current one
  const layerOf = new Int32Array(n);
  layers.forEach((l, r) => l.forEach((v) => (layerOf[v.u] = r)));
  const pins: [number, number, number][] = [];
  for (const [loose, [anchor, side]] of attach) {
    const lu = uid.get(loose);
    const au = uid.get(anchor);
    if (lu !== undefined && au !== undefined) {
      pins.push([lu, au, side]);
    }
  }
  /** attached nodes ride right after (or before) their partner; repeat so chains follow */
  const pin = (r: number) => {
    for (let pass = 0; pass < Math.min(attach.size, 8); pass++) {
      for (const [lu, au, side] of pins) {
        if (layerOf[lu] === r && layerOf[au] === r) {
          bary[lu] = bary[au] + side * 0.001;
        }
      }
    }
  };

  // initial: keep declaration order but cluster groups
  layers.forEach((l, r) => {
    l.forEach((v, i) => (bary[v.u] = i));
    pin(r);
    sortLayer(l, bary, pinned);
    reindex(l);
  });

  // count strictly crossing edge pairs between adjacent layers in O(E log V):
  // walk the edges by source (layer order) then target, and a Fenwick tree
  // over target positions counts earlier edges whose target lies further on
  const crossings = (): number => {
    let c = 0;
    for (let r = 0; r < layers.length - 1; r++) {
      const size = layers[r + 1].length;
      const tree = new Int32Array(size + 1);
      let seen = 0;
      for (const v of layers[r]) {
        const ts = succU[v.u].map((w) => index[w]);
        if (ts.length > 1) {
          ts.sort((a, b) => a - b);
        }
        // edges sharing a source never cross: count them all before adding any
        for (const t of ts) {
          let le = 0;
          for (let i = t + 1; i > 0; i -= i & -i) {
            le += tree[i];
          }
          c += seen - le;
        }
        for (const t of ts) {
          for (let i = t + 1; i <= size; i += i & -i) {
            tree[i]++;
          }
        }
        seen += ts.length;
      }
    }
    return c;
  };
  let best = layers.map((l) => [...l]);
  let bestC = crossings();
  for (let iter = 0; iter < 24 && bestC > 0; iter++) {
    const down = iter % 2 === 0;
    const nbs = down ? predU : succU;
    for (let k = 1; k < layers.length; k++) {
      const r = down ? k : layers.length - 1 - k;
      const layer = layers[r];
      for (const v of layer) {
        const nb = nbs[v.u];
        let s = 0;
        for (const w of nb) {
          s += index[w];
        }
        bary[v.u] = nb.length ? s / nb.length : index[v.u];
      }
      pin(r);
      sortLayer(layer, bary, pinned);
      reindex(layer);
    }
    const c = crossings();
    if (c < bestC) {
      bestC = c;
      best = layers.map((l) => [...l]);
    }
  }
  best.forEach((l, i) => (layers[i] = l));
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
  const rank = (g: string) => ranks.get(g)!;
  const reorder = (seg: VNode[], depth: number): VNode[] => {
    // split into entities: a run of nodes sharing path[depth], or one loose node
    const ents: { g?: string; nodes: VNode[] }[] = [];
    for (const v of seg) {
      const g = v.path[depth];
      const last = ents[ents.length - 1];
      if (g !== undefined && last?.g === g) {
        last.nodes.push(v);
      } else {
        ents.push({ g, nodes: [v] });
      }
    }
    const slots = ents.map((e, i) => (e.g !== undefined ? i : -1)).filter((i) => i >= 0);
    const sorted = slots.map((i) => ents[i]).sort((a, b) => rank(a.g!) - rank(b.g!));
    slots.forEach((slot, k) => (ents[slot] = sorted[k]));
    return ents.flatMap((e) => (e.g !== undefined ? reorder(e.nodes, depth + 1) : e.nodes));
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
  if (layer.every((v) => !v.path.length)) {
    const keyed = layer.map((v, orig) => ({ v, orig, b: bary[v.u] }));
    keyed.sort((ka, kb) => ka.b - kb.b || ka.orig - kb.orig);
    keyed.forEach((k, i) => (layer[i] = k.v));
    return;
  }
  const groupKey = new Map<string, SortKey>();
  const sums = new Map<string, [number, number]>();
  for (const v of layer) {
    for (const g of v.path) {
      const s = sums.get(g) ?? [0, 0];
      s[0] += bary[v.u];
      s[1]++;
      sums.set(g, s);
    }
  }
  for (const [g, [s, c]] of sums) {
    groupKey.set(g, keyOf(g, s / c, pinned));
  }
  const keyed = layer.map((v, orig) => ({
    v,
    orig,
    ent: [...v.path, v.id],
    val: [...v.path.map((g) => groupKey.get(g)!), [1, bary[v.u]] as SortKey],
  }));
  keyed.sort((ka, kb) => {
    const n = Math.max(ka.ent.length, kb.ent.length);
    for (let i = 0; i < n; i++) {
      if (ka.ent[i] === kb.ent[i]) {
        continue;
      }
      const c = byKey(ka.val[i] ?? LOOSE, kb.val[i] ?? LOOSE);
      if (c) {
        return c;
      }
      // tie: keep stable by first appearance of the entity
      return ka.orig - kb.orig;
    }
    return ka.orig - kb.orig;
  });
  keyed.forEach((k, i) => (layer[i] = k.v));
}

/**
 * Weighted least squares placement with minimum separations:
 * minimise Σ w_i (p_i - d_i)^2  subject to  p_{i+1} - p_i >= s_i  (pool adjacent violators).
 */
export function isotonic(d: number[], w: number[], seps: number[]): number[] {
  const n = d.length;
  const S = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    S[i] = S[i - 1] + seps[i - 1];
  }
  const blocks: { sum: number; w: number; start: number; end: number }[] = [];
  for (let i = 0; i < n; i++) {
    blocks.push({ sum: (d[i] - S[i]) * w[i], w: w[i], start: i, end: i });
    while (blocks.length > 1) {
      const b = blocks[blocks.length - 1];
      const a = blocks[blocks.length - 2];
      if (a.sum / a.w <= b.sum / b.w) {
        break;
      }
      blocks.splice(blocks.length - 2, 2, { sum: a.sum + b.sum, w: a.w + b.w, start: a.start, end: b.end });
    }
  }
  const out = new Array(n);
  for (const b of blocks) {
    for (let i = b.start; i <= b.end; i++) {
      out[i] = b.sum / b.w + S[i];
    }
  }
  return out;
}

export function overlaps(a: Box, b: Box, margin: number): boolean {
  return a.x < b.x + b.w + margin && b.x < a.x + a.w + margin && a.y < b.y + b.h + margin && b.y < a.y + a.h + margin;
}
