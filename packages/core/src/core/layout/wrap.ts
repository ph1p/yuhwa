/** `max-width` wrapping: cut a left-to-right graph into stacked rows of ranks. */
import type { Box, Diagram, Direction, LaidNode, Point } from '../types.ts';
import { size, type Pad, groupPath } from '../style.ts';

/**
 * `max-width` for left-to-right and right-to-left diagrams: when the graph is
 * wider than that, cut it into rows of whole ranks and stack the rows top to
 * bottom. A cut never falls inside a group, so a group wider than the limit
 * stays one row. An edge between rows leaves its node in the flow direction,
 * runs through the gap above the target's row and enters the target from
 * the other side.
 */
export function wrapRows(
  d: Diagram,
  nodes: Map<string, LaidNode>,
  rank: Map<string, number>,
  dummyPts: Map<number, Point[]>,
  dummyRank: Map<number, number[]>,
  channels: Set<string>,
  o: { maxW: number; dir: Direction; rankGap: number; frames: Map<string, Pad> },
): void {
  const pad = size(d.settings.padding, 24);
  const maxRank = Math.max(...[...nodes.keys()].map((id) => rank.get(id)!));
  // each node's box with the frames of the groups around it
  const outer = new Map<string, Box>();
  for (const n of nodes.values()) {
    const fr = o.frames.get(n.id)!;
    outer.set(n.id, {
      x: n.x - fr.left,
      y: n.y - fr.top,
      w: n.w + fr.left + fr.right,
      h: n.h + fr.top + fr.bottom,
    });
  }
  // no cut between r and r+1 when a group has members on both sides
  const joined = new Array(maxRank + 1).fill(false);
  const span = new Map<string, [number, number]>();
  for (const n of nodes.values()) {
    for (const g of groupPath(d, n.decl.group)) {
      const r = rank.get(n.id)!;
      const sp = span.get(g) ?? [r, r];
      span.set(g, [Math.min(sp[0], r), Math.max(sp[1], r)]);
    }
  }
  for (const [r0, r1] of span.values()) {
    for (let r = r0; r < r1; r++) {
      joined[r] = true;
    }
  }
  const byRank: Box[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (const n of nodes.values()) {
    byRank[rank.get(n.id)!].push(outer.get(n.id)!);
  }
  const ext = (bs: Box[]) => ({
    x0: Math.min(...bs.map((b) => b.x)),
    x1: Math.max(...bs.map((b) => b.x + b.w)),
    y0: Math.min(...bs.map((b) => b.y)),
    y1: Math.max(...bs.map((b) => b.y + b.h)),
  });
  const all = ext([...outer.values()]);
  if (all.x1 - all.x0 + 2 * pad <= o.maxW) {
    return;
  }
  // room for the channels at both ends of a row, where edges to other rows turn
  const room = Math.min(o.rankGap / 2, 36);
  // blocks of ranks that must stay together, packed greedily into rows
  const rowOf = new Array(maxRank + 1).fill(0);
  let row = 0;
  let rowBoxes: Box[] = [];
  let r = 0;
  while (r <= maxRank) {
    let end = r;
    while (end < maxRank && joined[end]) {
      end++;
    }
    const block = byRank.slice(r, end + 1).flat();
    const next = [...rowBoxes, ...block];
    if (rowBoxes.length && block.length) {
      const e = ext(next);
      if (e.x1 - e.x0 + 2 * pad + 2 * room > o.maxW) {
        row++;
        rowBoxes = [];
      }
    }
    rowBoxes.push(...block);
    for (let k = r; k <= end; k++) {
      rowOf[k] = row;
    }
    r = end + 1;
  }
  if (row === 0) {
    return;
  }
  // shift each row to the start of the flow and below the previous one
  const rows = Array.from({ length: row + 1 }, (_, k) => ext(byRank.filter((_, rr) => rowOf[rr] === k).flat()));
  const shift: Point[] = [];
  const top: number[] = [];
  let y = all.y0;
  for (const e of rows) {
    if (!Number.isFinite(e.x0)) {
      shift.push({ x: 0, y: 0 });
      top.push(y);
      continue;
    }
    shift.push({ x: o.dir === 'left' ? all.x1 - e.x1 : all.x0 - e.x0, y: y - e.y0 });
    top.push(y);
    y += e.y1 - e.y0 + o.rankGap;
  }
  const rowOfNode = (id: string) => rowOf[rank.get(id)!];
  for (const n of nodes.values()) {
    const s = shift[rowOfNode(n.id)];
    n.x += s.x;
    n.y += s.y;
  }
  // the room between ranks, after the shift: where edges between rows turn
  const rankBox = byRank.map((_, rr) => {
    const ns = [...nodes.values()].filter((n) => rank.get(n.id) === rr);
    return ns.length ? ext(ns) : undefined;
  });
  const fwd = o.dir === 'left' ? -1 : 1;
  /** the x of the channel after (side 1) or before (side -1) rank rr, in flow order */
  const channel = (rr: number, side: number): number => {
    const b = rankBox[rr]!;
    const edge = fwd * side > 0 ? b.x1 : b.x0;
    const nb = rankBox[rr + side];
    if (nb && rowOf[rr + side] === rowOf[rr]) {
      return (edge + (fwd * side > 0 ? nb.x0 : nb.x1)) / 2;
    }
    return edge + fwd * side * room;
  };
  d.edges.forEach((e, idx) => {
    if (!nodes.has(e.from) || !nodes.has(e.to) || e.from === e.to) {
      return;
    }
    const [ra, rb] = [rowOfNode(e.from), rowOfNode(e.to)];
    if (ra === rb) {
      const s = shift[ra];
      const pts = dummyPts.get(idx);
      if (pts && dummyRank.get(idx)!.every((rr) => rowOf[rr] === ra)) {
        for (const p of pts) {
          p.x += s.x;
          p.y += s.y;
        }
      } else {
        dummyPts.delete(idx);
      }
      return;
    }
    const a = nodes.get(e.from)!;
    const b = nodes.get(e.to)!;
    const xa = channel(rank.get(e.from)!, 1);
    const xb = channel(rank.get(e.to)!, -1);
    const gy = top[Math.max(ra, rb)] - o.rankGap / 2;
    channels.add(e.key);
    dummyPts.set(idx, [
      { x: xa, y: a.y + a.h / 2 },
      { x: xa, y: gy },
      { x: xb, y: gy },
      { x: xb, y: b.y + b.h / 2 },
    ]);
  });
}
