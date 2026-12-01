import type {
  Box,
  Curve,
  Diagram,
  Direction,
  EdgeDecl,
  HeadKind,
  LaidEdge,
  Point,
  ResolvedEdgeStyle,
  ShapeName,
  Side,
} from './types.ts';
import type { Theme } from './theme.ts';
import type { Measure } from './measure.ts';
import { portPoint, SIDE_NORMAL } from './shapes.ts';
import { edgeFont, effectiveProps, inheritedProp, resolveEdgeStyle } from './style.ts';
import { lineHeight, richW } from './inline.ts';
import { MARKER_KINDS } from './extend.ts';

/** what an edge attaches to: a node, or a panel's outer box */
export type EdgeEnd = Box & { id: string; shape: ShapeName };

export interface RouteCtx {
  theme: Theme;
  measure: Measure;
  direction: Direction;
  defaultCurve: Curve;
  dummyVia: Map<string, Point[]>;
  obstacles: Box[];
  /** group boxes and their header strips: labels slide along the edge to stay off them */
  groups?: { box: Box; header: Box }[];
  /** edges that run in the channels between wrapped rows (`max-width`): always drawn with right angles */
  channels?: Set<string>;
}

const SIDES: Side[] = ['top', 'right', 'bottom', 'left'];

const center = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const add = (p: Point, q: Point, k = 1): Point => ({ x: p.x + q.x * k, y: p.y + q.y * k });
const sub = (p: Point, q: Point): Point => ({ x: p.x - q.x, y: p.y - q.y });
const len = (p: Point) => Math.hypot(p.x, p.y);
const norm = (p: Point): Point => {
  const l = len(p) || 1;
  return { x: p.x / l, y: p.y / l };
};
const dist = (p: Point, q: Point) => len(sub(p, q));
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Choose the side of `box` facing `target`. */
export function autoSide(box: Box, target: Point, other: Box | null, dir: Direction): Side {
  const c = center(box);
  const dx = target.x - c.x;
  const dy = target.y - c.y;
  let hgap = Math.abs(dx) - (box.w + (other?.w ?? 0)) / 2;
  let vgap = Math.abs(dy) - (box.h + (other?.h ?? 0)) / 2;
  if (dir === 'right' || dir === 'left') {
    hgap += 24;
  } else {
    vgap += 24;
  }
  if (hgap >= vgap) {
    return dx >= 0 ? 'right' : 'left';
  }
  return dy >= 0 ? 'bottom' : 'top';
}

export const OPPOSITE: Record<Side, Side> = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };

/** Facing side on the other axis, e.g. right -> top/bottom towards the target. */
function altSide(box: Box, target: Point, s: Side): Side {
  const c = center(box);
  if (s === 'left' || s === 'right') {
    return target.y >= c.y ? 'bottom' : 'top';
  }
  return target.x >= c.x ? 'right' : 'left';
}

/** `s`, the facing side on the other axis, and the far side too: two top ports arc over what sits between */
function turns(s: Side, box: Box, to: Point): Side[] {
  const alt = altSide(box, to, s);
  return [s, alt, OPPOSITE[alt]];
}

/** Pick the side combination whose provisional curve crosses the fewest other nodes. */
function avoidObstacles(
  a: EdgeEnd,
  b: EdgeEnd,
  s0: Side,
  s1: Side,
  free0: boolean,
  free1: boolean,
  obstacles: Box[],
): [Side, Side] {
  // a curve between a and b stays near their joint box: skip far obstacles
  const m = 80;
  const x = Math.min(a.x, b.x) - m;
  const y = Math.min(a.y, b.y) - m;
  const near = { x, y, w: Math.max(a.x + a.w, b.x + b.w) + m - x, h: Math.max(a.y + a.h, b.y + b.h) + m - y };
  const others = obstacles.filter((o) => o !== a && o !== b && hits(o, near));
  if (!others.length) {
    return [s0, s1];
  }
  const c0 = free0 ? turns(s0, a, center(b)) : [s0];
  const c1 = free1 ? turns(s1, b, center(a)) : [s1];
  // fewest side changes first: the first pair that crosses nothing wins
  const pairs = c0.flatMap((x) => c1.map((y): [Side, Side] => [x, y]));
  const changes = ([x, y]: [Side, Side]) => +(x !== s0) + +(y !== s1);
  pairs.sort((p, q) => changes(p) - changes(q));
  let best = pairs[0];
  let bestHits = Infinity;
  for (const pair of pairs) {
    const [x, y] = pair;
    const S = portPoint(a.shape, a, x, 0);
    const E = portPoint(b.shape, b, y, 0);
    const pts = sample({ kind: 'cubic', segs: smoothRoute(S, SIDE_NORMAL[x], E, SIDE_NORMAL[y], []) });
    let hits = 0;
    for (const o of others) {
      if (pts.some((p) => p.x > o.x + 2 && p.x < o.x + o.w - 2 && p.y > o.y + 2 && p.y < o.y + o.h - 2)) {
        hits++;
      }
    }
    if (!hits) {
      return pair;
    }
    // pairs are sorted: on a tie the earlier pair changes fewer sides
    if (hits < bestHits) {
      [best, bestHits] = [pair, hits];
    }
  }
  return best;
}

interface Item {
  e: EdgeDecl;
  a: EdgeEnd;
  b: EdgeEnd;
  via: Point[];
  manualVia: boolean;
  sides: [Side, Side];
  t: [number, number];
  style: ResolvedEdgeStyle;
  headKind: HeadKind;
  tailKind: HeadKind;
  labelOff?: Point;
  /** which ends may join a trunk (`merge`), start and end */
  mergeable: [boolean, boolean];
  /** the trunk each end joins, when it is shared with other edges */
  merged: [Trunk | undefined, Trunk | undefined];
}

/**
 * Edges that share an endpoint, side and look run as one line next to that
 * node: the lead edge draws the trunk (and its arrow head), the rest branch
 * off at the junction.
 */
interface Trunk {
  members: Item[];
  lead: Item;
  /** which end of its members the trunk joins, the node there and the side it leaves by */
  end: 0 | 1;
  node: EdgeEnd;
  side: Side;
  /** how far the trunk runs straight out from the node */
  reach: number;
  /** where the branches meet, set once the ports are spread */
  junction?: Point;
}

/** which ends a `merge` value lets join a trunk: [start, end] */
const MERGE_ENDS: Record<string, [boolean, boolean]> = {
  both: [true, true],
  out: [true, false],
  in: [false, true],
  none: [false, false],
};

/** the side a node's edges leave by when they follow the layout direction */
/** the side a node's edges leave by in each direction */
export const FORWARD: Record<Direction, Side> = { right: 'right', down: 'bottom', left: 'left', up: 'top' };

/** whether `b` lies wholly past `a` in the layout direction */
function ahead(a: Box, b: Box, dir: Direction): boolean {
  if (dir === 'right') {
    return b.x >= a.x + a.w;
  }
  if (dir === 'left') {
    return b.x + b.w <= a.x;
  }
  if (dir === 'down') {
    return b.y >= a.y + a.h;
  }
  return b.y + b.h <= a.y;
}

const headKind = (v: string | undefined, dflt: HeadKind): HeadKind =>
  v && (v === 'none' || MARKER_KINDS.has(v)) ? (v as HeadKind) : dflt;

export function routeEdges(d: Diagram, nodes: Map<string, EdgeEnd>, ctx: RouteCtx): LaidEdge[] {
  const items: Item[] = [];
  // parallel edges (same pair of nodes, either way round) fan out around the
  // straight line, so their lines and labels do not sit on top of each other
  const pairKey = (x: string, y: string) => (x < y ? `${x}\u0000${y}` : `${y}\u0000${x}`);
  const bundles = new Map<string, string[]>();
  for (const e of d.edges) {
    if (e.from === e.to || d.layout.edges[e.key]?.via?.length || ctx.dummyVia.get(e.key)?.length) {
      continue;
    }
    const k = pairKey(e.from, e.to);
    if (!bundles.has(k)) {
      bundles.set(k, []);
    }
    bundles.get(k)!.push(e.key);
  }
  const fanGap = ctx.theme.fontSize * 2.1;
  const edgeByKey = new Map(d.edges.map((e) => [e.key, e]));
  const laneOffs = new Map<string[], Map<string, number>>();
  // a node's `merge` wins over its groups', the innermost group over the setting
  const mergeOf = new Map<string, [boolean, boolean]>();
  const nodeMerge = (id: string): [boolean, boolean] => {
    let ends = mergeOf.get(id);
    if (!ends) {
      const n = d.nodes.get(id);
      const v = (n && inheritedProp(d, n, 'merge')) ?? d.settings.merge ?? 'none';
      ends = MERGE_ENDS[v] ?? MERGE_ENDS.none;
      mergeOf.set(id, ends);
    }
    return ends;
  };
  for (const e of d.edges) {
    const a = nodes.get(e.from);
    const b = nodes.get(e.to);
    if (!a || !b) {
      continue;
    }
    const p = effectiveProps(d, e);
    const style = resolveEdgeStyle(d, e, p, ctx.theme, ctx.defaultCurve);
    const o = d.layout.edges[e.key];
    const manualVia = !!o?.via?.length;
    const via = (manualVia ? o!.via! : (ctx.dummyVia.get(e.key) ?? [])).map((q) => ({ ...q }));
    const bundle = a !== b && !via.length ? bundles.get(pairKey(e.from, e.to)) : undefined;
    if (bundle && bundle.length > 1) {
      // perpendicular of the canonical direction, so a->b and b->a fan the same way
      const [lo, hi] = e.from < e.to ? [a, b] : [b, a];
      const dir = norm(sub(center(hi), center(lo)));
      // lane offsets once per bundle: recomputing them per edge is cubic in parallel edges
      let offs = laneOffs.get(bundle);
      if (!offs) {
        // each edge takes a lane as wide as its label across the fan direction
        const lanes = bundle.map((k) => {
          const x = edgeByKey.get(k);
          const font = x?.label ? edgeFont(effectiveProps(d, x), ctx.theme) : undefined;
          const w = font
            ? Math.max(...x!.label!.split('\n').map((t) => richW(t, font.size, font.weight, font.mono, ctx.measure))) +
              18
            : 0;
          return Math.max(fanGap, Math.abs(dir.y) * w + Math.abs(dir.x) * fanGap + 6);
        });
        const total = lanes.reduce((x, y) => x + y, 0);
        offs = new Map();
        let run = 0;
        for (let i = 0; i < bundle.length; i++) {
          offs.set(bundle[i], run + lanes[i] / 2 - total / 2);
          run += lanes[i];
        }
        laneOffs.set(bundle, offs);
      }
      const off = offs.get(e.key)!;
      const ca = center(a);
      const cb = center(b);
      if (off) {
        via.push(add({ x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2 }, { x: -dir.y, y: dir.x }, off));
      }
    }
    const wantFrom = o?.ports?.[0] ?? p.exit ?? p['from-side'];
    const wantTo = o?.ports?.[1] ?? p.enter ?? p['to-side'];
    const fixed0 = (SIDES as string[]).includes(wantFrom) ? (wantFrom as Side) : null;
    const fixed1 = (SIDES as string[]).includes(wantTo) ? (wantTo as Side) : null;
    let s0 = fixed0 ?? autoSide(a, via[0] ?? center(b), via.length ? null : b, ctx.direction);
    let s1 = fixed1 ?? autoSide(b, via[via.length - 1] ?? center(a), via.length ? null : a, ctx.direction);
    if (!via.length && a !== b && (!fixed0 || !fixed1)) {
      [s0, s1] = avoidObstacles(a, b, s0, s1, !fixed0, !fixed1, ctx.obstacles);
    }
    // a laned or hand-routed edge keeps its own line
    const mergeable: [boolean, boolean] =
      a === b || manualVia || (bundle?.length ?? 0) > 1
        ? [false, false]
        : p.merge
          ? (MERGE_ENDS[p.merge] ?? MERGE_ENDS.none)
          : [nodeMerge(e.from)[0], nodeMerge(e.to)[1]];
    // merging ends leave and enter along the flow, so a whole fan meets on one side
    if (ahead(a, b, ctx.direction)) {
      s0 = mergeable[0] && !fixed0 ? FORWARD[ctx.direction] : s0;
      s1 = mergeable[1] && !fixed1 ? OPPOSITE[FORWARD[ctx.direction]] : s1;
    }
    items.push({
      e,
      a,
      b,
      via,
      manualVia,
      sides: a === b ? ['right', 'top'] : [s0, s1],
      t: [0, 0],
      style,
      headKind: e.endHead || p.head ? headKind(p.head, 'arrow') : 'none',
      tailKind: e.startHead || p.tail ? headKind(p.tail, 'arrow') : 'none',
      labelOff: o?.label,
      mergeable,
      merged: [undefined, undefined],
    });
  }
  const trunks = sizeTrunks(groupTrunks(items));

  // spread endpoints that share a side of the same node; a trunk takes one
  // slot, placed by where its branches go on average
  const slots = new Map<string, { side: Side; list: { it: Item; end: 0 | 1; other: Point }[] }>();
  const addSlot = (it: Item, end: 0 | 1, node: EdgeEnd, side: Side, members: Item[]) => {
    const others = members.map((m) => farEnd(m, end));
    const other = {
      x: others.reduce((x, q) => x + q.x, 0) / others.length,
      y: others.reduce((y, q) => y + q.y, 0) / others.length,
    };
    const k = `${node.id}\u0000${side}`;
    const slot = slots.get(k) ?? { side, list: [] };
    slots.set(k, slot);
    slot.list.push({ it, end, other });
  };
  for (const it of items) {
    if (it.a === it.b) {
      continue;
    }
    for (const end of [0, 1] as const) {
      if (!it.merged[end]) {
        addSlot(it, end, end === 0 ? it.a : it.b, it.sides[end], [it]);
      }
    }
  }
  for (const t of trunks) {
    addSlot(t.lead, t.end, t.node, t.side, t.members);
  }
  const order = new Map(items.map((it, i) => [it, i]));
  for (const { side, list } of slots.values()) {
    const horizSide = side === 'top' || side === 'bottom';
    list.sort(
      (p, q) => (horizSide ? p.other.x - q.other.x : p.other.y - q.other.y) || order.get(p.it)! - order.get(q.it)!,
    );
    const n = list.length;
    list.forEach((s, i) => (s.it.t[s.end] = n === 1 ? 0 : ((i + 1) / (n + 1)) * 2 - 1));
  }
  placeJunctions(trunks);

  return items.map((it) => buildEdge(it, ctx));
}

/** the point an edge heads for after leaving `end`: its next waypoint or the far node */
function farEnd(it: Item, end: 0 | 1): Point {
  return end === 0 ? (it.via[0] ?? center(it.b)) : (it.via[it.via.length - 1] ?? center(it.a));
}

/** Join mergeable ends that share node, side and look into trunks. */
function groupTrunks(items: Item[]): Trunk[] {
  const groups = new Map<string, Trunk>();
  for (const it of items) {
    const { stroke, width, dash, curve, flow, opacity } = it.style;
    const look = [stroke, width, dash, curve, flow, opacity].join('\u0000');
    for (const end of [0, 1] as const) {
      if (!it.mergeable[end]) {
        continue;
      }
      const node = end === 0 ? it.a : it.b;
      const side = it.sides[end];
      const head = end === 0 ? it.tailKind : it.headKind;
      const k = [end, node.id, side, head, look].join('\u0000');
      const trunk = groups.get(k);
      if (trunk) {
        trunk.members.push(it);
      } else {
        groups.set(k, { members: [it], lead: it, end, node, side, reach: 0 });
      }
    }
  }
  const trunks = [...groups.values()].filter((t) => t.members.length > 1);
  for (const t of trunks) {
    for (const m of t.members) {
      m.merged[t.end] = t;
    }
  }
  return trunks;
}

/** shortest trunk worth drawing, and the share of the free run it takes */
const TRUNK_MIN = 16;
const TRUNK_SHARE = 0.4;

/**
 * How far each trunk runs straight out from its node: part way towards the
 * nearest branch target, so every branch has room to turn. Trunks with no
 * room are dropped and their edges drawn on their own; the rest are returned.
 */
function sizeTrunks(trunks: Trunk[]): Trunk[] {
  return trunks.filter((trunk) => {
    const { end, node } = trunk;
    const port = portPoint(node.shape, node, trunk.side, 0);
    const n = SIDE_NORMAL[trunk.side];
    const along = (q: Point) => (q.x - port.x) * n.x + (q.y - port.y) * n.y;
    const room = Math.min(
      ...trunk.members.map((m) => {
        const via = end === 0 ? m.via[0] : m.via[m.via.length - 1];
        if (via) {
          return along(via);
        }
        const o = end === 0 ? m.b : m.a;
        const corners = [o, { x: o.x + o.w, y: o.y }, { x: o.x, y: o.y + o.h }, { x: o.x + o.w, y: o.y + o.h }];
        return Math.min(...corners.map(along));
      }),
    );
    trunk.reach = room * TRUNK_SHARE;
    if (trunk.reach >= TRUNK_MIN) {
      return true;
    }
    for (const m of trunk.members) {
      m.merged[end] = undefined;
    }
    return false;
  });
}

/** Once the ports are spread: every branch shares the lead's port, the junction sits `reach` out from it. */
function placeJunctions(trunks: Trunk[]): void {
  for (const trunk of trunks) {
    const { end, lead } = trunk;
    const port = portPoint(trunk.node.shape, trunk.node, trunk.side, lead.t[end]);
    trunk.junction = add(port, SIDE_NORMAL[trunk.side], trunk.reach);
    for (const m of trunk.members) {
      m.t[end] = lead.t[end];
    }
  }
}

type Geo = { kind: 'poly'; pts: Point[]; radius: number } | { kind: 'cubic'; segs: [Point, Point, Point, Point][] };

function buildEdge(it: Item, ctx: RouteCtx): LaidEdge {
  const { a, b, style } = it;
  let geo: Geo;
  let S: Point;
  let E: Point;
  if (a === b) {
    S = { x: a.x + a.w, y: a.y + a.h * 0.32 };
    E = { x: a.x + a.w * 0.68, y: a.y };
    geo = { kind: 'cubic', segs: [[S, add(S, { x: 52, y: 0 }), add(E, { x: 0, y: -52 }), E]] };
  } else {
    S = portPoint(a.shape, a, it.sides[0], it.t[0]);
    E = portPoint(b.shape, b, it.sides[1], it.t[1]);
    geo = routeBetween(it, ctx, it.merged[0]?.junction ?? S, it.merged[1]?.junction ?? E);
  }

  // labels go on the edge's own branch, not on a trunk it shares; the lead
  // of a trunk draws it, the other members only their branch
  const caption = it.e.props.caption;
  const branch = it.e.label || caption ? sample(geo) : undefined;
  const [tail, head] = it.merged;
  const trunkStart = tail?.lead === it;
  const trunkEnd = head?.lead === it;
  if (trunkStart) {
    attachTrunk(geo, 'start', S);
  }
  if (trunkEnd) {
    attachTrunk(geo, 'end', E);
  }
  const samples = branch && !trunkStart && !trunkEnd ? branch : sample(geo);

  // the label goes where it was dragged, else at a clear spot along the path
  let label: LaidEdge['label'];
  if (branch) {
    const fs = style.fontSize;
    const { mono } = ctx.theme;
    const lines = it.e.label ? it.e.label.split('\n') : [];
    const pw = lines.length
      ? Math.max(...lines.map((l) => richW(l, fs, style.fontWeight, mono, ctx.measure))) +
        (ctx.theme.edge.labelStroke ? 18 : 12)
      : 0;
    const lh = lineHeight(lines, fs);
    const ph = lines.length ? lines.length * lh + 6 : 0;
    const cs = fs * 0.88;
    const capLines = caption ? caption.split('\n') : [];
    const cw = capLines.length ? Math.max(...capLines.map((l) => richW(l, cs, 400, mono, ctx.measure))) + 8 : 0;
    const clh = lineHeight(capLines, cs);
    const chh = capLines.length * clh + (capLines.length ? 4 : 0);
    // box around the anchor before rotation: the pill is centred, the caption hangs below it
    const dx = Math.max(pw, cw) / 2;
    const dy0 = ph ? -ph / 2 : 0;
    const dy1 = (ph ? ph / 2 : 0) + chh;
    const rotate = it.e.props.rotate === 'true' || it.e.props.rotate === '';
    const boxAt = (p: Point): Box =>
      rotate
        ? { x: p.x + dy0, y: p.y - dx, w: dy1 - dy0, h: dx * 2 }
        : { x: p.x - dx, y: p.y + dy0, w: dx * 2, h: dy1 - dy0 };
    const anchor = it.labelOff ? add(pointAtHalf(branch), it.labelOff) : labelSpot(branch, boxAt, it, ctx);
    const box = boxAt(anchor);
    label = {
      text: it.e.label ?? '',
      caption,
      ...box,
      anchor,
      pill: { w: pw, h: ph },
      lineHeight: lh,
      captionLineHeight: clh,
      rotate,
    };
  }

  // arrow heads: trim the line so it ends at the base of the head
  const heads: LaidEdge['heads'] = [];
  const hl = headSize(style.width);
  const endDir = endDirection(geo, 'end');
  const startDir = endDirection(geo, 'start');
  if (it.headKind !== 'none' && (!head || trunkEnd)) {
    heads.push({ at: E, angle: Math.atan2(endDir.y, endDir.x), kind: it.headKind });
    trim(geo, 'end', trimFor(it.headKind, hl, style.width));
  }
  if (it.tailKind !== 'none' && (!tail || trunkStart)) {
    heads.push({ at: S, angle: Math.atan2(startDir.y, startDir.x), kind: it.tailKind });
    trim(geo, 'start', trimFor(it.tailKind, hl, style.width));
  }

  return {
    key: it.e.key,
    decl: it.e,
    d: pathData(geo),
    samples,
    start: S,
    end: E,
    sides: it.sides,
    via: it.via,
    manualVia: it.manualVia,
    label,
    heads,
    style,
  };
}

/** the line between two points that stand in for the ports: the ports themselves or trunk junctions */
function routeBetween(it: Item, ctx: RouteCtx, S: Point, E: Point): Geo {
  const { a, b, style } = it;
  const n0 = SIDE_NORMAL[it.sides[0]];
  const n1 = SIDE_NORMAL[it.sides[1]];
  if (ctx.channels?.has(it.e.key) && it.via.length >= 2) {
    // leave and enter level with the ports, so fanned ports do not jog into the channel
    const via = it.via.map((q) => ({ ...q }));
    via[0].y = S.y;
    via[via.length - 1].y = E.y;
    return { kind: 'poly', pts: orthoRoute(S, n0, E, n1, via, a, b, ctx.obstacles), radius: 10 };
  }
  if (style.curve === 'orthogonal') {
    return { kind: 'poly', pts: orthoRoute(S, n0, E, n1, it.via, a, b, ctx.obstacles), radius: 10 };
  }
  if (style.curve === 'straight') {
    return { kind: 'poly', pts: [S, ...it.via, E], radius: it.via.length ? 6 : 0 };
  }
  return { kind: 'cubic', segs: smoothRoute(S, n0, E, n1, it.via) };
}

/** Extend `geo` with a straight trunk from its start back to the port, or from its end on to it. */
function attachTrunk(geo: Geo, at: 'start' | 'end', port: Point): void {
  if (geo.kind === 'poly') {
    if (at === 'start') {
      geo.pts.unshift(port);
    } else {
      geo.pts.push(port);
    }
    return;
  }
  const [p, q] = at === 'start' ? [port, geo.segs[0][0]] : [geo.segs[geo.segs.length - 1][3], port];
  const d = sub(q, p);
  const seg: [Point, Point, Point, Point] = [p, add(p, d, 1 / 3), add(p, d, 2 / 3), q];
  if (at === 'start') {
    geo.segs.unshift(seg);
  } else {
    geo.segs.push(seg);
  }
}

const LABEL_TRIES = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74];

const hits = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (a: Box, b: Box) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;

/**
 * Where along the edge the label goes: the middle, unless that lands on a
 * node, a group header or straddles a group border; then the nearest clear spot.
 */
function labelSpot(samples: Point[], boxAt: (p: Point) => Box, it: Item, ctx: RouteCtx): Point {
  let best = pointAt(samples, 0.5);
  let bestCost = Infinity;
  for (const t of LABEL_TRIES) {
    const p = pointAt(samples, t);
    const b = boxAt(p);
    let cost = Math.abs(t - 0.5);
    for (const o of ctx.obstacles) {
      if (hits(b, o)) {
        cost += 4;
      }
    }
    for (const g of ctx.groups ?? []) {
      if (hits(b, g.header)) {
        cost += 3;
      } else if (hits(b, g.box) && !inside(b, g.box)) {
        cost += 2;
      }
    }
    if (cost < bestCost) {
      bestCost = cost;
      best = p;
    }
    if (cost < 1) {
      break;
    }
  }
  return best;
}

export const headSize = (w: number): number => 7 + w * 2;

function trimFor(kind: HeadKind, hl: number, w: number): number {
  const m = MARKER_KINDS.get(kind);
  if (!m) {
    return 0;
  }
  return typeof m.inset === 'function' ? m.inset(hl, w) : (m.inset ?? 0);
}

/** Unit direction the path travels at its start or end (pointing outwards at the end, inwards at the start reversed). */
function endDirection(g: Geo, which: 'start' | 'end'): Point {
  if (g.kind === 'poly') {
    const p = g.pts;
    if (which === 'end') {
      for (let i = p.length - 2; i >= 0; i--) {
        if (dist(p[i], p[p.length - 1]) > 0.5) {
          return norm(sub(p[p.length - 1], p[i]));
        }
      }
    } else {
      for (let i = 1; i < p.length; i++) {
        if (dist(p[i], p[0]) > 0.5) {
          return norm(sub(p[0], p[i]));
        }
      }
    }
    return { x: 1, y: 0 };
  }
  if (which === 'end') {
    const [p0, , c2, p1] = g.segs[g.segs.length - 1];
    return norm(sub(p1, dist(c2, p1) > 0.5 ? c2 : p0));
  }
  const [p0, c1, , p1] = g.segs[0];
  return norm(sub(p0, dist(c1, p0) > 0.5 ? c1 : p1));
}

function trim(g: Geo, which: 'start' | 'end', amount: number) {
  if (amount <= 0) {
    return;
  }
  if (g.kind === 'poly') {
    const p = g.pts;
    const [i, j] = which === 'end' ? [p.length - 1, p.length - 2] : [0, 1];
    const seg = dist(p[i], p[j]);
    if (seg < 0.5) {
      return;
    }
    p[i] = add(p[i], norm(sub(p[j], p[i])), Math.min(amount, seg * 0.9));
    return;
  }
  if (which === 'end') {
    const s = g.segs[g.segs.length - 1];
    const dir = norm(sub(dist(s[2], s[3]) > 0.5 ? s[2] : s[0], s[3]));
    s[3] = add(s[3], dir, amount);
    if (dist(s[2], s[3]) < amount) {
      s[2] = add(s[3], dir, amount);
    }
  } else {
    const s = g.segs[0];
    const dir = norm(sub(dist(s[1], s[0]) > 0.5 ? s[1] : s[3], s[0]));
    s[0] = add(s[0], dir, amount);
  }
}

function smoothRoute(S: Point, n0: Point, E: Point, n1: Point, via: Point[]): [Point, Point, Point, Point][] {
  if (!via.length) {
    const dd = dist(S, E);
    // facing away from each other? give the curve more room to turn
    const facing = n0.x * (E.x - S.x) + n0.y * (E.y - S.y) > 0;
    const k = Math.max(28, Math.min(facing ? 160 : 220, dd * (facing ? 0.42 : 0.6)));
    return [[S, add(S, n0, k), add(E, n1, k), E]];
  }
  const P = [S, ...via, E];
  const T: Point[] = P.map((_, i) => {
    if (i === 0) {
      return n0;
    }
    if (i === P.length - 1) {
      return { x: -n1.x, y: -n1.y };
    }
    return norm(sub(P[i + 1], P[i - 1]));
  });
  const segs: [Point, Point, Point, Point][] = [];
  for (let i = 0; i < P.length - 1; i++) {
    const l = dist(P[i], P[i + 1]);
    const k0 = i === 0 ? l * 0.45 : l / 3;
    const k1 = i === P.length - 2 ? l * 0.45 : l / 3;
    segs.push([P[i], add(P[i], T[i], k0), add(P[i + 1], T[i + 1], -k1), P[i + 1]]);
  }
  return segs;
}

// ---- orthogonal routing ------------------------------------------------------

const STUB = 18;

function orthoRoute(S: Point, n0: Point, E: Point, n1: Point, via: Point[], a: Box, b: Box, obstacles: Box[]): Point[] {
  const A = add(S, n0, STUB);
  const B = add(E, n1, STUB);
  const pts: Point[] = [S, A];
  let cur = A;
  let heading: 'h' | 'v' = n0.x !== 0 ? 'h' : 'v';
  for (const T of via) {
    if (Math.abs(T.x - cur.x) < 0.5 || Math.abs(T.y - cur.y) < 0.5) {
      pts.push(T);
    } else if (heading === 'h') {
      pts.push({ x: T.x, y: cur.y }, T);
      heading = 'v';
    } else {
      pts.push({ x: cur.x, y: T.y }, T);
      heading = 'h';
    }
    cur = T;
  }
  const xs = [(cur.x + B.x) / 2, Math.min(a.x, b.x) - 24, Math.max(a.x + a.w, b.x + b.w) + 24];
  const ys = [(cur.y + B.y) / 2, Math.min(a.y, b.y) - 24, Math.max(a.y + a.h, b.y + b.h) + 24];
  const candidates: Point[][] = [[{ x: B.x, y: cur.y }], [{ x: cur.x, y: B.y }]];
  for (const mx of xs) {
    candidates.push([
      { x: mx, y: cur.y },
      { x: mx, y: B.y },
    ]);
  }
  for (const my of ys) {
    candidates.push([
      { x: cur.x, y: my },
      { x: B.x, y: my },
    ]);
  }
  // every candidate stays inside the box around its points: only obstacles reaching into it can be hit
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const q of [...pts, ...candidates.flat(), B, E]) {
    x0 = Math.min(x0, q.x);
    y0 = Math.min(y0, q.y);
    x1 = Math.max(x1, q.x);
    y1 = Math.max(y1, q.y);
  }
  const near = obstacles.filter((o) => o.x < x1 && o.x + o.w > x0 && o.y < y1 && o.y + o.h > y0);
  let best: Point[] | null = null;
  let bestScore = Infinity;
  for (const c of candidates) {
    const full = simplify([...pts, ...c, B, E]);
    const s = scoreOrtho(full, near);
    if (s < bestScore) {
      bestScore = s;
      best = full;
    }
  }
  return best!;
}

function dedupe(p: Point[]): Point[] {
  const out: Point[] = [];
  for (const q of p) {
    if (!out.length || dist(out[out.length - 1], q) > 0.5) {
      out.push(q);
    }
  }
  return out;
}

function simplify(p: Point[]): Point[] {
  const d = dedupe(p);
  const out: Point[] = [];
  for (let i = 0; i < d.length; i++) {
    if (out.length >= 1 && i < d.length - 1) {
      const prev = out[out.length - 1];
      const next = d[i + 1];
      const v1 = norm(sub(d[i], prev));
      const v2 = norm(sub(next, d[i]));
      // drop straight-through points but keep reversals so they get penalised
      if (Math.abs(v1.x * v2.y - v1.y * v2.x) < 1e-6 && v1.x * v2.x + v1.y * v2.y > 0) {
        continue;
      }
    }
    out.push(d[i]);
  }
  return out;
}

function segHitsBox(p: Point, q: Point, b: Box): boolean {
  const m = 2;
  const x0 = b.x + m;
  const x1 = b.x + b.w - m;
  const y0 = b.y + m;
  const y1 = b.y + b.h - m;
  if (Math.abs(p.y - q.y) < 0.5) {
    if (p.y <= y0 || p.y >= y1) {
      return false;
    }
    return Math.max(p.x, q.x) > x0 && Math.min(p.x, q.x) < x1;
  }
  if (Math.abs(p.x - q.x) < 0.5) {
    if (p.x <= x0 || p.x >= x1) {
      return false;
    }
    return Math.max(p.y, q.y) > y0 && Math.min(p.y, q.y) < y1;
  }
  return false;
}

function scoreOrtho(p: Point[], obstacles: Box[]): number {
  let length = 0;
  let reversals = 0;
  let hits = 0;
  for (let i = 1; i < p.length; i++) {
    length += dist(p[i - 1], p[i]);
    if (i >= 2) {
      const v1 = norm(sub(p[i - 1], p[i - 2]));
      const v2 = norm(sub(p[i], p[i - 1]));
      if (v1.x * v2.x + v1.y * v2.y < -0.5) {
        reversals++;
      }
    }
    for (const o of obstacles) {
      if (segHitsBox(p[i - 1], p[i], o)) {
        hits++;
      }
    }
  }
  return length + (p.length - 2) * 18 + reversals * 600 + hits * 400;
}

// ---- geometry helpers --------------------------------------------------------

function sample(g: Geo): Point[] {
  if (g.kind === 'poly') {
    return g.pts.map((p) => ({ ...p }));
  }
  const out: Point[] = [];
  for (const [p0, c1, c2, p1] of g.segs) {
    for (let i = out.length ? 1 : 0; i <= 16; i++) {
      out.push(bezier(p0, c1, c2, p1, i / 16));
    }
  }
  return out;
}

function bezier(p0: Point, c1: Point, c2: Point, p1: Point, t: number): Point {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p1.x,
    y: u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p1.y,
  };
}

export function pointAtHalf(pts: Point[]): Point {
  return pointAt(pts, 0.5);
}

/** the point at fraction `t` of the polyline's length */
export function pointAt(pts: Point[], t: number): Point {
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += dist(pts[i - 1], pts[i]);
  }
  let half = total * t;
  for (let i = 1; i < pts.length; i++) {
    const l = dist(pts[i - 1], pts[i]);
    if (half <= l && l > 0) {
      const t = half / l;
      return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t };
    }
    half -= l;
  }
  return pts[0] ?? { x: 0, y: 0 };
}

function pathData(g: Geo): string {
  if (g.kind === 'cubic') {
    let s = `M${r2(g.segs[0][0].x)},${r2(g.segs[0][0].y)}`;
    for (const [, c1, c2, p1] of g.segs) {
      s += `C${r2(c1.x)},${r2(c1.y)} ${r2(c2.x)},${r2(c2.y)} ${r2(p1.x)},${r2(p1.y)}`;
    }
    return s;
  }
  const p = dedupe(g.pts);
  let s = `M${r2(p[0].x)},${r2(p[0].y)}`;
  for (let i = 1; i < p.length - 1; i++) {
    const prev = p[i - 1];
    const c = p[i];
    const next = p[i + 1];
    const r = Math.min(g.radius, dist(prev, c) / 2, dist(c, next) / 2);
    if (r < 0.5) {
      s += `L${r2(c.x)},${r2(c.y)}`;
      continue;
    }
    const a = add(c, norm(sub(prev, c)), r);
    const b = add(c, norm(sub(next, c)), r);
    s += `L${r2(a.x)},${r2(a.y)}Q${r2(c.x)},${r2(c.y)} ${r2(b.x)},${r2(b.y)}`;
  }
  const last = p[p.length - 1];
  return s + `L${r2(last.x)},${r2(last.y)}`;
}
