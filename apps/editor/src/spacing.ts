/**
 * The spaces a spacing setting or prop controls, as SVG paths over the
 * diagram: hovering `gap`, `rank-gap`, `padding` or `panel-gap` in the
 * inspector shows where that space is, so a diagram setting and a group's
 * own prop are told apart at a glance.
 */
import type { Box, Layout } from 'yuhwa';

export type SpaceKind = 'gap' | 'rank-gap' | 'padding' | 'panel-gap';

export interface Spacing {
  kind: SpaceKind;
  /** a group's own prop; none for the diagram setting */
  group?: string;
}

const rect = (area: Box) => `M${area.x} ${area.y}h${area.w}v${area.h}h${-area.w}Z`;

/** paths (fill-rule evenodd) covering the spaces `spacing` controls in `layout` */
export function spacingPaths(layout: Layout, spacing: Spacing, diagramPadding: number): string[] {
  const horiz = layout.direction === 'right' || layout.direction === 'left';
  // rank axis: across the ranks; order axis: along one rank
  const [rankPos, rankLen, orderPos, orderLen] = horiz
    ? (['x', 'w', 'y', 'h'] as const)
    : (['y', 'h', 'x', 'w'] as const);
  const box = (rankStart: number, rankEnd: number, orderStart: number, orderEnd: number): Box =>
    horiz
      ? { x: rankStart, y: orderStart, w: rankEnd - rankStart, h: orderEnd - orderStart }
      : { x: orderStart, y: rankStart, w: orderEnd - orderStart, h: rankEnd - rankStart };
  const members: Box[] = [...layout.nodes.values()].filter(
    (node) => !spacing.group || node.decl.group === spacing.group,
  );
  const groupBox = spacing.group ? layout.groups.find((group) => group.id === spacing.group) : undefined;

  if (spacing.kind === 'padding') {
    if (!spacing.group) {
      const bounds = layout.bounds;
      const pad = diagramPadding;
      return [
        rect(bounds) + rect({ x: bounds.x + pad, y: bounds.y + pad, w: bounds.w - 2 * pad, h: bounds.h - 2 * pad }),
      ];
    }
    const inner = [...members, ...layout.groups.filter((group) => group.decl.parent === spacing.group)];
    return groupBox && inner.length ? [rect(groupBox) + rect(union(inner))] : [];
  }

  if (spacing.kind === 'panel-gap') {
    const graph = [...layout.nodes.values(), ...layout.groups];
    if (!graph.length) {
      return [];
    }
    const graphBox = union(graph);
    return layout.panels.flatMap(({ box: panelBox }) => {
      const between = (start: number, end: number, otherStart: number, otherEnd: number) => [
        Math.max(start, otherStart),
        Math.min(end, otherEnd),
      ];
      const [y0, y1] = between(graphBox.y, graphBox.y + graphBox.h, panelBox.y, panelBox.y + panelBox.h);
      const [x0, x1] = between(graphBox.x, graphBox.x + graphBox.w, panelBox.x, panelBox.x + panelBox.w);
      if (panelBox.x >= graphBox.x + graphBox.w && y1 > y0) {
        return [rect({ x: graphBox.x + graphBox.w, y: y0, w: panelBox.x - graphBox.x - graphBox.w, h: y1 - y0 })];
      }
      if (panelBox.y >= graphBox.y + graphBox.h && x1 > x0) {
        return [rect({ x: x0, y: graphBox.y + graphBox.h, w: x1 - x0, h: panelBox.y - graphBox.y - graphBox.h })];
      }
      return [];
    });
  }

  const overlap = (a: Box, b: Box) => a[rankPos] < b[rankPos] + b[rankLen] && b[rankPos] < a[rankPos] + a[rankLen];

  if (spacing.kind === 'gap') {
    // between neighbours in one rank
    const out: string[] = [];
    const sorted = [...members].sort((a, b) => a[orderPos] - b[orderPos]);
    for (const [index, member] of sorted.entries()) {
      // the nearest node after this one that shares its rank
      const next = sorted
        .slice(index + 1)
        .find((other) => overlap(member, other) && other[orderPos] >= member[orderPos] + member[orderLen]);
      if (next) {
        const rankStart = Math.max(member[rankPos], next[rankPos]);
        const rankEnd = Math.min(member[rankPos] + member[rankLen], next[rankPos] + next[rankLen]);
        out.push(rect(box(rankStart, rankEnd, member[orderPos] + member[orderLen], next[orderPos])));
      }
    }
    return out;
  }

  // rank-gap: between the ranks, across the whole width of the members
  if (!members.length) {
    return [];
  }
  const spans = members
    .map((member) => [member[rankPos], member[rankPos] + member[rankLen]] as const)
    .sort((a, b) => a[0] - b[0]);
  const ranks: [number, number][] = [];
  for (const [start, end] of spans) {
    const last = ranks[ranks.length - 1];
    if (last && start < last[1]) {
      last[1] = Math.max(last[1], end);
    } else {
      ranks.push([start, end]);
    }
  }
  const orderStart = Math.min(...members.map((member) => member[orderPos]));
  const orderEnd = Math.max(...members.map((member) => member[orderPos] + member[orderLen]));
  return ranks.slice(1).map((rank, index) => rect(box(ranks[index][1], rank[0], orderStart, orderEnd)));
}

function union(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  const w = Math.max(...boxes.map((box) => box.x + box.w)) - x;
  const h = Math.max(...boxes.map((box) => box.y + box.h)) - y;
  return { x, y, w, h };
}
