/**
 * Swimlanes: top-level groups laid out as bands that span the whole diagram.
 *
 * The layered layout runs as usual. Each lane hands it a `GroupLayout`: a
 * fixed place ahead of its siblings on the order axis, a band over every rank,
 * a header on its side and a least thickness. A lane with no members still
 * holds a placeholder so it keeps its slot. Here the bands become boxes:
 * all lanes share one extent on the rank axis, touch their neighbours on the
 * order axis, and carry a header strip on the left (lanes that run across) or
 * on top (lanes that run down).
 */
import type { Box, Diagram, LaidGroup, LaidNode, Side } from '../types.ts';
import type { GroupHeader, GroupLayout, VNode } from '../order.ts';
import type { Theme } from '../theme.ts';
import type { Measure } from '../measure.ts';
import { effectiveProps, groupPath, isLane, resolveGroupStyle, type Pad } from '../style.ts';
import { wrapText } from '../metrics.ts';
import { groupHeadText } from '../bounds.ts';

/** room around a lane label inside its header strip */
export const LANE_INSET = 14;
/** a header column never grows wider than this: longer labels wrap */
const MAX_COLUMN = 168;
const MIN_COLUMN = 40;
/** the thickness an empty lane keeps */
export const EMPTY_LANE = 48;

type Head = ReturnType<typeof groupHeadText>;

export interface Lanes {
  /** how each lane lays out, by id, in declaration order */
  groups: Map<string, GroupLayout & { header: GroupHeader; minThickness: number }>;
  /** each lane's header text, in the order of `groups` */
  heads: Head[];
  /**
   * the header strip every lane shares: left of lanes that run across, above
   * lanes that run down; its size is the strip's width (left) or height (top).
   * Each lane's `GroupLayout.header` is this same object.
   */
  header: GroupHeader;
}

const asLanes = (ids: string[], heads: Head[], header: GroupHeader, minThickness: number[]): Lanes => ({
  groups: new Map(
    ids.map((id, i) => [id, { fixedOrder: i, spansAllRanks: true, header, minThickness: minThickness[i] }]),
  ),
  heads,
  header,
});

/** the diagram's lanes, or undefined when it has none */
export function lanesOf(diagram: Diagram, horiz: boolean, theme: Theme, measure: Measure): Lanes | undefined {
  const ids = [...diagram.groups.values()].filter((group) => isLane(diagram, group)).map((group) => group.id);
  if (!ids.length) {
    return undefined;
  }
  const heads = ids.map((id) => groupHeadText(diagram.groups.get(id)!, theme, measure));
  const widest = Math.max(
    0,
    ...heads.flatMap((headText) => (headText.text ? headText.text.split('\n').map(headText.width) : [])),
  );
  if (horiz) {
    // one column for every header, as wide as the widest label up to a cap
    const head = Math.ceil(Math.max(MIN_COLUMN, Math.min(MAX_COLUMN, widest + 2 * LANE_INSET)));
    const minThickness = heads.map((headText) => {
      const lines = headText.text ? wrapText(headText.text, head - 2 * LANE_INSET, headText.width).length : 0;
      return Math.ceil(lines * headText.lineHeight + 2 * LANE_INSET);
    });
    return asLanes(ids, heads, { side: 'left', size: head }, minThickness);
  }
  // lanes that run down are at least as wide as their label, up to a cap
  const minThickness = heads.map((headText) => {
    const width = headText.text ? Math.max(...headText.text.split('\n').map(headText.width)) : 0;
    return Math.ceil(Math.min(MAX_COLUMN + 40, width + 2 * LANE_INSET));
  });
  const lines = Math.max(1, ...heads.map((headText) => (headText.text ? headText.text.split('\n').length : 1)));
  return asLanes(ids, heads, { side: 'top', size: headRow(lines, heads[0]?.lineHeight ?? 16) }, minThickness);
}

const headRow = (lines: number, lineHeight: number) => Math.ceil(lines * lineHeight + 2 * LANE_INSET - 4);

const OPPOSITE: Record<Side, Side> = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };

/**
 * Lane boxes from their members, the band each lane kept in the layout
 * (`bands`, in final coordinates), each group's padding and the header strip.
 */
export function layoutLanes(
  diagram: Diagram,
  lanes: Lanes,
  nodes: Map<string, LaidNode>,
  inner: LaidGroup[],
  bands: Map<string, [number, number]>,
  pads: Map<string, Pad>,
  theme: Theme,
): LaidGroup[] {
  const { side } = lanes.header;
  const across = side === 'left';
  // order axis: y for lanes that run across, x for lanes that run down
  const orderLow = (box: Box) => (across ? box.y : box.x);
  const orderHigh = (box: Box) => (across ? box.y + box.h : box.x + box.w);
  const rankLow = (box: Box) => (across ? box.x : box.y);
  const rankHigh = (box: Box) => (across ? box.x + box.w : box.y + box.h);
  const lowSide: Side = across ? 'top' : 'left';
  const members = new Map<string, Box[]>([...lanes.groups.keys()].map((id) => [id, []]));
  for (const node of nodes.values()) {
    members.get(groupPath(diagram, node.decl.group)[0])?.push(node);
  }
  for (const group of inner) {
    members.get(groupPath(diagram, group.id)[0])?.push(group);
  }
  // the rank axis: one extent for every lane, the header strip in front
  let start = Infinity;
  let end = -Infinity;
  let padStart = 0;
  let padEnd = 0;
  for (const id of lanes.groups.keys()) {
    const pad = pads.get(id)!;
    padStart = Math.max(padStart, pad[side]);
    padEnd = Math.max(padEnd, pad[OPPOSITE[side]]);
    for (const box of members.get(id)!) {
      start = Math.min(start, rankLow(box));
      end = Math.max(end, rankHigh(box));
    }
  }
  if (!Number.isFinite(start)) {
    // only empty lanes: a small frame of their own
    start = 0;
    end = 160;
  }
  // lanes that run down share one header row, as tall as the longest wrapped label
  const wraps = new Map<string, string[]>();
  let lineHeight = 16;
  const spans = [...lanes.groups].map(([id, { minThickness }], i) => {
    const pad = pads.get(id)!;
    const own = members.get(id)!;
    let lo = Math.min(...own.map(orderLow)) - pad[lowSide];
    let hi = Math.max(...own.map(orderHigh)) + pad[OPPOSITE[lowSide]];
    const band = bands.get(id);
    // an empty lane's own extent is (Infinity, -Infinity), so min and max take the band as it is
    if (band && Number.isFinite(band[0])) {
      lo = Math.min(lo, band[0]);
    }
    if (band && Number.isFinite(band[1])) {
      hi = Math.max(hi, band[1]);
    }
    return { id, head: lanes.heads[i], min: minThickness, lo, hi };
  });
  // a lane with no place yet (an empty one while nodes are pinned) follows the one before
  spans.forEach((span, i) => {
    if (!Number.isFinite(span.lo) || !Number.isFinite(span.hi)) {
      span.lo = i ? spans[i - 1].hi : 0;
      span.hi = span.lo + EMPTY_LANE;
    }
    if (span.hi - span.lo < span.min) {
      const grow = (span.min - (span.hi - span.lo)) / 2;
      span.lo -= grow;
      span.hi += grow;
    }
  });
  // neighbours share one border, half way between them
  for (let i = 1; i < spans.length; i++) {
    const middle = Math.round((spans[i - 1].hi + spans[i].lo) / 2);
    spans[i - 1].hi = middle;
  }
  // past a squeeze, keep every lane at least a sliver thick
  for (let i = 1; i < spans.length; i++) {
    spans[i].lo = spans[i - 1].hi;
    spans[i].hi = Math.max(spans[i].hi, spans[i].lo + 12);
  }
  for (const span of spans) {
    span.lo = Math.round(span.lo);
    span.hi = Math.round(span.hi);
    if (!across) {
      const headText = span.head;
      lineHeight = headText.lineHeight;
      wraps.set(
        span.id,
        headText.text ? wrapText(headText.text, span.hi - span.lo - 2 * LANE_INSET, headText.width) : [],
      );
    }
  }
  let head = lanes.header.size;
  if (!across) {
    head = headRow(Math.max(1, ...[...wraps.values()].map((wrapped) => wrapped.length)), lineHeight);
  }
  const rankStart = Math.round(start - padStart - head);
  const rankEnd = Math.round(end + padEnd);
  return spans.map((span, index) => {
    const group = diagram.groups.get(span.id)!;
    const box = across
      ? { x: rankStart, y: span.lo, w: rankEnd - rankStart, h: span.hi - span.lo }
      : { x: span.lo, y: rankStart, w: span.hi - span.lo, h: rankEnd - rankStart };
    const headText = span.head;
    const lines = across
      ? headText.text
        ? wrapText(headText.text, head - 2 * LANE_INSET, headText.width)
        : []
      : (wraps.get(span.id) ?? []);
    return {
      id: span.id,
      decl: group,
      depth: 1,
      ...box,
      lines,
      header: head,
      lineHeight: headText.lineHeight,
      lane: { index, count: spans.length, side },
      style: resolveGroupStyle({ ...group, props: effectiveProps(diagram, group) }, theme),
    };
  });
}

/** the header strip of a laid lane, for routing (labels keep off it) and hit tests */
export function laneHead(group: LaidGroup): Box {
  const headerSize = group.header ?? 0;
  return group.lane?.side === 'left'
    ? { x: group.x, y: group.y, w: headerSize, h: group.h }
    : { x: group.x, y: group.y, w: group.w, h: headerSize };
}

/**
 * A long edge between lanes bends through dummy nodes, and the band pass only
 * ever pushes nodes forward, which leaves a dummy at the low edge of its lane.
 * Pull each one towards its neighbours again, within its lane and its layer.
 */
export function settleLaneDummies(
  layers: VNode[][],
  bands: Map<string, [number, number]>,
  sep: (before: VNode, after: VNode) => number,
  inset: { low: (group: string) => number; high: (group: string) => number },
  neighbours: (vnode: VNode) => [VNode, number][],
): void {
  for (let iter = 0; iter < 4; iter++) {
    for (const layer of layers) {
      layer.forEach((vnode, i) => {
        const band = bands.get(vnode.path[0]);
        if (vnode.real || vnode.path.length !== 1 || !band) {
          return;
        }
        const pulls = neighbours(vnode);
        if (!pulls.length) {
          return;
        }
        let weightedSum = 0;
        let weightSum = 0;
        for (const [neighbour, weight] of pulls) {
          weightedSum += neighbour.pos * weight;
          weightSum += weight;
        }
        let lo = i > 0 ? layer[i - 1].pos + sep(layer[i - 1], vnode) : -Infinity;
        let hi = i + 1 < layer.length ? layer[i + 1].pos - sep(vnode, layer[i + 1]) : Infinity;
        lo = Math.max(lo, band[0] + vnode.oExt / 2 + inset.low(vnode.path[0]));
        hi = Math.min(hi, band[1] - vnode.oExt / 2 - inset.high(vnode.path[0]));
        if (lo <= hi) {
          vnode.pos = Math.max(lo, Math.min(hi, weightedSum / weightSum));
        }
      });
    }
  }
}
