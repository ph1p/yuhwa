/** Rank assignment: rank edges, cycle breaking and longest-path ranks. */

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
