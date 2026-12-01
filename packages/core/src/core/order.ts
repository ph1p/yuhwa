/** Rank assignment and layer ordering: cycles, ranks, crossings and group bands. */
import type { Align, Box, Diagram, Direction, LaidNode } from './types.ts';
import { effectiveProps } from './style.ts';
import { placementOf, propLine } from './lint.ts';
import { nodesByRank, isHorizontal } from './metrics.ts';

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
 * Each group's place among its siblings. Layers where two siblings meet vote
 * on their order; the mean relative position only breaks ties, because a group
 * alone in a short layer would otherwise jump ahead of the groups it follows.
 */
function groupRanks(layers: VNode[][]): Map<string, number> {
  // mean relative position: only the tie-break, since layers differ in size
  const sum = new Map<string, [number, number]>();
  // votes.get(a).get(b): layers where sibling a comes before sibling b
  const votes = new Map<string, Map<string, number>>();
  for (const l of layers) {
    const seen = new Set<string>();
    const siblings = new Map<string, string[]>();
    l.forEach((v, i) => {
      v.path.forEach((g, d) => {
        const s = sum.get(g) ?? [0, 0];
        s[0] += (i + 0.5) / l.length;
        s[1]++;
        sum.set(g, s);
        if (!seen.has(g)) {
          seen.add(g);
          const parent = d ? v.path[d - 1] : '';
          siblings.set(parent, [...(siblings.get(parent) ?? []), g]);
        }
      });
    });
    for (const list of siblings.values()) {
      list.forEach((a, i) => {
        const va = votes.get(a) ?? new Map<string, number>();
        votes.set(a, va);
        for (const b of list.slice(i + 1)) {
          va.set(b, (va.get(b) ?? 0) + 1);
        }
      });
    }
  }
  const mean = new Map([...sum].map(([g, [s, n]]) => [g, s / n]));
  // a before b when more shared layers say so (Kahn's order); the mean breaks ties and cycles
  const after = new Map<string, string[]>();
  const indeg = new Map([...mean.keys()].map((g) => [g, 0]));
  for (const [a, va] of votes) {
    for (const [b, n] of va) {
      if (n > (votes.get(b)?.get(a) ?? 0)) {
        after.set(a, [...(after.get(a) ?? []), b]);
        indeg.set(b, indeg.get(b)! + 1);
      }
    }
  }
  const left = [...mean.keys()].sort((a, b) => mean.get(a)! - mean.get(b)!);
  const rank = new Map<string, number>();
  while (left.length) {
    const i = Math.max(
      0,
      left.findIndex((g) => indeg.get(g) === 0),
    );
    const g = left.splice(i, 1)[0];
    rank.set(g, rank.size);
    for (const b of after.get(g) ?? []) {
      indeg.set(b, indeg.get(b)! - 1);
    }
  }
  return rank;
}

/**
 * A group's box spans every rank between its first and last member, so on the
 * order axis it is a band: non-members in those ranks stay outside it, and
 * sibling groups that share a rank stay apart. Each rule is a constraint
 * `x + w <= y` over node positions and two band edges per group (L, R). One
 * longest-path pass over that graph only moves things forward, so it settles
 * in one go; pushing nodes layer by layer instead can make two bands shove
 * each other apart forever.
 */
export function enforceGroupBands(
  layers: VNode[][],
  inset: { low: (g: string) => number; high: (g: string) => number },
  gap: number,
  sep: (a: VNode, b: VNode) => number,
): void {
  const all = layers.flat();
  // one pass: each group's members, path from the root, rank span and parent
  const info = new Map<string, { members: VNode[]; gPath: string[]; r0: number; r1: number }>();
  for (const v of all) {
    v.path.forEach((g, i) => {
      let x = info.get(g);
      if (!x) {
        info.set(g, (x = { members: [], gPath: v.path.slice(0, i + 1), r0: v.rank, r1: v.rank }));
      }
      x.members.push(v);
      x.r0 = Math.min(x.r0, v.rank);
      x.r1 = Math.max(x.r1, v.rank);
    });
  }
  const groups = [...info.keys()];
  if (!groups.length) {
    return;
  }
  // first and last index of each group in each layer
  const extent = layers.map((l) => {
    const m = new Map<string, [number, number]>();
    l.forEach((v, i) => {
      for (const g of v.path) {
        const e = m.get(g);
        if (e) {
          e[1] = i;
        } else {
          m.set(g, [i, i]);
        }
      }
    });
    return m;
  });
  const margin = gap * 0.5 + 6;
  const rank = groupRanks(layers);
  const L = (g: string) => `\0L${g}`;
  const R = (g: string) => `\0R${g}`;

  const pos = new Map<string, number>(all.map((v) => [v.id, v.pos]));
  for (const g of groups) {
    pos.set(L(g), -Infinity).set(R(g), -Infinity);
  }
  const out = new Map<string, [string, number][]>([...pos.keys()].map((k) => [k, []]));
  const indeg = new Map<string, number>([...pos.keys()].map((k) => [k, 0]));
  const add = (a: string, b: string, w: number) => {
    out.get(a)!.push([b, w]);
    indeg.set(b, indeg.get(b)! + 1);
  };

  for (const l of layers) {
    for (let i = 1; i < l.length; i++) {
      add(l[i - 1].id, l[i].id, sep(l[i - 1], l[i]));
    }
  }

  for (const [g, { members, gPath, r0, r1 }] of info) {
    let lo = Infinity;
    let hi = -Infinity;
    for (const u of members) {
      // g's frame and the frames of the groups between g and u
      const within = u.path.slice(u.path.indexOf(g));
      const left = u.oExt / 2 + within.reduce((t, h) => t + inset.low(h), 0);
      const right = u.oExt / 2 + within.reduce((t, h) => t + inset.high(h), 0);
      add(L(g), u.id, left);
      add(u.id, R(g), right);
      lo = Math.min(lo, u.pos - left);
      hi = Math.max(hi, u.pos + right);
    }
    const mid = (lo + hi) / 2;
    // which side of g a non-member's block belongs on, when the order is fixed
    const fixedSide = (v: VNode): boolean | undefined => {
      const k = gPath.findIndex((p, i) => v.path[i] !== p);
      const other = v.path[k];
      return other === undefined ? undefined : rank.get(other)! < rank.get(gPath[k])!;
    };
    for (let r = r0; r <= r1; r++) {
      const l = layers[r];
      const here = extent[r].get(g);
      let split: [number, number];
      if (here) {
        split = [here[0] - 1, here[1] + 1];
      } else {
        // no member here: split the layer between "before" and "after"
        let lowS = 0;
        let highS = l.length;
        l.forEach((v, i) => {
          const s = fixedSide(v);
          if (s === true) {
            lowS = Math.max(lowS, i + 1);
          }
          if (s === false) {
            highS = Math.min(highS, i);
          }
        });
        let s = lowS;
        while (s < highS && l[s].pos < mid) {
          s++;
        }
        split = [s - 1, s];
      }
      const [b, a] = split;
      if (b >= 0) {
        add(l[b].id, L(g), l[b].oExt / 2 + margin);
      }
      if (a < l.length) {
        add(R(g), l[a].id, l[a].oExt / 2 + margin);
      }
    }
  }

  // sibling groups whose rank spans overlap keep a margin between their boxes
  const siblings = new Map<string, string[]>();
  for (const [g, x] of info) {
    const p = x.gPath.slice(0, -1).join('\0');
    siblings.set(p, [...(siblings.get(p) ?? []), g]);
  }
  for (const sib of siblings.values()) {
    for (const g of sib) {
      for (const h of sib) {
        const [a, b] = [info.get(g)!, info.get(h)!];
        if (rank.get(g)! >= rank.get(h)! || a.r1 < b.r0 || b.r1 < a.r0) {
          continue;
        }
        add(R(g), L(h), margin);
      }
    }
  }

  // longest path in topological order; on a cycle, release the least-blocked node
  const queue = [...indeg].filter(([, d]) => d === 0).map(([k]) => k);
  const done = new Set<string>();
  while (done.size < pos.size) {
    if (!queue.length) {
      let pick = '';
      let best = Infinity;
      for (const [k, d] of indeg) {
        if (!done.has(k) && d < best) {
          [pick, best] = [k, d];
        }
      }
      queue.push(pick);
    }
    const k = queue.pop()!;
    if (done.has(k)) {
      continue;
    }
    done.add(k);
    for (const [to, w] of out.get(k)!) {
      if (done.has(to)) {
        continue;
      }
      pos.set(to, Math.max(pos.get(to)!, pos.get(k)! + w));
      indeg.set(to, indeg.get(to)! - 1);
      if (indeg.get(to) === 0) {
        queue.push(to);
      }
    }
  }
  for (const v of all) {
    v.pos = pos.get(v.id)!;
  }
}
export interface RankEdge {
  from: string;
  to: string;
  idx: number;
  reversed: boolean;
  /** minimum rank distance */
  len?: number;
  /** from a placement prop: ranks the nodes, but is not drawn */
  hidden?: boolean;
  /** the node whose placement prop made this edge */
  byNode?: string;
}

/**
 * A placement that loses to the edges (`a -> b` and `b [left-of: a]` in a
 * left-to-right diagram) gets a warning instead of failing silently.
 */
export function checkPlacements(d: Diagram, placed: ReturnType<typeof placements>, rank: Map<string, number>): void {
  const bad: [string, string][] = [];
  for (const e of placed.edges) {
    if (rank.get(e.to)! <= rank.get(e.from)!) {
      bad.push([e.byNode!, e.from === e.byNode ? e.to : e.from]);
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
    const n = d.nodes.get(id)!;
    const key = placementOf(effectiveProps(d, n))?.[0];
    if (!n.ref || !key) {
      continue;
    }
    const line = propLine(n, key)! + 1;
    const message = `${id} [${key}: ${anchor}] cannot be met: the edges between them run the other way, and the edges win`;
    if (!d.diagnostics.some((x) => x.line === line && x.message === message)) {
      d.diagnostics.push({ line, message, severity: 'warning' });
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
  d: Diagram,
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
  for (const n of nodes.values()) {
    const p = placementOf(effectiveProps(d, n.decl));
    if (!p) {
      continue;
    }
    const [key, anchor] = p;
    if (anchor === n.id || !nodes.has(anchor)) {
      continue;
    }
    const edge = { idx: -1, reversed: false, len: 1, hidden: true, byNode: n.id };
    if (key === forward) {
      edges.push({ from: anchor, to: n.id, ...edge });
    } else if (key === back) {
      edges.push({ from: n.id, to: anchor, ...edge });
    } else if (key === 'rank') {
      same.push([n.id, anchor]);
    }
    // the order axis runs down (left-to-right diagrams) or right (top-to-bottom ones)
    else {
      order.set(n.id, [anchor, key === (horiz ? 'below' : 'right-of') ? 1 : -1]);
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
  sets.forEach((s, i) => s.forEach((id) => setOf.set(id, i)));
  for (let round = 0; round < 50; round++) {
    let changed = false;
    for (const s of sets) {
      const r = Math.max(...s.map((id) => rank.get(id)!));
      for (const id of s) {
        if (rank.get(id) !== r) {
          rank.set(id, r);
          changed = true;
        }
      }
    }
    for (const e of edges) {
      const [u, v] = e.reversed ? [e.to, e.from] : [e.from, e.to];
      if (setOf.has(u) && setOf.get(u) === setOf.get(v)) {
        continue;
      }
      const need = rank.get(u)! + (e.len ?? 1);
      if (rank.get(v)! < need) {
        rank.set(v, need);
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
    for (const v of vnodes.values()) {
      for (const g of v.path) {
        inGroup.get(g)?.push(v) ?? inGroup.set(g, [v]);
      }
    }
  }
  for (const { side, ids, within } of aligns) {
    let units = ids
      .map((id) => (vnodes.has(id) ? [vnodes.get(id)!] : (inGroup.get(id) ?? [])))
      .filter((u) => u.some((v) => v.real));
    if (within) {
      units = rows(units);
    }
    if (units.length < 2) {
      continue;
    }
    const anchor = (u: VNode[]) => {
      const real = u.filter((v) => v.real);
      const lo = Math.min(...real.map((v) => v.pos - v.oExt / 2));
      const hi = Math.max(...real.map((v) => v.pos + v.oExt / 2));
      return side === 'left' || side === 'top' ? lo : side === 'right' || side === 'bottom' ? hi : (lo + hi) / 2;
    };
    const anchors = units.map(anchor);
    const line = anchors.reduce((a, b) => a + b, 0) / anchors.length;
    units.forEach((u, i) => {
      for (const v of u) {
        v.pos += line - anchors[i];
        moved.add(v);
      }
    });
  }
  return moved;
}

/** units that share a rank, joined into one: the rows of a group's members */
function rows(units: VNode[][]): VNode[][] {
  const out: VNode[][] = [];
  for (const u of units) {
    const ranks = new Set(u.filter((v) => v.real).map((v) => v.rank));
    const hit = out.filter((o) => o.some((v) => v.real && ranks.has(v.rank)));
    out.splice(0, out.length, ...out.filter((o) => !hit.includes(o)), [...hit.flat(), ...u]);
  }
  return out;
}

/** `align top a b` in a down diagram: the nodes of one rank share their top edge */
export function alignInRank(aligns: Align[], nodes: Map<string, LaidNode>, rank: Map<string, number>): void {
  for (const { side, ids } of aligns) {
    const [key, len] = side === 'top' || side === 'bottom' ? (['y', 'h'] as const) : (['x', 'w'] as const);
    for (const ns of nodesByRank(ids, nodes, rank)) {
      if (side === 'top' || side === 'left') {
        const lo = Math.min(...ns.map((n) => n[key]));
        ns.forEach((n) => (n[key] = lo));
      } else {
        const hi = Math.max(...ns.map((n) => n[key] + n[len]));
        ns.forEach((n) => (n[key] = hi - n[len]));
      }
    }
  }
}

/** Snap step for editors, in diagram units. The `grid: true` pattern is drawn every 2 steps. */
export const GRID = 12;

export function breakCycles(ids: string[], edges: { from: string; to: string; reversed: boolean }[]): void {
  const out = new Map<string, typeof edges>();
  for (const id of ids) {
    out.set(id, []);
  }
  for (const e of edges) {
    out.get(e.from)!.push(e);
  }
  const state = new Map<string, number>(); // 1 = on stack, 2 = done
  const visit = (start: string) => {
    const stack: [string, number][] = [[start, 0]];
    state.set(start, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const list = out.get(top[0])!;
      if (top[1] >= list.length) {
        state.set(top[0], 2);
        stack.pop();
        continue;
      }
      const e = list[top[1]++];
      const s = state.get(e.to);
      if (s === 1) {
        e.reversed = true;
      } else if (!s) {
        state.set(e.to, 1);
        stack.push([e.to, 0]);
      }
    }
  };
  for (const id of ids) {
    if (!state.get(id)) {
      visit(id);
    }
  }
}

export function assignRanks(ids: string[], edges: RankEdge[]): Map<string, number> {
  const out = new Map<string, [string, number][]>();
  const indeg = new Map<string, number>();
  const inc = new Map<string, string[]>();
  for (const id of ids) {
    out.set(id, []);
    inc.set(id, []);
    indeg.set(id, 0);
  }
  for (const e of edges) {
    const [u, v] = e.reversed ? [e.to, e.from] : [e.from, e.to];
    out.get(u)!.push([v, e.len ?? 1]);
    inc.get(v)!.push(u);
    indeg.set(v, indeg.get(v)! + 1);
  }
  const rank = new Map<string, number>();
  const queue = ids.filter((id) => indeg.get(id) === 0);
  const topo: string[] = [];
  for (const id of queue) {
    rank.set(id, 0);
  }
  while (queue.length) {
    const u = queue.shift()!;
    topo.push(u);
    for (const [v, len] of out.get(u)!) {
      rank.set(v, Math.max(rank.get(v) ?? 0, rank.get(u)! + len));
      indeg.set(v, indeg.get(v)! - 1);
      if (indeg.get(v) === 0) {
        queue.push(v);
      }
    }
  }
  for (const id of ids) {
    if (!rank.has(id)) {
      rank.set(id, 0);
    }
  }
  // pull source nodes towards their successors to avoid long edges
  for (let i = topo.length - 1; i >= 0; i--) {
    const u = topo[i];
    const o = out.get(u)!;
    if (!o.length || inc.get(u)!.length) {
      continue;
    }
    rank.set(u, Math.max(0, Math.min(...o.map(([v, len]) => rank.get(v)! - len))));
  }
  return rank;
}

export function orderLayers(
  layers: VNode[][],
  preds: Map<string, [string, number][]>,
  succs: Map<string, [string, number][]>,
  attach: Map<string, [string, number]> = new Map(),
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
    sortLayer(l, bary);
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
      sortLayer(layer, bary);
      reindex(layer);
    }
    const c = crossings();
    if (c < bestC) {
      bestC = c;
      best = layers.map((l) => [...l]);
    }
  }
  best.forEach((l, i) => (layers[i] = l));
  alignGroupOrder(layers);
}

/**
 * Sibling groups must sit in the same order on every layer: if one layer has
 * A before B and another B before A, the group bands push each other apart
 * forever and the diagram grows thousands of pixels tall. Rank each group by
 * its mean relative position, then reassign group blocks to the slots they
 * already occupy in that order (loose nodes stay put).
 */
function alignGroupOrder(layers: VNode[][]) {
  const ranks = groupRanks(layers);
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

/** Sort a layer by barycentre (indexed by `VNode.u`) while keeping members of each group contiguous. */
function sortLayer(layer: VNode[], bary: Float64Array) {
  // decorate once so the comparator does no map lookups or allocation
  if (layer.every((v) => !v.path.length)) {
    const keyed = layer.map((v, orig) => ({ v, orig, b: bary[v.u] }));
    keyed.sort((ka, kb) => ka.b - kb.b || ka.orig - kb.orig);
    keyed.forEach((k, i) => (layer[i] = k.v));
    return;
  }
  const groupAvg = new Map<string, number>();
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
    groupAvg.set(g, s / c);
  }
  const keyed = layer.map((v, orig) => ({
    v,
    orig,
    ent: [...v.path, v.id],
    val: [...v.path.map((g) => groupAvg.get(g)!), bary[v.u]],
  }));
  keyed.sort((ka, kb) => {
    const n = Math.max(ka.ent.length, kb.ent.length);
    for (let i = 0; i < n; i++) {
      if (ka.ent[i] === kb.ent[i]) {
        continue;
      }
      const va = ka.val[i] ?? 0;
      const vb = kb.val[i] ?? 0;
      if (va !== vb) {
        return va - vb;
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
