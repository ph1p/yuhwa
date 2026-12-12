import type { Align, Diagram, Direction, LaidNode, LaidPanel, Layout, Point, Curve, Side } from './types.ts';
import { diagramTheme, themeColorNames, type ColorScheme, type Theme } from './theme.ts';
import { approxMeasure, type Measure } from './measure.ts';
import { normalizeShape, sizeForShape } from './shapes.ts';
import { edgeFont, effectiveProps, num, size, resolveNodeStyle, groupGap, groupPadding, groupPath } from './style.ts';
import { routeEdges, FORWARD, OPPOSITE, type EdgeEnd } from './route.ts';
import { cardBlock } from './card.ts';
import { lineHeight as linesHeight, richW, withSpanColors } from './inline.ts';
import { AFTER_LAYOUT } from './extend.ts';
import { collecting } from './guard.ts';
import { alignSets } from './align.ts';
import {
  GROUP_PAD,
  GROUP_HEADER,
  frameOf,
  commonDepth,
  type TextBlock,
  textBlock,
  isHorizontal,
  even,
} from './metrics.ts';
import {
  GRID,
  type GroupLayout,
  type VNode,
  enforceGroupBands,
  type RankEdge,
  checkPlacements,
  placements,
  alignRanks,
  alignOrder,
  alignInRank,
  breakCycles,
  assignRanks,
  orderLayers,
  pinnedOrder,
  isotonic,
} from './order.ts';
import { layoutGroups, extent, computeBounds, placePanels } from './bounds.ts';
import { wrapRows } from './layout/wrap.ts';
import { applyOverrides, keepGroupLayout } from './layout/pins.ts';
import { EMPTY_LANE, laneHead, lanesOf, layoutLanes, settleLaneDummies } from './layout/lanes.ts';

export interface LayoutOptions {
  measure?: Measure;
  /**
   * builds `measure` from the resolved theme (custom themes and the `font:`
   * setting applied), e.g. `(t) => canvasMeasure(t.font)`; `measure` wins
   */
  measureFor?: (theme: Theme) => Measure;
  /** override the theme named in the source */
  theme?: string;
  /** which side of a theme with a dark side to draw; light by default */
  scheme?: ColorScheme;
  /** Place automatically positioned node and panel centres on the editor grid. */
  alignToGrid?: boolean;
  /** Place automatic nodes on whole coordinates suitable for manual layout edits. */
  roundPositions?: boolean;
}

/**
 * Bends a layout routes long edges through, summed: each is a node to order.
 * Past it, the longest edges are drawn straight instead, so a few edges that
 * span hundreds of ranks cannot take minutes to lay out.
 */
const MAX_DUMMIES = 20_000;

/** the edges, longest first, that must skip their bends to keep within MAX_DUMMIES */
function longEdgesOverBudget(edges: RankEdge[], rank: Map<string, number>) {
  const span = (edge: RankEdge) => (edge.hidden ? 0 : Math.abs(rank.get(edge.to)! - rank.get(edge.from)!) - 1);
  let total = 0;
  for (const edge of edges) {
    total += Math.max(0, span(edge));
  }
  const out = new Set<number>();
  if (total <= MAX_DUMMIES) {
    return out;
  }
  const spans = edges
    .map((edge) => ({ idx: edge.idx, n: span(edge) }))
    .filter((entry) => entry.n > 0)
    .sort((left, right) => right.n - left.n);
  for (const entry of spans) {
    if (total <= MAX_DUMMIES) {
      break;
    }
    out.add(entry.idx);
    total -= entry.n;
  }
  return out;
}

/** place nodes, route edges and size panels; a plugin that throws becomes a diagnostic on `diagram` */
export function layout(diagram: Diagram, options: LayoutOptions = {}): Layout {
  return collecting(diagram.diagnostics, () =>
    withSpanColors(themeColorNames(diagram.themes), () => place(diagram, options)),
  );
}

function place(diagram: Diagram, options: LayoutOptions) {
  const theme = diagramTheme(diagram.settings, diagram.themes, options.theme ?? diagram.settings.theme, options.scheme);
  const measure = options.measure ?? options.measureFor?.(theme) ?? approxMeasure;
  const dir = (
    ['right', 'down', 'left', 'up'].includes(diagram.settings.direction) ? diagram.settings.direction : 'right'
  ) as Direction;
  const horiz = isHorizontal(dir);
  const gap = size(diagram.settings.gap, 36);
  const hasGroups = [...diagram.nodes.values()].some((node) => node.group);
  const baseRankGap = size(diagram.settings['rank-gap'], hasGroups ? 96 : 72);
  const defaultCurve = (
    ['smooth', 'orthogonal', 'straight'].includes(diagram.settings.curve) ? diagram.settings.curve : 'smooth'
  ) as Curve;
  const defaultShape = diagram.settings.shape;

  // ---- sizes & styles -------------------------------------------------------
  const nodes = new Map<string, LaidNode>();
  const blocks = new Map<string, TextBlock>();
  for (const node of diagram.nodes.values()) {
    const props = effectiveProps(diagram, node);
    const style = resolveNodeStyle(props, theme);
    const shape = normalizeShape(props.shape ?? defaultShape);
    const caps = props.caps !== undefined && props.caps !== 'false';
    const wrap = size(props['max-width'], size(diagram.settings.wrap, 0));
    const block = textBlock(
      node.label,
      props.sub,
      props.icon,
      style.fontSize,
      style.fontWeight,
      theme,
      measure,
      caps,
      wrap,
      style.mono,
    );
    let shapeSize: { w: number; h: number };
    if (node.body?.length || props.meta || props.frame) {
      block.card = cardBlock(
        {
          label: node.label,
          sub: props.sub,
          icon: props.icon,
          meta: props.meta,
          caps,
          italic: style.italic,
          body: node.body,
          mono: props.mono !== 'false',
          frameless: shape === 'plain',
          fontSize: style.fontSize,
          weight: style.fontWeight,
          frame: props.frame,
          bodySize: style.bodySize,
          bodyWeight: style.bodyWeight,
          lineHeight: style.lineHeight,
        },
        theme,
        measure,
      );
      shapeSize = { w: block.card.w, h: block.card.h };
    } else {
      shapeSize = sizeForShape(shape, block.w, block.h);
    }
    blocks.set(node.id, block);
    const override = diagram.layout.nodes[node.id];
    // even sizes keep centres (and so edge ports) on whole pixels
    const width = override?.w ?? even(size(props.width, shapeSize.w));
    const height = override?.h ?? even(size(props.height, shapeSize.h));
    nodes.set(node.id, { id: node.id, decl: node, shape, style, x: 0, y: 0, w: width, h: height, pinned: false });
  }

  // ---- ranking --------------------------------------------------------------
  const ids = [...nodes.keys()];
  const rankEdges: RankEdge[] = [];
  diagram.edges.forEach((edge, idx) => {
    if (edge.from === edge.to || !nodes.has(edge.from) || !nodes.has(edge.to)) {
      return;
    }
    if (edge.props.constraint === 'false') {
      return;
    }
    // `length: 3` keeps the ends at least 3 ranks apart
    const len = Math.max(1, Math.min(12, Math.round(num(edge.props.length, 1))));
    rankEdges.push({ from: edge.from, to: edge.to, idx, reversed: false, len });
  });
  // placement props: a hidden rank edge, or a shared rank plus a fixed order
  const placed = placements(diagram, nodes, dir);
  // first in the list, so a cycle with a real edge turns the real edge round
  rankEdges.unshift(...placed.edges);
  breakCycles(ids, rankEdges);
  const rank = assignRanks(ids, rankEdges);
  // `align` lines: one along the order axis lines up across ranks, one along
  // the rank axis (`align top` in a down diagram) needs its nodes in one rank.
  // A group's own members (`within`) keep their ranks and line up in each.
  const orderSides = horiz ? ['center', 'top', 'bottom'] : ['center', 'left', 'right'];
  const orderAligns: Align[] = [];
  const rankAligns: Align[] = [];
  for (const align of alignSets(diagram)) {
    (orderSides.includes(align.side) ? orderAligns : rankAligns).push(align);
  }
  // `rank: a, b, c` in the layout block: those nodes share a rank
  const sameRank = [
    ...(diagram.layout.ranks ?? []),
    ...placed.same,
    ...rankAligns.filter((align) => !align.within).map((align) => align.ids),
  ]
    .map((set) => set.filter((id) => nodes.has(id)))
    .filter((set) => set.length > 1);
  if (sameRank.length) {
    alignRanks(rank, rankEdges, sameRank);
  }
  // a node tied in only by constraint:false edges (a note, a legend) sits in
  // its partner's rank, next to it, instead of drifting to rank 0
  const ranked = new Set(rankEdges.flatMap((edge) => [edge.from, edge.to]));
  const attach = new Map<string, [string, number]>();
  for (const edge of diagram.edges) {
    if (edge.props.constraint !== 'false' || !nodes.has(edge.from) || !nodes.has(edge.to)) {
      continue;
    }
    for (const [loose, anchor] of [
      [edge.from, edge.to],
      [edge.to, edge.from],
    ]) {
      if (!ranked.has(loose) && ranked.has(anchor) && !attach.has(loose)) {
        attach.set(loose, [anchor, 1]);
        rank.set(loose, rank.get(anchor)!);
      }
    }
  }
  // `below: a` in a left-to-right diagram: same rank as a, right after it
  if (placed.order.size) {
    // the `rank` sets again, so pushing these along cannot split them
    alignRanks(rank, rankEdges, [...sameRank, ...[...placed.order].map(([id, [anchor]]) => [id, anchor])]);
    for (const [id, placement] of placed.order) {
      attach.set(id, placement);
    }
  }
  checkPlacements(diagram, placed, rank);
  // swimlanes: top-level groups as bands across the whole diagram
  const lanes = lanesOf(diagram, horiz, theme, measure);
  // groups that lay out as more than a frame around their members
  const own: Map<string, GroupLayout> = lanes?.groups ?? new Map();
  const spans = (group: string | undefined) => group !== undefined && own.get(group)?.spansAllRanks === true;

  // ---- virtual graph with dummies ------------------------------------------
  const vnodes = new Map<string, VNode>();
  for (const id of ids) {
    const node = nodes.get(id)!;
    vnodes.set(id, {
      id,
      real: true,
      path: groupPath(diagram, node.decl.group),
      oExt: horiz ? node.h : node.w,
      rExt: horiz ? node.w : node.h,
      rank: rank.get(id)!,
      pos: 0,
      u: 0,
    });
  }
  // an empty band still keeps its slot: a placeholder holds it open
  // built on the first band only: a graph without lanes skips it
  let filled: Set<string | undefined> | undefined;
  for (const group of own.keys()) {
    if (spans(group) && !(filled ??= new Set([...vnodes.values()].map((vnode) => vnode.path[0]))).has(group)) {
      const id = `\u0000lane:${group}`;
      vnodes.set(id, { id, real: false, path: [group], oExt: EMPTY_LANE, rExt: 0, rank: 0, pos: 0, u: 0 });
    }
  }
  const vedges: [string, string, number][] = []; // from, to, weight
  const chains = new Map<number, string[]>(); // edge idx -> dummy ids (source->target order of original edge)
  const direct = longEdgesOverBudget(rankEdges, rank);
  if (direct.size) {
    diagram.diagnostics.push({
      line: 0,
      message: `${direct.size} long edges are drawn straight: routing them around nodes would take more than ${MAX_DUMMIES} bends`,
      severity: 'warning',
      code: 'layout',
    });
  }
  // a long edge between two bands runs through its source band for the first half, then its target's
  const via = (common: string[], sourcePath: string[], targetPath: string[], step: number, steps: number) => {
    if (common.length) {
      return common;
    }
    const path = step * 2 <= steps ? sourcePath : targetPath;
    return spans(path[0]) ? [path[0]] : [];
  };
  for (const rankEdge of rankEdges) {
    const [source, target] = rankEdge.reversed ? [rankEdge.to, rankEdge.from] : [rankEdge.from, rankEdge.to];
    const sourceRank = rank.get(source)!;
    const targetRank = rank.get(target)!;
    // a placement edge draws nothing: no dummies, just a pull towards its anchor
    if (rankEdge.hidden) {
      vedges.push([source, target, 2]);
      continue;
    }
    if (targetRank - sourceRank <= 1 || direct.has(rankEdge.idx)) {
      vedges.push([source, target, 1]);
      continue;
    }
    const sourcePath = vnodes.get(source)!.path;
    const targetPath = vnodes.get(target)!.path;
    const common: string[] = [];
    for (let i = 0; i < Math.min(sourcePath.length, targetPath.length) && sourcePath[i] === targetPath[i]; i++) {
      common.push(sourcePath[i]);
    }
    let prev = source;
    const chain: string[] = [];
    for (let r = sourceRank + 1; r < targetRank; r++) {
      const id = `\u0000${rankEdge.idx}:${r}`;
      vnodes.set(id, {
        id,
        real: false,
        path: via(common, sourcePath, targetPath, r - sourceRank, targetRank - sourceRank),
        oExt: 6,
        rExt: 0,
        rank: r,
        pos: 0,
        u: 0,
      });
      vedges.push([prev, id, prev === source ? 1 : 2]);
      chain.push(id);
      prev = id;
    }
    vedges.push([prev, target, 1]);
    chains.set(rankEdge.idx, rankEdge.reversed ? chain.reverse() : chain);
  }

  // a loop, not Math.max(...): a spread of 100k+ nodes overflows the stack
  let maxRank = 0;
  for (const vnode of vnodes.values()) {
    maxRank = Math.max(maxRank, vnode.rank);
  }
  const layers: VNode[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (const vnode of vnodes.values()) {
    layers[vnode.rank].push(vnode);
  }

  const preds = new Map<string, [string, number][]>();
  const succs = new Map<string, [string, number][]>();
  for (const id of vnodes.keys()) {
    preds.set(id, []);
    succs.set(id, []);
  }
  for (const [from, to, weight] of vedges) {
    succs.get(from)!.push([to, weight]);
    preds.get(to)!.push([from, weight]);
  }

  orderLayers(layers, preds, succs, attach, pinnedOrder(own));

  // ---- order-axis coordinates ----------------------------------------------
  // each group's padding, and how much of it lies on each end of the order and rank axes
  const pads = new Map([...diagram.groups.keys()].map((group) => [group, groupPadding(diagram, group, GROUP_PAD)]));
  const gaps = new Map([...diagram.groups.keys()].map((group) => [group, groupGap(diagram, group, gap)]));
  // padding plus the header on its side (a lane's sits on the rank axis, outside the order axis)
  const padOn = (group: string, side: Side) => {
    const header = own.get(group)?.header;
    return pads.get(group)![side] + ((header?.side ?? 'top') === side ? (header?.size ?? GROUP_HEADER) : 0);
  };
  const inset = {
    // the order axis runs top to bottom in a horizontal diagram (header first), else left to right
    low: (group: string) => padOn(group, horiz ? 'top' : 'left'),
    high: (group: string) => padOn(group, horiz ? 'bottom' : 'right'),
    // rank 0 sits on the side the diagram flows from
    start: (group: string) => padOn(group, OPPOSITE[FORWARD[dir]]),
    end: (group: string) => padOn(group, FORWARD[dir]),
  };
  const sum = (groupIds: string[], insetOf: (group: string) => number) =>
    groupIds.reduce((total, group) => total + insetOf(group), 0);
  const sepOf = (before: VNode, after: VNode) => {
    const depth = commonDepth(before.path, after.path);
    const leave = before.path.slice(depth);
    const enter = after.path.slice(depth);
    const extra = sum(leave, inset.high) + sum(enter, inset.low) + (leave.length + enter.length > 0 ? 10 : 0);
    // the gap of the innermost group both sit in
    const base = depth ? gaps.get(before.path[depth - 1])! : gap;
    const spacing = !before.real && !after.real ? 14 : !before.real || !after.real ? base * 0.6 : base;
    return (before.oExt + after.oExt) / 2 + spacing + extra;
  };
  for (const layer of layers) {
    let position = 0;
    layer.forEach((vnode, i) => {
      if (i > 0) {
        position += sepOf(layer[i - 1], vnode);
      }
      vnode.pos = position;
    });
  }
  // center layers against each other before refinement
  const span = (layer: VNode[]) => (layer.length ? layer[layer.length - 1].pos - layer[0].pos : 0);
  const widest = Math.max(...layers.map(span));
  for (const layer of layers) {
    const offset = (widest - span(layer)) / 2;
    for (const vnode of layer) {
      vnode.pos += offset;
    }
  }
  // the order is fixed from here on: resolve neighbours and separations once
  const toNb = (entries: [string, number][]): [VNode, number][] =>
    entries.map(([id, weight]) => [vnodes.get(id)!, weight]);
  const predNb: [VNode, number][][] = [];
  const succNb: [VNode, number][][] = [];
  const bothNb: [VNode, number][][] = [];
  for (const vnode of vnodes.values()) {
    predNb[vnode.u] = toNb(preds.get(vnode.id)!);
    succNb[vnode.u] = toNb(succs.get(vnode.id)!);
    bothNb[vnode.u] = [...predNb[vnode.u], ...succNb[vnode.u]];
  }
  const layerSeps = layers.map((layer) => layer.slice(1).map((vnode, i) => sepOf(layer[i], vnode)));
  const reversed = layers.map((_, i) => layers.length - 1 - i);
  const forward = layers.map((_, i) => i);
  // pinned nodes keep their place while the rest follow their neighbours
  const sweep = (mode: 'down' | 'up' | 'both', pinned?: Set<VNode>) => {
    const neighbours = mode === 'down' ? predNb : mode === 'up' ? succNb : bothNb;
    for (const r of mode === 'up' ? reversed : forward) {
      const layer = layers[r];
      if (!layer.length) {
        continue;
      }
      const desired: number[] = [];
      const weights: number[] = [];
      for (const vnode of layer) {
        if (pinned?.has(vnode)) {
          desired.push(vnode.pos);
          weights.push(1000);
          continue;
        }
        let weightSum = 0;
        let weightedSum = 0;
        for (const [neighbour, weight] of neighbours[vnode.u]) {
          weightedSum += neighbour.pos * weight;
          weightSum += weight;
        }
        desired.push(weightSum ? weightedSum / weightSum : vnode.pos);
        weights.push(weightSum ? weightSum : 0.25);
      }
      const solved = isotonic(desired, weights, layerSeps[r]);
      layer.forEach((vnode, i) => (vnode.pos = solved[i]));
    }
  };
  for (let iter = 0; iter < 12; iter++) {
    sweep(iter % 2 === 0 ? 'down' : 'up');
  }
  // aligned nodes are lined up once the order has settled, then held while
  // the last sweeps pull everything else around them
  const aligned = alignOrder(orderAligns, vnodes);
  for (let iter = 0; iter < 4; iter++) {
    sweep('both', aligned);
  }

  const bands = enforceGroupBands(layers, inset, gap, sepOf, own);
  if (bands.size) {
    settleLaneDummies(layers, bands, sepOf, inset, (vnode) => bothNb[vnode.u]);
  }

  // ---- rank-axis coordinates -----------------------------------------------
  const thick = layers.map((layer) => Math.max(0, ...layer.filter((vnode) => vnode.real).map((vnode) => vnode.rExt)));
  const labelRoom = new Array(layers.length).fill(0);
  diagram.edges.forEach((edge) => {
    if (!edge.label || !rank.has(edge.from) || !rank.has(edge.to)) {
      return;
    }
    const labelRank = Math.min(rank.get(edge.from)!, rank.get(edge.to)!);
    if (Math.abs(rank.get(edge.from)! - rank.get(edge.to)!) !== 1) {
      return;
    }
    const font = edgeFont(effectiveProps(diagram, edge), theme);
    const lines = edge.label.split('\n');
    const room = horiz
      ? Math.max(...lines.map((line) => richW(line, font.size, font.weight, font.mono, measure))) + 16
      : lines.length * linesHeight(lines, font.size) + 10;
    labelRoom[labelRank] = Math.max(labelRoom[labelRank], room);
  });
  // frames that close after rank r and open before it, so a padded group still fits between ranks
  const rankSpan = new Map<string, [number, number]>();
  for (const vnode of vnodes.values()) {
    for (const group of vnode.path) {
      const spanned = rankSpan.get(group);
      rankSpan.set(
        group,
        spanned ? [Math.min(spanned[0], vnode.rank), Math.max(spanned[1], vnode.rank)] : [vnode.rank, vnode.rank],
      );
    }
  }
  const closing = new Array(layers.length).fill(0);
  const opening = new Array(layers.length).fill(0);
  for (const vnode of vnodes.values()) {
    // bands over every rank never close or open between two
    const ends = sum(
      vnode.path.filter((group) => !spans(group) && rankSpan.get(group)![1] === vnode.rank),
      inset.end,
    );
    const starts = sum(
      vnode.path.filter((group) => !spans(group) && rankSpan.get(group)![0] === vnode.rank),
      inset.start,
    );
    closing[vnode.rank] = Math.max(closing[vnode.rank], ends);
    opening[vnode.rank] = Math.max(opening[vnode.rank], starts);
  }
  // the space after rank r: a group's `gap` sets it where only that group's
  // own edges cross (an arrow keeps 20px); any other edge keeps the rank gap
  const crossing: number[] = new Array(layers.length).fill(-1);
  const anyEdge: boolean[] = new Array(layers.length).fill(false);
  const ownGap = new Map([...diagram.groups.keys()].map((group) => [group, groupGap(diagram, group, NaN)]));
  for (const edge of diagram.edges) {
    const [fromRank, toRank] = [rank.get(edge.from), rank.get(edge.to)];
    if (fromRank === undefined || toRank === undefined || fromRank === toRank) {
      continue;
    }
    const fromPath = vnodes.get(edge.from)!.path;
    const depth = commonDepth(fromPath, vnodes.get(edge.to)!.path);
    const groupOwnGap = depth ? ownGap.get(fromPath[depth - 1])! : NaN;
    const want = Number.isNaN(groupOwnGap) ? baseRankGap : Math.max(groupOwnGap, 20);
    for (let r = Math.min(fromRank, toRank); r < Math.max(fromRank, toRank); r++) {
      crossing[r] = Math.max(crossing[r], want);
      anyEdge[r] ||= Number.isNaN(groupOwnGap);
    }
  }
  const rankPos: number[] = [];
  let acc = 0;
  for (let r = 0; r < layers.length; r++) {
    rankPos.push(acc + thick[r] / 2);
    const walls = r + 1 < layers.length ? closing[r] + opening[r + 1] : 0;
    const frames = walls ? walls + 24 : 0;
    const ownOnly = crossing[r] >= 0 && !anyEdge[r];
    const base = crossing[r] < 0 ? baseRankGap : crossing[r];
    acc += thick[r] + Math.max(base, labelRoom[r] + (ownOnly ? 20 : 44), frames);
  }

  // ---- map to x/y ------------------------------------------------------------
  const toXY = (rankC: number, orderC: number): Point => {
    switch (dir) {
      case 'right':
        return { x: rankC, y: orderC };
      case 'left':
        return { x: -rankC, y: orderC };
      case 'down':
        return { x: orderC, y: rankC };
      case 'up':
        return { x: orderC, y: -rankC };
    }
  };
  for (const vnode of vnodes.values()) {
    if (!vnode.real) {
      continue;
    }
    const node = nodes.get(vnode.id)!;
    const point = toXY(rankPos[vnode.rank], vnode.pos);
    node.x = point.x - node.w / 2;
    node.y = point.y - node.h / 2;
  }
  alignInRank(rankAligns, nodes, rank);
  const dummyPts = new Map<number, Point[]>();
  for (const [idx, chain] of chains) {
    dummyPts.set(
      idx,
      chain.map((id) => {
        const vnode = vnodes.get(id)!;
        return toXY(rankPos[vnode.rank], vnode.pos);
      }),
    );
  }

  // normalise so the auto layout starts near the origin
  const frames = new Map([...nodes.values()].map((node) => [node.id, frameOf(vnodes.get(node.id)!.path, padOn)]));
  // where the order axis ends up once normalised, for the lane bands
  let orderShift = 0;
  let minX = Infinity;
  let minY = Infinity;
  for (const node of nodes.values()) {
    minX = Math.min(minX, node.x - frames.get(node.id)!.left);
    minY = Math.min(minY, node.y - frames.get(node.id)!.top);
  }
  if (nodes.size) {
    const shiftX = -minX;
    const shiftY = -minY;
    orderShift = horiz ? shiftY : shiftX;
    for (const node of nodes.values()) {
      node.x = Math.round(node.x + shiftX);
      node.y = Math.round(node.y + shiftY);
    }
    for (const points of dummyPts.values()) {
      for (const point of points) {
        point.x = Math.round(point.x + shiftX);
        point.y = Math.round(point.y + shiftY);
      }
    }
  }

  // ---- max-width: wrap the ranks into rows -----------------------------------
  const maxW = size(diagram.settings['max-width'], 0);
  const channels = new Set<string>();
  // pinned nodes keep their place, so wrapping the rest around them would only tangle the edges
  const pins = [...nodes.keys()].some((id) => diagram.layout.nodes[id]?.x !== undefined);
  // bands over every rank cannot wrap
  const spanning = [...own.keys()].some(spans);
  if (maxW > 0 && horiz && nodes.size && !pins && !spanning) {
    const dummyRank = new Map<number, number[]>();
    for (const [idx, chain] of chains) {
      dummyRank.set(
        idx,
        chain.map((id) => vnodes.get(id)!.rank),
      );
    }
    wrapRows(diagram, nodes, rank, dummyPts, dummyRank, channels, { maxW, dir, rankGap: baseRankGap, frames });
  }

  // ---- manual overrides ----------------------------------------------------
  applyOverrides(diagram, nodes, horiz, gap);
  const anyPinned = [...nodes.values()].some((node) => node.pinned);
  if (anyPinned) {
    keepGroupLayout(diagram, nodes, rank, horiz, orderAligns, rankAligns);
  }

  if (options.alignToGrid || options.roundPositions) {
    for (const node of nodes.values()) {
      if (options.alignToGrid && !node.pinned) {
        node.x = Math.round((node.x + node.w / 2) / GRID) * GRID - node.w / 2;
        node.y = Math.round((node.y + node.h / 2) / GRID) * GRID - node.h / 2;
      }
      if (options.roundPositions) {
        const pin = node.pinned ? diagram.layout.nodes[node.id] : undefined;
        if (node.x !== pin?.x) {
          node.x = Math.round(node.x);
        }
        if (node.y !== pin?.y) {
          node.y = Math.round(node.y);
        }
      }
    }
  }

  // ---- groups ---------------------------------------------------------------
  // a band over every rank is laid out from its band, not as a frame round its members
  let groups = layoutGroups(diagram, nodes, theme, measure, spans);
  if (lanes) {
    // pinned nodes break the bands, so lanes then wrap their members alone
    const at = new Map<string, [number, number]>();
    for (const [group, [lo, hi]] of anyPinned ? [] : bands) {
      at.set(group, [lo + orderShift, hi + orderShift]);
    }
    groups = [...layoutLanes(diagram, lanes, nodes, groups, at, pads, theme), ...groups];
  }

  // ---- edges ---------------------------------------------------------------
  const dummyVia = new Map<string, Point[]>();
  if (!anyPinned) {
    diagram.edges.forEach((edge, idx) => dummyPts.has(idx) && dummyVia.set(edge.key, dummyPts.get(idx)!));
  }
  const edges = routeEdges(diagram, nodes, {
    theme,
    measure,
    direction: dir,
    defaultCurve,
    dummyVia,
    channels: anyPinned ? undefined : channels,
    obstacles: [...nodes.values()],
    groups: groups.map((group) => ({
      box: group,
      header: group.lane
        ? laneHead(group)
        : { x: group.x, y: group.y, w: group.w, h: (group.header ?? GROUP_HEADER) + GROUP_PAD / 2 },
    })),
  });

  // ---- edges to and from panels: routed once the panels have their place ---
  const linkPanels = (panels: LaidPanel[]) => {
    if (!panels.length) {
      return [];
    }
    const linked = diagram.edges.filter((edge) => !nodes.has(edge.from) || !nodes.has(edge.to));
    if (!linked.length) {
      return [];
    }
    const ends = new Map<string, EdgeEnd>(nodes);
    for (const panel of panels) {
      ends.set(panel.decl.id, { ...panel.box, id: panel.decl.id, shape: 'box' });
    }
    return routeEdges({ ...diagram, edges: linked }, ends, {
      theme,
      measure,
      direction: dir,
      defaultCurve,
      dummyVia: new Map(),
      obstacles: [...ends.values()],
    });
  };

  // ---- bounds --------------------------------------------------------------
  const graph = extent(nodes, groups, edges, []);
  const panels = placePanels(diagram, theme, measure, graph, options.alignToGrid ? GRID : 0);
  edges.push(...linkPanels(panels));
  const { bounds, decor } = computeBounds(extent(nodes, groups, edges, panels), diagram, theme, measure);
  const laid: Layout = { nodes, groups, edges, bounds, direction: dir, theme, blocks, decor, panels };
  for (const hook of AFTER_LAYOUT) {
    hook(laid, diagram);
  }
  return laid;
}
