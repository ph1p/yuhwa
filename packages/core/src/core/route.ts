import type { Box, Diagram, Direction, HeadKind, LaidEdge, Point, Side } from './types.ts';
import { portPoint, SIDE_NORMAL } from './shapes.ts';
import { edgeFont, effectiveProps, inheritedProp, resolveEdgeStyle } from './style.ts';
import { lineHeight, richW } from './inline.ts';
import { MARKER_KINDS } from './extend.ts';
import { type EdgeEnd, type Geo, type Item, type RouteCtx } from './route/types.ts';
import { add, center, norm, pathData, pointAtHalf, sample, SIDES, sub } from './route/geometry.ts';
import { autoSide, avoidObstacles, OPPOSITE } from './route/sides.ts';
import { farEnd, groupTrunks, placeJunctions, sizeTrunks } from './route/trunks.ts';
import { endDirection, headSize, labelSpot, trim, trimFor } from './route/labels.ts';
import { orthoRoute, smoothRoute } from './route/paths.ts';
export { type EdgeEnd } from './route/types.ts';
export { OPPOSITE } from './route/sides.ts';
export { headSize } from './route/labels.ts';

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

export const headKind = (v: string | undefined, dflt: HeadKind): HeadKind =>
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
