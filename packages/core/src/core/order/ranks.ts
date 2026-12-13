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
  const outgoing = new Map<string, typeof edges>();
  for (const id of ids) {
    outgoing.set(id, []);
  }
  for (const edge of edges) {
    outgoing.get(edge.from)!.push(edge);
  }
  const state = new Map<string, number>(); // 1 = on stack, 2 = done
  const visit = (start: string) => {
    const stack: [string, number][] = [[start, 0]];
    state.set(start, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const list = outgoing.get(top[0])!;
      if (top[1] >= list.length) {
        state.set(top[0], 2);
        stack.pop();
        continue;
      }
      const edge = list[top[1]++];
      const status = state.get(edge.to);
      if (status === 1) {
        edge.reversed = true;
      } else if (!status) {
        state.set(edge.to, 1);
        stack.push([edge.to, 0]);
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
  const outgoing = new Map<string, [string, number][]>();
  const indeg = new Map<string, number>();
  const incoming = new Map<string, string[]>();
  for (const id of ids) {
    outgoing.set(id, []);
    incoming.set(id, []);
    indeg.set(id, 0);
  }
  for (const edge of edges) {
    const [source, target] = edge.reversed ? [edge.to, edge.from] : [edge.from, edge.to];
    outgoing.get(source)!.push([target, edge.len ?? 1]);
    incoming.get(target)!.push(source);
    indeg.set(target, indeg.get(target)! + 1);
  }
  const rank = new Map<string, number>();
  // Kahn's order: `topo` doubles as the queue, read from `head`
  const topo = ids.filter((id) => indeg.get(id) === 0);
  for (const id of topo) {
    rank.set(id, 0);
  }
  for (let head = 0; head < topo.length; head++) {
    const node = topo[head];
    for (const [successor, len] of outgoing.get(node)!) {
      rank.set(successor, Math.max(rank.get(successor) ?? 0, rank.get(node)! + len));
      indeg.set(successor, indeg.get(successor)! - 1);
      if (indeg.get(successor) === 0) {
        topo.push(successor);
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
    const node = topo[i];
    const successors = outgoing.get(node)!;
    if (!successors.length || incoming.get(node)!.length) {
      continue;
    }
    rank.set(node, Math.max(0, Math.min(...successors.map(([successor, len]) => rank.get(successor)! - len))));
  }
  return rank;
}
