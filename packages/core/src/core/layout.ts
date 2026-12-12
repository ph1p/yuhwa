import type { Diagram, Direction, LaidPanel, Layout, Point, Curve, Side } from './types.ts';
import { diagramTheme, themeColorNames, type ColorScheme, type Theme } from './theme.ts';
import { approxMeasure, type Measure } from './measure.ts';
import { size, groupGap, groupPadding } from './style.ts';
import { routeEdges, FORWARD, OPPOSITE, type EdgeEnd } from './route.ts';
import { withSpanColors } from './inline.ts';
import { AFTER_LAYOUT } from './extend.ts';
import { collecting } from './guard.ts';
import { GROUP_PAD, GROUP_HEADER, frameOf, commonDepth, isHorizontal } from './metrics.ts';
import {
  GRID,
  type GroupLayout,
  type VNode,
  enforceGroupBands,
  alignOrder,
  alignInRank,
  orderLayers,
  pinnedOrder,
  isotonic,
} from './order.ts';
import { layoutGroups, extent, computeBounds, placePanels } from './bounds.ts';
import { wrapRows } from './layout/wrap.ts';
import { sizeNodes } from './layout/sizes.ts';
import { rankNodes } from './layout/ranking.ts';
import { buildVirtualGraph } from './layout/virtual.ts';
import { rankCentres, sumInsets } from './layout/rankaxis.ts';
import { applyOverrides, keepGroupLayout } from './layout/pins.ts';
import { laneHead, lanesOf, layoutLanes, settleLaneDummies } from './layout/lanes.ts';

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

  const { nodes, blocks } = sizeNodes(diagram, theme, measure);

  const { rankEdges, rank, orderAligns, rankAligns, attach } = rankNodes(diagram, nodes, dir);
  // swimlanes: top-level groups as bands across the whole diagram
  const lanes = lanesOf(diagram, horiz, theme, measure);
  // groups that lay out as more than a frame around their members
  const own: Map<string, GroupLayout> = lanes?.groups ?? new Map();
  const spans = (group: string | undefined) => group !== undefined && own.get(group)?.spansAllRanks === true;

  const { vnodes, chains, layers, preds, succs } = buildVirtualGraph(diagram, nodes, rank, rankEdges, own, horiz);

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
  const sepOf = (before: VNode, after: VNode) => {
    const depth = commonDepth(before.path, after.path);
    const leave = before.path.slice(depth);
    const enter = after.path.slice(depth);
    const extra =
      sumInsets(leave, inset.high) + sumInsets(enter, inset.low) + (leave.length + enter.length > 0 ? 10 : 0);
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
  const withNodes = (entries: [string, number][]): [VNode, number][] =>
    entries.map(([id, weight]) => [vnodes.get(id)!, weight]);
  const predNeighbours: [VNode, number][][] = [];
  const succNeighbours: [VNode, number][][] = [];
  const bothNeighbours: [VNode, number][][] = [];
  for (const vnode of vnodes.values()) {
    predNeighbours[vnode.u] = withNodes(preds.get(vnode.id)!);
    succNeighbours[vnode.u] = withNodes(succs.get(vnode.id)!);
    bothNeighbours[vnode.u] = [...predNeighbours[vnode.u], ...succNeighbours[vnode.u]];
  }
  const layerSeps = layers.map((layer) => layer.slice(1).map((vnode, i) => sepOf(layer[i], vnode)));
  const reversed = layers.map((_, i) => layers.length - 1 - i);
  const forward = layers.map((_, i) => i);
  // pinned nodes keep their place while the rest follow their neighbours
  const sweep = (mode: 'down' | 'up' | 'both', pinned?: Set<VNode>) => {
    const neighbours = mode === 'down' ? predNeighbours : mode === 'up' ? succNeighbours : bothNeighbours;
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
    settleLaneDummies(layers, bands, sepOf, inset, (vnode) => bothNeighbours[vnode.u]);
  }

  // ---- rank-axis coordinates -----------------------------------------------
  const rankPos = rankCentres(diagram, theme, measure, horiz, layers, vnodes, rank, spans, inset, baseRankGap);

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
  const dummyPoints = new Map<number, Point[]>();
  for (const [idx, chain] of chains) {
    dummyPoints.set(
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
    for (const points of dummyPoints.values()) {
      for (const point of points) {
        point.x = Math.round(point.x + shiftX);
        point.y = Math.round(point.y + shiftY);
      }
    }
  }

  // ---- max-width: wrap the ranks into rows -----------------------------------
  const maxWidth = size(diagram.settings['max-width'], 0);
  const channels = new Set<string>();
  // pinned nodes keep their place, so wrapping the rest around them would only tangle the edges
  const pins = [...nodes.keys()].some((id) => diagram.layout.nodes[id]?.x !== undefined);
  // bands over every rank cannot wrap
  const spanning = [...own.keys()].some(spans);
  if (maxWidth > 0 && horiz && nodes.size && !pins && !spanning) {
    const dummyRank = new Map<number, number[]>();
    for (const [idx, chain] of chains) {
      dummyRank.set(
        idx,
        chain.map((id) => vnodes.get(id)!.rank),
      );
    }
    wrapRows(diagram, nodes, rank, dummyPoints, dummyRank, channels, {
      maxW: maxWidth,
      dir,
      rankGap: baseRankGap,
      frames,
    });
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
    diagram.edges.forEach((edge, idx) => dummyPoints.has(idx) && dummyVia.set(edge.key, dummyPoints.get(idx)!));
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
