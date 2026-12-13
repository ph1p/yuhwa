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
export const FORWARD: Record<Direction, Side> = { right: 'right', down: 'bottom', left: 'left', up: 'top' };

/** whether `to` lies wholly past `from` in the layout direction */
function ahead(from: Box, to: Box, dir: Direction) {
  if (dir === 'right') {
    return to.x >= from.x + from.w;
  }
  if (dir === 'left') {
    return to.x + to.w <= from.x;
  }
  if (dir === 'down') {
    return to.y >= from.y + from.h;
  }
  return to.y + to.h <= from.y;
}

export const headKind = (value: string | undefined, fallback: HeadKind): HeadKind =>
  value && (value === 'none' || MARKER_KINDS.has(value)) ? (value as HeadKind) : fallback;

export function routeEdges(diagram: Diagram, nodes: Map<string, EdgeEnd>, ctx: RouteCtx): LaidEdge[] {
  const items: Item[] = [];
  // parallel edges (same pair of nodes, either way round) fan out around the
  // straight line, so their lines and labels do not sit on top of each other
  const pairKey = (first: string, second: string) =>
    first < second ? `${first}\u0000${second}` : `${second}\u0000${first}`;
  const bundles = new Map<string, string[]>();
  for (const edge of diagram.edges) {
    if (edge.from === edge.to || diagram.layout.edges[edge.key]?.via?.length || ctx.dummyVia.get(edge.key)?.length) {
      continue;
    }
    const key = pairKey(edge.from, edge.to);
    const bundle = bundles.get(key);
    if (bundle) {
      bundle.push(edge.key);
    } else {
      bundles.set(key, [edge.key]);
    }
  }
  const fanGap = ctx.theme.fontSize * 2.1;
  const edgeByKey = new Map(diagram.edges.map((edge) => [edge.key, edge]));
  const laneOffsets = new Map<string[], Map<string, number>>();
  // a node's `merge` wins over its groups', the innermost group over the setting
  const mergeOf = new Map<string, [boolean, boolean]>();
  const nodeMerge = (id: string): [boolean, boolean] => {
    let ends = mergeOf.get(id);
    if (!ends) {
      const node = diagram.nodes.get(id);
      const value = (node && inheritedProp(diagram, node, 'merge')) ?? diagram.settings.merge ?? 'none';
      ends = MERGE_ENDS[value] ?? MERGE_ENDS.none;
      mergeOf.set(id, ends);
    }
    return ends;
  };
  for (const edge of diagram.edges) {
    const source = nodes.get(edge.from);
    const target = nodes.get(edge.to);
    if (!source || !target) {
      continue;
    }
    const props = effectiveProps(diagram, edge);
    const style = resolveEdgeStyle(diagram, edge, props, ctx.theme, ctx.defaultCurve);
    const saved = diagram.layout.edges[edge.key];
    const manualVia = !!saved?.via?.length;
    const via = (saved?.via?.length ? saved.via : (ctx.dummyVia.get(edge.key) ?? [])).map((point) => ({ ...point }));
    const bundle = source !== target && !via.length ? bundles.get(pairKey(edge.from, edge.to)) : undefined;
    if (bundle && bundle.length > 1) {
      // perpendicular of the canonical direction, so a->b and b->a fan the same way
      const [lo, hi] = edge.from < edge.to ? [source, target] : [target, source];
      const dir = norm(sub(center(hi), center(lo)));
      // lane offsets once per bundle: recomputing them per edge is cubic in parallel edges
      let offsets = laneOffsets.get(bundle);
      if (!offsets) {
        // each edge takes a lane as wide as its label across the fan direction
        const lanes = bundle.map((key) => {
          const laneEdge = edgeByKey.get(key);
          const font = laneEdge?.label ? edgeFont(effectiveProps(diagram, laneEdge), ctx.theme) : undefined;
          const labelWidth = font
            ? Math.max(
                ...laneEdge!
                  .label!.split('\n')
                  .map((line) => richW(line, font.size, font.weight, font.mono, ctx.measure)),
              ) + 18
            : 0;
          return Math.max(fanGap, Math.abs(dir.y) * labelWidth + Math.abs(dir.x) * fanGap + 6);
        });
        const total = lanes.reduce((sum, lane) => sum + lane, 0);
        offsets = new Map();
        let run = 0;
        for (let i = 0; i < bundle.length; i++) {
          offsets.set(bundle[i], run + lanes[i] / 2 - total / 2);
          run += lanes[i];
        }
        laneOffsets.set(bundle, offsets);
      }
      const offset = offsets.get(edge.key)!;
      const sourceCenter = center(source);
      const targetCenter = center(target);
      if (offset) {
        via.push(
          add(
            { x: (sourceCenter.x + targetCenter.x) / 2, y: (sourceCenter.y + targetCenter.y) / 2 },
            { x: -dir.y, y: dir.x },
            offset,
          ),
        );
      }
    }
    const wantFrom = saved?.ports?.[0] ?? props.exit;
    const wantTo = saved?.ports?.[1] ?? props.enter;
    const fixedFrom = (SIDES as string[]).includes(wantFrom) ? (wantFrom as Side) : null;
    const fixedTo = (SIDES as string[]).includes(wantTo) ? (wantTo as Side) : null;
    let fromSide = fixedFrom ?? autoSide(source, via[0] ?? center(target), via.length ? null : target, ctx.direction);
    let toSide =
      fixedTo ?? autoSide(target, via[via.length - 1] ?? center(source), via.length ? null : source, ctx.direction);
    if (!via.length && source !== target && (!fixedFrom || !fixedTo)) {
      [fromSide, toSide] = avoidObstacles(source, target, fromSide, toSide, !fixedFrom, !fixedTo, ctx.obstacles);
    }
    // a laned or hand-routed edge keeps its own line
    const mergeable: [boolean, boolean] =
      source === target || manualVia || (bundle?.length ?? 0) > 1
        ? [false, false]
        : props.merge
          ? (MERGE_ENDS[props.merge] ?? MERGE_ENDS.none)
          : [nodeMerge(edge.from)[0], nodeMerge(edge.to)[1]];
    // merging ends leave and enter along the flow, so a whole fan meets on one side
    if (ahead(source, target, ctx.direction)) {
      fromSide = mergeable[0] && !fixedFrom ? FORWARD[ctx.direction] : fromSide;
      toSide = mergeable[1] && !fixedTo ? OPPOSITE[FORWARD[ctx.direction]] : toSide;
    }
    items.push({
      e: edge,
      a: source,
      b: target,
      via,
      manualVia,
      sides: source === target ? ['right', 'top'] : [fromSide, toSide],
      t: [0, 0],
      style,
      headKind: edge.endHead || props.head ? headKind(props.head, 'arrow') : 'none',
      tailKind: edge.startHead || props.tail ? headKind(props.tail, 'arrow') : 'none',
      labelOff: saved?.label,
      mergeable,
      merged: [undefined, undefined],
    });
  }
  const trunks = sizeTrunks(groupTrunks(items));

  // spread endpoints that share a side of the same node; a trunk takes one
  // slot, placed by where its branches go on average
  const slots = new Map<string, { side: Side; list: { it: Item; end: 0 | 1; other: Point }[] }>();
  const addSlot = (it: Item, end: 0 | 1, node: EdgeEnd, side: Side, members: Item[]) => {
    const others = members.map((member) => farEnd(member, end));
    const other = {
      x: others.reduce((sum, point) => sum + point.x, 0) / others.length,
      y: others.reduce((sum, point) => sum + point.y, 0) / others.length,
    };
    const key = `${node.id}\u0000${side}`;
    const slot = slots.get(key) ?? { side, list: [] };
    slots.set(key, slot);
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
  for (const trunk of trunks) {
    addSlot(trunk.lead, trunk.end, trunk.node, trunk.side, trunk.members);
  }
  const order = new Map(items.map((it, i) => [it, i]));
  for (const { side, list } of slots.values()) {
    const horizSide = side === 'top' || side === 'bottom';
    list.sort(
      (left, right) =>
        (horizSide ? left.other.x - right.other.x : left.other.y - right.other.y) ||
        order.get(left.it)! - order.get(right.it)!,
    );
    const count = list.length;
    list.forEach((slot, index) => (slot.it.t[slot.end] = count === 1 ? 0 : ((index + 1) / (count + 1)) * 2 - 1));
  }
  placeJunctions(trunks);

  return items.map((it) => buildEdge(it, ctx));
}

function buildEdge(it: Item, ctx: RouteCtx): LaidEdge {
  const { a: source, b: target, style } = it;
  let geo: Geo;
  let startPoint: Point;
  let endPoint: Point;
  if (source === target) {
    startPoint = { x: source.x + source.w, y: source.y + source.h * 0.32 };
    endPoint = { x: source.x + source.w * 0.68, y: source.y };
    geo = {
      kind: 'cubic',
      segs: [[startPoint, add(startPoint, { x: 52, y: 0 }), add(endPoint, { x: 0, y: -52 }), endPoint]],
    };
  } else {
    startPoint = portPoint(source.shape, source, it.sides[0], it.t[0]);
    endPoint = portPoint(target.shape, target, it.sides[1], it.t[1]);
    geo = routeBetween(it, ctx, it.merged[0]?.junction ?? startPoint, it.merged[1]?.junction ?? endPoint);
  }

  // labels go on the edge's own branch, not on a trunk it shares; the lead
  // of a trunk draws it, the other members only their branch
  const caption = it.e.props.caption;
  const branch = it.e.label || caption ? sample(geo) : undefined;
  const [tail, head] = it.merged;
  const trunkStart = tail?.lead === it;
  const trunkEnd = head?.lead === it;
  if (trunkStart) {
    attachTrunk(geo, 'start', startPoint);
  }
  if (trunkEnd) {
    attachTrunk(geo, 'end', endPoint);
  }
  const samples = branch && !trunkStart && !trunkEnd ? branch : sample(geo);

  // the label goes where it was dragged, else at a clear spot along the path
  let label: LaidEdge['label'];
  if (branch) {
    const fontSize = style.fontSize;
    const { mono } = ctx.theme;
    const lines = it.e.label ? it.e.label.split('\n') : [];
    const pillWidth = lines.length
      ? Math.max(...lines.map((line) => richW(line, fontSize, style.fontWeight, mono, ctx.measure))) +
        (ctx.theme.edge.labelStroke ? 18 : 12)
      : 0;
    const labelLineHeight = lineHeight(lines, fontSize);
    const pillHeight = lines.length ? lines.length * labelLineHeight + 6 : 0;
    const captionSize = fontSize * 0.88;
    const capLines = caption ? caption.split('\n') : [];
    const captionWidth = capLines.length
      ? Math.max(...capLines.map((line) => richW(line, captionSize, 400, mono, ctx.measure))) + 8
      : 0;
    const captionLineHeight = lineHeight(capLines, captionSize);
    const captionHeight = capLines.length * captionLineHeight + (capLines.length ? 4 : 0);
    // box around the anchor before rotation: the pill is centred, the caption hangs below it
    const halfWidth = Math.max(pillWidth, captionWidth) / 2;
    const top = pillHeight ? -pillHeight / 2 : 0;
    const bottom = (pillHeight ? pillHeight / 2 : 0) + captionHeight;
    const rotate = it.e.props.rotate === 'true' || it.e.props.rotate === '';
    const boxAt = (point: Point): Box =>
      rotate
        ? { x: point.x + top, y: point.y - halfWidth, w: bottom - top, h: halfWidth * 2 }
        : { x: point.x - halfWidth, y: point.y + top, w: halfWidth * 2, h: bottom - top };
    const anchor = it.labelOff ? add(pointAtHalf(branch), it.labelOff) : labelSpot(branch, boxAt, ctx);
    const box = boxAt(anchor);
    label = {
      text: it.e.label ?? '',
      caption,
      ...box,
      anchor,
      pill: { w: pillWidth, h: pillHeight },
      lineHeight: labelLineHeight,
      captionLineHeight,
      rotate,
    };
  }

  // arrow heads: trim the line so it ends at the base of the head
  const heads: LaidEdge['heads'] = [];
  const headLength = headSize(style.width);
  const endDir = endDirection(geo, 'end');
  const startDir = endDirection(geo, 'start');
  if (it.headKind !== 'none' && (!head || trunkEnd)) {
    heads.push({ at: endPoint, angle: Math.atan2(endDir.y, endDir.x), kind: it.headKind });
    trim(geo, 'end', trimFor(it.headKind, headLength, style.width));
  }
  if (it.tailKind !== 'none' && (!tail || trunkStart)) {
    heads.push({ at: startPoint, angle: Math.atan2(startDir.y, startDir.x), kind: it.tailKind });
    trim(geo, 'start', trimFor(it.tailKind, headLength, style.width));
  }

  return {
    key: it.e.key,
    decl: it.e,
    d: pathData(geo),
    samples,
    start: startPoint,
    end: endPoint,
    sides: it.sides,
    via: it.via,
    manualVia: it.manualVia,
    label,
    heads,
    style,
  };
}

/** the line between two points that stand in for the ports: the ports themselves or trunk junctions */
function routeBetween(it: Item, ctx: RouteCtx, startPoint: Point, endPoint: Point): Geo {
  const { a: source, b: target, style } = it;
  const startNormal = SIDE_NORMAL[it.sides[0]];
  const endNormal = SIDE_NORMAL[it.sides[1]];
  if (ctx.channels?.has(it.e.key) && it.via.length >= 2) {
    // leave and enter level with the ports, so fanned ports do not jog into the channel
    const via = it.via.map((point) => ({ ...point }));
    via[0].y = startPoint.y;
    via[via.length - 1].y = endPoint.y;
    return {
      kind: 'poly',
      pts: orthoRoute(startPoint, startNormal, endPoint, endNormal, via, source, target, ctx.obstacles),
      radius: 10,
    };
  }
  if (style.curve === 'orthogonal') {
    return {
      kind: 'poly',
      pts: orthoRoute(startPoint, startNormal, endPoint, endNormal, it.via, source, target, ctx.obstacles),
      radius: 10,
    };
  }
  if (style.curve === 'straight') {
    return { kind: 'poly', pts: [startPoint, ...it.via, endPoint], radius: it.via.length ? 6 : 0 };
  }
  return { kind: 'cubic', segs: smoothRoute(startPoint, startNormal, endPoint, endNormal, it.via) };
}

/** Extend `geo` with a straight trunk from its start back to the port, or from its end on to it. */
function attachTrunk(geo: Geo, at: 'start' | 'end', port: Point) {
  if (geo.kind === 'poly') {
    if (at === 'start') {
      geo.pts.unshift(port);
    } else {
      geo.pts.push(port);
    }
    return;
  }
  const [from, to] = at === 'start' ? [port, geo.segs[0][0]] : [geo.segs[geo.segs.length - 1][3], port];
  const delta = sub(to, from);
  const seg: [Point, Point, Point, Point] = [from, add(from, delta, 1 / 3), add(from, delta, 2 / 3), to];
  if (at === 'start') {
    geo.segs.unshift(seg);
  } else {
    geo.segs.push(seg);
  }
}
