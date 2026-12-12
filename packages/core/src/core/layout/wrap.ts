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
  diagram: Diagram,
  nodes: Map<string, LaidNode>,
  rank: Map<string, number>,
  dummyPts: Map<number, Point[]>,
  dummyRank: Map<number, number[]>,
  channels: Set<string>,
  options: { maxW: number; dir: Direction; rankGap: number; frames: Map<string, Pad> },
): void {
  const pad = size(diagram.settings.padding, 24);
  const maxRank = Math.max(...[...nodes.keys()].map((id) => rank.get(id)!));
  // each node's box with the frames of the groups around it
  const outer = new Map<string, Box>();
  for (const node of nodes.values()) {
    const frame = options.frames.get(node.id)!;
    outer.set(node.id, {
      x: node.x - frame.left,
      y: node.y - frame.top,
      w: node.w + frame.left + frame.right,
      h: node.h + frame.top + frame.bottom,
    });
  }
  // no cut between r and r+1 when a group has members on both sides
  const joined = new Array(maxRank + 1).fill(false);
  const span = new Map<string, [number, number]>();
  for (const node of nodes.values()) {
    for (const group of groupPath(diagram, node.decl.group)) {
      const nodeRank = rank.get(node.id)!;
      const spanned = span.get(group) ?? [nodeRank, nodeRank];
      span.set(group, [Math.min(spanned[0], nodeRank), Math.max(spanned[1], nodeRank)]);
    }
  }
  for (const [first, last] of span.values()) {
    joined.fill(true, first, last);
  }
  const byRank: Box[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (const node of nodes.values()) {
    byRank[rank.get(node.id)!].push(outer.get(node.id)!);
  }
  const extentOf = (boxes: Box[]) => ({
    x0: Math.min(...boxes.map((box) => box.x)),
    x1: Math.max(...boxes.map((box) => box.x + box.w)),
    y0: Math.min(...boxes.map((box) => box.y)),
    y1: Math.max(...boxes.map((box) => box.y + box.h)),
  });
  const all = extentOf([...outer.values()]);
  if (all.x1 - all.x0 + 2 * pad <= options.maxW) {
    return;
  }
  // room for the channels at both ends of a row, where edges to other rows turn
  const room = Math.min(options.rankGap / 2, 36);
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
      const extent = extentOf(next);
      if (extent.x1 - extent.x0 + 2 * pad + 2 * room > options.maxW) {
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
  const rows = Array.from({ length: row + 1 }, (_, k) =>
    extentOf(byRank.filter((_, rankIndex) => rowOf[rankIndex] === k).flat()),
  );
  const shift: Point[] = [];
  const top: number[] = [];
  let y = all.y0;
  for (const rowExtent of rows) {
    if (!Number.isFinite(rowExtent.x0)) {
      shift.push({ x: 0, y: 0 });
      top.push(y);
      continue;
    }
    shift.push({ x: options.dir === 'left' ? all.x1 - rowExtent.x1 : all.x0 - rowExtent.x0, y: y - rowExtent.y0 });
    top.push(y);
    y += rowExtent.y1 - rowExtent.y0 + options.rankGap;
  }
  const rowOfNode = (id: string) => rowOf[rank.get(id)!];
  for (const node of nodes.values()) {
    const offset = shift[rowOfNode(node.id)];
    node.x += offset.x;
    node.y += offset.y;
  }
  // the room between ranks, after the shift: where edges between rows turn
  const shiftedByRank: Box[][] = byRank.map(() => []);
  for (const node of nodes.values()) {
    shiftedByRank[rank.get(node.id)!].push(node);
  }
  const rankBox = shiftedByRank.map((rankNodes) => (rankNodes.length ? extentOf(rankNodes) : undefined));
  const forward = options.dir === 'left' ? -1 : 1;
  /** the x of the channel after (side 1) or before (side -1) rank `rankIndex`, in flow order */
  const channel = (rankIndex: number, side: number) => {
    const box = rankBox[rankIndex]!;
    const edge = forward * side > 0 ? box.x1 : box.x0;
    const neighbour = rankBox[rankIndex + side];
    if (neighbour && rowOf[rankIndex + side] === rowOf[rankIndex]) {
      return (edge + (forward * side > 0 ? neighbour.x0 : neighbour.x1)) / 2;
    }
    return edge + forward * side * room;
  };
  diagram.edges.forEach((edge, idx) => {
    if (!nodes.has(edge.from) || !nodes.has(edge.to) || edge.from === edge.to) {
      return;
    }
    const [fromRow, toRow] = [rowOfNode(edge.from), rowOfNode(edge.to)];
    if (fromRow === toRow) {
      const offset = shift[fromRow];
      const points = dummyPts.get(idx);
      if (points && dummyRank.get(idx)!.every((rankIndex) => rowOf[rankIndex] === fromRow)) {
        for (const point of points) {
          point.x += offset.x;
          point.y += offset.y;
        }
      } else {
        dummyPts.delete(idx);
      }
      return;
    }
    const source = nodes.get(edge.from)!;
    const target = nodes.get(edge.to)!;
    const sourceX = channel(rank.get(edge.from)!, 1);
    const targetX = channel(rank.get(edge.to)!, -1);
    const gapY = top[Math.max(fromRow, toRow)] - options.rankGap / 2;
    channels.add(edge.key);
    dummyPts.set(idx, [
      { x: sourceX, y: source.y + source.h / 2 },
      { x: sourceX, y: gapY },
      { x: targetX, y: gapY },
      { x: targetX, y: target.y + target.h / 2 },
    ]);
  });
}
