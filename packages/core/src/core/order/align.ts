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
      d.diagnostics.push({ line, message, severity: 'warning', code: 'layout' });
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
