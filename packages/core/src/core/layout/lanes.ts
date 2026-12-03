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

const asLanes = (ids: string[], heads: Head[], header: GroupHeader, min: number[]): Lanes => ({
  groups: new Map(ids.map((id, i) => [id, { fixedOrder: i, spansAllRanks: true, header, minThickness: min[i] }])),
  heads,
  header,
});

/** the diagram's lanes, or undefined when it has none */
export function lanesOf(d: Diagram, horiz: boolean, theme: Theme, measure: Measure): Lanes | undefined {
  const ids = [...d.groups.values()].filter((g) => isLane(d, g)).map((g) => g.id);
  if (!ids.length) {
    return undefined;
  }
  const heads = ids.map((id) => groupHeadText(d.groups.get(id)!, theme, measure));
  const widest = Math.max(0, ...heads.flatMap((h) => (h.text ? h.text.split('\n').map(h.width) : [])));
  if (horiz) {
    // one column for every header, as wide as the widest label up to a cap
    const head = Math.ceil(Math.max(MIN_COLUMN, Math.min(MAX_COLUMN, widest + 2 * LANE_INSET)));
    const min = heads.map((h) => {
      const lines = h.text ? wrapText(h.text, head - 2 * LANE_INSET, h.width).length : 0;
      return Math.ceil(lines * h.lineHeight + 2 * LANE_INSET);
    });
    return asLanes(ids, heads, { side: 'left', size: head }, min);
  }
  // lanes that run down are at least as wide as their label, up to a cap
  const min = heads.map((h) => {
    const w = h.text ? Math.max(...h.text.split('\n').map(h.width)) : 0;
    return Math.ceil(Math.min(MAX_COLUMN + 40, w + 2 * LANE_INSET));
  });
  const lines = Math.max(1, ...heads.map((h) => (h.text ? h.text.split('\n').length : 1)));
  return asLanes(ids, heads, { side: 'top', size: headRow(lines, heads[0]?.lineHeight ?? 16) }, min);
}

const headRow = (lines: number, lineHeight: number) => Math.ceil(lines * lineHeight + 2 * LANE_INSET - 4);

const OPPOSITE: Record<Side, Side> = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };

/**
 * Lane boxes from their members, the band each lane kept in the layout
 * (`bands`, in final coordinates), each group's padding and the header strip.
 */
export function layoutLanes(
  d: Diagram,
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
  const o0 = (b: Box) => (across ? b.y : b.x);
  const o1 = (b: Box) => (across ? b.y + b.h : b.x + b.w);
  const r0 = (b: Box) => (across ? b.x : b.y);
  const r1 = (b: Box) => (across ? b.x + b.w : b.y + b.h);
  const lowSide: Side = across ? 'top' : 'left';
  const members = new Map<string, Box[]>([...lanes.groups.keys()].map((id) => [id, []]));
  for (const n of nodes.values()) {
    members.get(groupPath(d, n.decl.group)[0])?.push(n);
  }
  for (const g of inner) {
    members.get(groupPath(d, g.id)[0])?.push(g);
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
    for (const b of members.get(id)!) {
      start = Math.min(start, r0(b));
      end = Math.max(end, r1(b));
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
    let lo = Math.min(...own.map(o0)) - pad[lowSide];
    let hi = Math.max(...own.map(o1)) + pad[OPPOSITE[lowSide]];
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
  spans.forEach((s, i) => {
    if (!Number.isFinite(s.lo) || !Number.isFinite(s.hi)) {
      s.lo = i ? spans[i - 1].hi : 0;
      s.hi = s.lo + EMPTY_LANE;
    }
    if (s.hi - s.lo < s.min) {
      const grow = (s.min - (s.hi - s.lo)) / 2;
      s.lo -= grow;
      s.hi += grow;
    }
  });
  // neighbours share one border, half way between them
  for (let i = 1; i < spans.length; i++) {
    const m = Math.round((spans[i - 1].hi + spans[i].lo) / 2);
    spans[i - 1].hi = m;
  }
  // past a squeeze, keep every lane at least a sliver thick
  for (let i = 1; i < spans.length; i++) {
    spans[i].lo = spans[i - 1].hi;
    spans[i].hi = Math.max(spans[i].hi, spans[i].lo + 12);
  }
  for (const s of spans) {
    s.lo = Math.round(s.lo);
    s.hi = Math.round(s.hi);
    if (!across) {
      const h = s.head;
      lineHeight = h.lineHeight;
      wraps.set(s.id, h.text ? wrapText(h.text, s.hi - s.lo - 2 * LANE_INSET, h.width) : []);
    }
  }
  let head = lanes.header.size;
  if (!across) {
    head = headRow(Math.max(1, ...[...wraps.values()].map((l) => l.length)), lineHeight);
  }
  const rs = Math.round(start - padStart - head);
  const re = Math.round(end + padEnd);
  return spans.map((s, index) => {
    const g = d.groups.get(s.id)!;
    const box = across
      ? { x: rs, y: s.lo, w: re - rs, h: s.hi - s.lo }
      : { x: s.lo, y: rs, w: s.hi - s.lo, h: re - rs };
    const h = s.head;
    const lines = across ? (h.text ? wrapText(h.text, head - 2 * LANE_INSET, h.width) : []) : (wraps.get(s.id) ?? []);
    return {
      id: s.id,
      decl: g,
      depth: 1,
      ...box,
      lines,
      header: head,
      lineHeight: h.lineHeight,
      lane: { index, count: spans.length, side },
      style: resolveGroupStyle({ ...g, props: effectiveProps(d, g) }, theme),
    };
  });
}

/** the header strip of a laid lane, for routing (labels keep off it) and hit tests */
export function laneHead(g: LaidGroup): Box {
  const h = g.header ?? 0;
  return g.lane?.side === 'left' ? { x: g.x, y: g.y, w: h, h: g.h } : { x: g.x, y: g.y, w: g.w, h };
}

/**
 * A long edge between lanes bends through dummy nodes, and the band pass only
 * ever pushes nodes forward, which leaves a dummy at the low edge of its lane.
 * Pull each one towards its neighbours again, within its lane and its layer.
 */
export function settleLaneDummies(
  layers: VNode[][],
  bands: Map<string, [number, number]>,
  sep: (a: VNode, b: VNode) => number,
  inset: { low: (g: string) => number; high: (g: string) => number },
  neighbours: (v: VNode) => [VNode, number][],
): void {
  for (let iter = 0; iter < 4; iter++) {
    for (const layer of layers) {
      layer.forEach((v, i) => {
        const band = bands.get(v.path[0]);
        if (v.real || v.path.length !== 1 || !band) {
          return;
        }
        const nb = neighbours(v);
        if (!nb.length) {
          return;
        }
        let s = 0;
        let w = 0;
        for (const [u, k] of nb) {
          s += u.pos * k;
          w += k;
        }
        let lo = i > 0 ? layer[i - 1].pos + sep(layer[i - 1], v) : -Infinity;
        let hi = i + 1 < layer.length ? layer[i + 1].pos - sep(v, layer[i + 1]) : Infinity;
        lo = Math.max(lo, band[0] + v.oExt / 2 + inset.low(v.path[0]));
        hi = Math.min(hi, band[1] - v.oExt / 2 - inset.high(v.path[0]));
        if (lo <= hi) {
          v.pos = Math.max(lo, Math.min(hi, s / w));
        }
      });
    }
  }
}
