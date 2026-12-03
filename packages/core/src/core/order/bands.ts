/** Group bands on the order axis: sibling order and band constraints. */
import type { GroupLayout, VNode } from '../order.ts';

/** a sort key in tiers: groups with a pinned order (tier 0) ahead of the rest (tier 1) */
export type SortKey = readonly [tier: number, value: number];
export const byKey = (a: SortKey, b: SortKey): number => a[0] - b[0] || a[1] - b[1];
/** the pinned key when `g` has a fixed order, else `value` in the second tier */
export const keyOf = (g: string, value: number, pinned?: Map<string, number>): SortKey => {
  const p = pinned?.get(g);
  return p !== undefined ? [0, p] : [1, value];
};

/** the groups with a fixed place among their siblings, and that place */
export function pinnedOrder(own: Map<string, GroupLayout>): Map<string, number> {
  const out = new Map<string, number>();
  for (const [g, o] of own) {
    if (o.fixedOrder !== undefined) {
      out.set(g, o.fixedOrder);
    }
  }
  return out;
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
  const voted: string[] = [];
  while (left.length) {
    const i = Math.max(
      0,
      left.findIndex((g) => indeg.get(g) === 0),
    );
    const g = left.splice(i, 1)[0];
    voted.push(g);
    for (const b of after.get(g) ?? []) {
      indeg.set(b, indeg.get(b)! - 1);
    }
  }
  // pinned groups come first, in their pinned order; the rest follow the votes
  const keyed = voted.map((g, i) => ({ g, key: keyOf(g, i, pinned) }));
  keyed.sort((a, b) => byKey(a.key, b.key));
  return new Map(keyed.map(({ g }, i) => [g, i]));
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
  own: Map<string, GroupLayout> = new Map(),
): Map<string, [number, number]> {
  const spans = (g: string) => own.get(g)?.spansAllRanks === true;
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
    return new Map();
  }
  // a band across the whole diagram: every rank, members or not
  for (const [g, x] of info) {
    if (spans(g)) {
      x.r0 = 0;
      x.r1 = layers.length - 1;
    }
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
  const fixed = pinnedOrder(own);
  const rank = groupRanks(layers, fixed);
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
    if (spans(g) && Number.isFinite(lo)) {
      // a spanning band starts at its members, so its minimum thickness has a base to grow from
      pos.set(L(g), lo);
    }
    const mid = (lo + hi) / 2;
    // which side of g a non-member's block belongs on, when the order is fixed
    const fixedSide = (v: VNode): boolean | undefined => {
      const k = gPath.findIndex((p, i) => v.path[i] !== p);
      const other = v.path[k];
      if (other === undefined) {
        // a node outside every group sits after the groups with a fixed place
        return k === 0 && fixed.has(gPath[0]) ? false : undefined;
      }
      return rank.get(other)! < rank.get(gPath[k])!;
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

  // a least thickness, such as a lane's header label needs
  for (const [g, o] of own) {
    if (o.minThickness !== undefined && info.has(g)) {
      add(L(g), R(g), o.minThickness);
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
  // each spanning band's edges; a band nothing pushes from below has none there
  const bands = new Map<string, [number, number]>();
  for (const g of own.keys()) {
    if (spans(g) && info.has(g)) {
      bands.set(g, [pos.get(L(g))!, pos.get(R(g))!]);
    }
  }
  return bands;
}
