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

const rect = (b: Box) => `M${b.x} ${b.y}h${b.w}v${b.h}h${-b.w}Z`;

/** paths (fill-rule evenodd) covering the spaces `s` controls in `L` */
export function spacingPaths(L: Layout, s: Spacing, diagramPadding: number): string[] {
  const horiz = L.direction === 'right' || L.direction === 'left';
  // rank axis: across the ranks; order axis: along one rank
  const [rp, rl, op, ol] = horiz ? (['x', 'w', 'y', 'h'] as const) : (['y', 'h', 'x', 'w'] as const);
  const box = (r0: number, r1: number, o0: number, o1: number): Box =>
    horiz ? { x: r0, y: o0, w: r1 - r0, h: o1 - o0 } : { x: o0, y: r0, w: o1 - o0, h: r1 - r0 };
  const members: Box[] = [...L.nodes.values()].filter((n) => !s.group || n.decl.group === s.group);
  const groupBox = s.group ? L.groups.find((g) => g.id === s.group) : undefined;

  if (s.kind === 'padding') {
    if (!s.group) {
      const b = L.bounds;
      const p = diagramPadding;
      return [rect(b) + rect({ x: b.x + p, y: b.y + p, w: b.w - 2 * p, h: b.h - 2 * p })];
    }
    const inner = [...members, ...L.groups.filter((g) => g.decl.parent === s.group)];
    return groupBox && inner.length ? [rect(groupBox) + rect(union(inner))] : [];
  }

  if (s.kind === 'panel-gap') {
    const graph = [...L.nodes.values(), ...L.groups];
    if (!graph.length) {
      return [];
    }
    const g = union(graph);
    return L.panels.flatMap(({ box: p }) => {
      const between = (a0: number, a1: number, b0: number, b1: number) => [Math.max(a0, b0), Math.min(a1, b1)];
      const [y0, y1] = between(g.y, g.y + g.h, p.y, p.y + p.h);
      const [x0, x1] = between(g.x, g.x + g.w, p.x, p.x + p.w);
      if (p.x >= g.x + g.w && y1 > y0) {
        return [rect({ x: g.x + g.w, y: y0, w: p.x - g.x - g.w, h: y1 - y0 })];
      }
      if (p.y >= g.y + g.h && x1 > x0) {
        return [rect({ x: x0, y: g.y + g.h, w: x1 - x0, h: p.y - g.y - g.h })];
      }
      return [];
    });
  }

  const overlap = (a: Box, b: Box) => a[rp] < b[rp] + b[rl] && b[rp] < a[rp] + a[rl];

  if (s.kind === 'gap') {
    // between neighbours in one rank
    const out: string[] = [];
    const sorted = [...members].sort((x, y) => x[op] - y[op]);
    for (const [i, a] of sorted.entries()) {
      // the nearest node after this one that shares its rank
      const next = sorted.slice(i + 1).find((b) => overlap(a, b) && b[op] >= a[op] + a[ol]);
      if (next) {
        const r0 = Math.max(a[rp], next[rp]);
        const r1 = Math.min(a[rp] + a[rl], next[rp] + next[rl]);
        out.push(rect(box(r0, r1, a[op] + a[ol], next[op])));
      }
    }
    return out;
  }

  // rank-gap: between the ranks, across the whole width of the members
  if (!members.length) {
    return [];
  }
  const spans = members.map((n) => [n[rp], n[rp] + n[rl]] as const).sort((a, b) => a[0] - b[0]);
  const ranks: [number, number][] = [];
  for (const [a, b] of spans) {
    const last = ranks[ranks.length - 1];
    if (last && a < last[1]) {
      last[1] = Math.max(last[1], b);
    } else {
      ranks.push([a, b]);
    }
  }
  const o0 = Math.min(...members.map((n) => n[op]));
  const o1 = Math.max(...members.map((n) => n[op] + n[ol]));
  return ranks.slice(1).map((r, i) => rect(box(ranks[i][1], r[0], o0, o1)));
}

function union(bs: Box[]): Box {
  const x = Math.min(...bs.map((b) => b.x));
  const y = Math.min(...bs.map((b) => b.y));
  const w = Math.max(...bs.map((b) => b.x + b.w)) - x;
  const h = Math.max(...bs.map((b) => b.y + b.h)) - y;
  return { x, y, w, h };
}
