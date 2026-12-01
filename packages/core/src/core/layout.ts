import type {
  Align,
  Box,
  Diagram,
  Direction,
  LaidEdge,
  LaidNode,
  LaidPanel,
  Layout,
  Point,
  Curve,
  Side,
} from './types.ts';
import { bool, fontStack, getTheme, resolveColor, type Theme } from './theme.ts';
import { approxMeasure, type Measure } from './measure.ts';
import { normalizeShape, sizeForShape } from './shapes.ts';
import {
  edgeFont,
  effectiveProps,
  num,
  size,
  resolveNodeStyle,
  withEdgeInk,
  type Pad,
  groupGap,
  groupPadding,
  groupPath,
} from './style.ts';
import { routeEdges, FORWARD, OPPOSITE, type EdgeEnd } from './route.ts';
import { cardBlock } from './card.ts';
import { lineHeight as linesHeight, richW } from './inline.ts';
import { AFTER_LAYOUT } from './extend.ts';
import { collecting } from './guard.ts';
import { alignSets } from './align.ts';
import {
  GROUP_PAD,
  GROUP_HEADER,
  frameOf,
  commonDepth,
  nodesByRank,
  type TextBlock,
  textBlock,
  isHorizontal,
  even,
} from './metrics.ts';
import {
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
  isotonic,
  overlaps,
} from './order.ts';
import { layoutGroups, extent, computeBounds, placePanels } from './bounds.ts';

export interface LayoutOptions {
  measure?: Measure;
  /**
   * builds `measure` from the resolved theme (custom themes and the `font:`
   * setting applied), e.g. `(t) => canvasMeasure(t.font)`; `measure` wins
   */
  measureFor?: (theme: Theme) => Measure;
  /** override the theme named in the source */
  theme?: string;
}

/** Diagram-level settings that override the theme (background, font, grid, ...). */
function applySettings(base: Theme, s: Record<string, string>): Theme {
  const t: Theme = Object.create(base);
  const bg = resolveColor(s.background, base, base.dark ? 950 : 50);
  if (bg) {
    t.background = s.background === 'none' || s.background === 'transparent' ? 'none' : bg;
    // label chips blend into the page when the theme used the page colour for them
    if (base.edge.labelBg === base.background && t.background !== 'none') {
      t.edge = { ...base.edge, labelBg: bg };
    }
  }
  if (s.font) {
    ({ font: t.font, mono: t.mono } = fontStack(s.font));
  }
  const accent = resolveColor(s.accent, base, base.dark ? 400 : 600);
  if (accent) {
    t.accent = accent;
  }
  if (s['font-size'] && Number.isFinite(parseFloat(s['font-size']))) {
    t.fontSize = parseFloat(s['font-size']);
  }
  if (s.grid !== undefined) {
    t.grid = !bool(s.grid, true)
      ? null
      : s.grid === 'true' || s.grid === 'on' || s.grid === 'yes' || s.grid === ''
        ? (base.grid ?? (base.dark ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.05)'))
        : (resolveColor(s.grid, base, base.dark ? 800 : 200) ?? base.grid);
  }
  if (!bool(s.shadow, true)) {
    t.shadow = null;
  } else if (s.shadow !== undefined && !t.shadow) {
    t.shadow = base.dark ? 'rgba(0,0,0,.5)' : 'rgba(15,23,42,.12)';
  }
  return withEdgeInk(t, s);
}

/** place nodes, route edges and size panels; a plugin that throws becomes a diagnostic on `d` */
export function layout(d: Diagram, opts: LayoutOptions = {}): Layout {
  return collecting(d.diagnostics, () => place(d, opts));
}

function place(d: Diagram, opts: LayoutOptions): Layout {
  const theme = applySettings(getTheme(opts.theme ?? d.settings.theme, d.themes), d.settings);
  const measure = opts.measure ?? opts.measureFor?.(theme) ?? approxMeasure;
  const dir = (
    ['right', 'down', 'left', 'up'].includes(d.settings.direction) ? d.settings.direction : 'right'
  ) as Direction;
  const horiz = isHorizontal(dir);
  const gap = size(d.settings.gap, 36);
  const hasGroups = [...d.nodes.values()].some((n) => n.group);
  const baseRankGap = size(d.settings['rank-gap'], hasGroups ? 96 : 72);
  const defaultCurve = (
    ['smooth', 'orthogonal', 'straight'].includes(d.settings.curve) ? d.settings.curve : 'smooth'
  ) as Curve;
  const defaultShape = d.settings.shape;

  // ---- sizes & styles -------------------------------------------------------
  const nodes = new Map<string, LaidNode>();
  const blocks = new Map<string, TextBlock>();
  for (const n of d.nodes.values()) {
    const p = effectiveProps(d, n);
    const style = resolveNodeStyle(d, n, p, theme);
    const shape = normalizeShape(p.shape ?? defaultShape);
    const caps = p.caps !== undefined && p.caps !== 'false';
    const wrap = size(p['max-width'], size(d.settings.wrap, 0));
    const tb = textBlock(
      n.label,
      p.sub,
      p.icon,
      style.fontSize,
      style.fontWeight,
      theme,
      measure,
      caps,
      wrap,
      style.mono,
    );
    let sz: { w: number; h: number };
    if (n.body?.length || p.meta || p.frame) {
      tb.card = cardBlock(
        {
          label: n.label,
          sub: p.sub,
          icon: p.icon,
          meta: p.meta,
          caps,
          italic: style.italic,
          body: n.body,
          mono: p.mono !== 'false',
          frameless: shape === 'text',
          fontSize: style.fontSize,
          weight: style.fontWeight,
          frame: p.frame,
          bodySize: style.bodySize,
          bodyWeight: style.bodyWeight,
          lineHeight: style.lineHeight,
        },
        theme,
        measure,
      );
      sz = { w: tb.card.w, h: tb.card.h };
    } else {
      sz = sizeForShape(shape, tb.w, tb.h);
    }
    blocks.set(n.id, tb);
    const o = d.layout.nodes[n.id];
    // even sizes keep centres (and so edge ports) on whole pixels
    const w = o?.w ?? even(size(p.width, sz.w));
    const h = o?.h ?? even(size(p.height, sz.h));
    nodes.set(n.id, { id: n.id, decl: n, shape, style, x: 0, y: 0, w, h, pinned: false });
  }

  // ---- ranking --------------------------------------------------------------
  const ids = [...nodes.keys()];
  const rankEdges: RankEdge[] = [];
  d.edges.forEach((e, idx) => {
    if (e.from === e.to || !nodes.has(e.from) || !nodes.has(e.to)) {
      return;
    }
    if (e.props.constraint === 'false') {
      return;
    }
    // `length: 3` keeps the ends at least 3 ranks apart
    const len = Math.max(1, Math.min(12, Math.round(num(e.props.length, 1))));
    rankEdges.push({ from: e.from, to: e.to, idx, reversed: false, len });
  });
  // placement props: a hidden rank edge, or a shared rank plus a fixed order
  const placed = placements(d, nodes, dir);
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
  for (const a of alignSets(d)) {
    (orderSides.includes(a.side) ? orderAligns : rankAligns).push(a);
  }
  // `rank a b c` in the layout block: those nodes share a rank
  const sameRank = [...(d.layout.ranks ?? []), ...placed.same, ...rankAligns.filter((a) => !a.within).map((a) => a.ids)]
    .map((set) => set.filter((id) => nodes.has(id)))
    .filter((set) => set.length > 1);
  if (sameRank.length) {
    alignRanks(rank, rankEdges, sameRank);
  }
  // a node tied in only by constraint:false edges (a note, a legend) sits in
  // its partner's rank, next to it, instead of drifting to rank 0
  const ranked = new Set(rankEdges.flatMap((e) => [e.from, e.to]));
  const attach = new Map<string, [string, number]>();
  for (const e of d.edges) {
    if (e.props.constraint !== 'false' || !nodes.has(e.from) || !nodes.has(e.to)) {
      continue;
    }
    for (const [loose, anchor] of [
      [e.from, e.to],
      [e.to, e.from],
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
    for (const [id, a] of placed.order) {
      attach.set(id, a);
    }
  }
  checkPlacements(d, placed, rank);

  // ---- virtual graph with dummies ------------------------------------------
  const vnodes = new Map<string, VNode>();
  for (const id of ids) {
    const n = nodes.get(id)!;
    vnodes.set(id, {
      id,
      real: true,
      path: groupPath(d, n.decl.group),
      oExt: horiz ? n.h : n.w,
      rExt: horiz ? n.w : n.h,
      rank: rank.get(id)!,
      pos: 0,
      u: 0,
    });
  }
  const vedges: [string, string, number][] = []; // from, to, weight
  const chains = new Map<number, string[]>(); // edge idx -> dummy ids (source->target order of original edge)
  for (const re of rankEdges) {
    const [u, v] = re.reversed ? [re.to, re.from] : [re.from, re.to];
    const ru = rank.get(u)!;
    const rv = rank.get(v)!;
    // a placement edge draws nothing: no dummies, just a pull towards its anchor
    if (re.hidden) {
      vedges.push([u, v, 2]);
      continue;
    }
    if (rv - ru <= 1) {
      vedges.push([u, v, 1]);
      continue;
    }
    const pu = vnodes.get(u)!.path;
    const pv = vnodes.get(v)!.path;
    const common: string[] = [];
    for (let i = 0; i < Math.min(pu.length, pv.length) && pu[i] === pv[i]; i++) {
      common.push(pu[i]);
    }
    let prev = u;
    const chain: string[] = [];
    for (let r = ru + 1; r < rv; r++) {
      const id = `\u0000${re.idx}:${r}`;
      vnodes.set(id, { id, real: false, path: common, oExt: 6, rExt: 0, rank: r, pos: 0, u: 0 });
      vedges.push([prev, id, prev === u ? 1 : 2]);
      chain.push(id);
      prev = id;
    }
    vedges.push([prev, v, 1]);
    chains.set(re.idx, re.reversed ? chain.reverse() : chain);
  }

  const maxRank = Math.max(0, ...[...vnodes.values()].map((v) => v.rank));
  const layers: VNode[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (const v of vnodes.values()) {
    layers[v.rank].push(v);
  }

  const preds = new Map<string, [string, number][]>();
  const succs = new Map<string, [string, number][]>();
  for (const id of vnodes.keys()) {
    preds.set(id, []);
    succs.set(id, []);
  }
  for (const [u, v, w] of vedges) {
    succs.get(u)!.push([v, w]);
    preds.get(v)!.push([u, w]);
  }

  orderLayers(layers, preds, succs, attach);

  // ---- order-axis coordinates ----------------------------------------------
  // each group's padding, and how much of it lies on each end of the order and rank axes
  const pads = new Map([...d.groups.keys()].map((g) => [g, groupPadding(d, g, GROUP_PAD)]));
  const gaps = new Map([...d.groups.keys()].map((g) => [g, groupGap(d, g, gap)]));
  const padOn = (g: string, side: Side) => pads.get(g)![side] + (side === 'top' ? GROUP_HEADER : 0);
  const inset = {
    // the order axis runs top to bottom in a horizontal diagram (header first), else left to right
    low: (g: string) => padOn(g, horiz ? 'top' : 'left'),
    high: (g: string) => padOn(g, horiz ? 'bottom' : 'right'),
    // rank 0 sits on the side the diagram flows from
    start: (g: string) => padOn(g, OPPOSITE[FORWARD[dir]]),
    end: (g: string) => padOn(g, FORWARD[dir]),
  };
  const sum = (gs: string[], f: (g: string) => number) => gs.reduce((t, g) => t + f(g), 0);
  const sepOf = (a: VNode, b: VNode): number => {
    const c = commonDepth(a.path, b.path);
    const leave = a.path.slice(c);
    const enter = b.path.slice(c);
    const extra = sum(leave, inset.high) + sum(enter, inset.low) + (leave.length + enter.length > 0 ? 10 : 0);
    // the gap of the innermost group both sit in
    const base = c ? gaps.get(a.path[c - 1])! : gap;
    const g = !a.real && !b.real ? 14 : !a.real || !b.real ? base * 0.6 : base;
    return (a.oExt + b.oExt) / 2 + g + extra;
  };
  for (const layer of layers) {
    let p = 0;
    layer.forEach((v, i) => {
      if (i > 0) {
        p += sepOf(layer[i - 1], v);
      }
      v.pos = p;
    });
  }
  // center layers against each other before refinement
  const span = (l: VNode[]) => (l.length ? l[l.length - 1].pos - l[0].pos : 0);
  const widest = Math.max(...layers.map(span));
  for (const l of layers) {
    const off = (widest - span(l)) / 2;
    for (const v of l) {
      v.pos += off;
    }
  }
  // the order is fixed from here on: resolve neighbours and separations once
  const toNb = (es: [string, number][]): [VNode, number][] => es.map(([id, w]) => [vnodes.get(id)!, w]);
  const predNb: [VNode, number][][] = [];
  const succNb: [VNode, number][][] = [];
  const bothNb: [VNode, number][][] = [];
  for (const v of vnodes.values()) {
    predNb[v.u] = toNb(preds.get(v.id)!);
    succNb[v.u] = toNb(succs.get(v.id)!);
    bothNb[v.u] = [...predNb[v.u], ...succNb[v.u]];
  }
  const layerSeps = layers.map((layer) => layer.slice(1).map((v, i) => sepOf(layer[i], v)));
  const reversed = layers.map((_, i) => layers.length - 1 - i);
  const forward = layers.map((_, i) => i);
  // pinned nodes keep their place while the rest follow their neighbours
  const sweep = (mode: 'down' | 'up' | 'both', pinned?: Set<VNode>) => {
    const nbs = mode === 'down' ? predNb : mode === 'up' ? succNb : bothNb;
    for (const r of mode === 'up' ? reversed : forward) {
      const layer = layers[r];
      if (!layer.length) {
        continue;
      }
      const desired: number[] = [];
      const weights: number[] = [];
      for (const v of layer) {
        if (pinned?.has(v)) {
          desired.push(v.pos);
          weights.push(1000);
          continue;
        }
        let sw = 0;
        let s = 0;
        for (const [u, w] of nbs[v.u]) {
          s += u.pos * w;
          sw += w;
        }
        desired.push(sw ? s / sw : v.pos);
        weights.push(sw ? sw : 0.25);
      }
      const solved = isotonic(desired, weights, layerSeps[r]);
      layer.forEach((v, i) => (v.pos = solved[i]));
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

  enforceGroupBands(layers, inset, gap, sepOf);

  // ---- rank-axis coordinates -----------------------------------------------
  const thick = layers.map((l) => Math.max(0, ...l.filter((v) => v.real).map((v) => v.rExt)));
  const labelRoom = new Array(layers.length).fill(0);
  d.edges.forEach((e) => {
    if (!e.label || !rank.has(e.from) || !rank.has(e.to)) {
      return;
    }
    const r = Math.min(rank.get(e.from)!, rank.get(e.to)!);
    if (Math.abs(rank.get(e.from)! - rank.get(e.to)!) !== 1) {
      return;
    }
    const font = edgeFont(effectiveProps(d, e), theme);
    const lines = e.label.split('\n');
    const ext = horiz
      ? Math.max(...lines.map((l) => richW(l, font.size, font.weight, font.mono, measure))) + 16
      : lines.length * linesHeight(lines, font.size) + 10;
    labelRoom[r] = Math.max(labelRoom[r], ext);
  });
  // frames that close after rank r and open before it, so a padded group still fits between ranks
  const rankSpan = new Map<string, [number, number]>();
  for (const v of vnodes.values()) {
    for (const g of v.path) {
      const sp = rankSpan.get(g);
      rankSpan.set(g, sp ? [Math.min(sp[0], v.rank), Math.max(sp[1], v.rank)] : [v.rank, v.rank]);
    }
  }
  const closing = new Array(layers.length).fill(0);
  const opening = new Array(layers.length).fill(0);
  for (const v of vnodes.values()) {
    const ends = sum(
      v.path.filter((g) => rankSpan.get(g)![1] === v.rank),
      inset.end,
    );
    const starts = sum(
      v.path.filter((g) => rankSpan.get(g)![0] === v.rank),
      inset.start,
    );
    closing[v.rank] = Math.max(closing[v.rank], ends);
    opening[v.rank] = Math.max(opening[v.rank], starts);
  }
  // the space after rank r: a group's `gap` sets it where only that group's
  // own edges cross (an arrow keeps 20px); any other edge keeps the rank gap
  const crossing: number[] = new Array(layers.length).fill(-1);
  const anyEdge: boolean[] = new Array(layers.length).fill(false);
  const ownGap = new Map([...d.groups.keys()].map((g) => [g, groupGap(d, g, NaN)]));
  for (const e of d.edges) {
    const [a, b] = [rank.get(e.from), rank.get(e.to)];
    if (a === undefined || b === undefined || a === b) {
      continue;
    }
    const pa = vnodes.get(e.from)!.path;
    const c = commonDepth(pa, vnodes.get(e.to)!.path);
    const own = c ? ownGap.get(pa[c - 1])! : NaN;
    const want = Number.isNaN(own) ? baseRankGap : Math.max(own, 20);
    for (let r = Math.min(a, b); r < Math.max(a, b); r++) {
      crossing[r] = Math.max(crossing[r], want);
      anyEdge[r] ||= Number.isNaN(own);
    }
  }
  const rankPos: number[] = [];
  let acc = 0;
  for (let r = 0; r < layers.length; r++) {
    rankPos.push(acc + thick[r] / 2);
    const walls = r + 1 < layers.length ? closing[r] + opening[r + 1] : 0;
    const frames = walls ? walls + 24 : 0;
    const own = crossing[r] >= 0 && !anyEdge[r];
    const base = crossing[r] < 0 ? baseRankGap : crossing[r];
    acc += thick[r] + Math.max(base, labelRoom[r] + (own ? 20 : 44), frames);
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
  for (const v of vnodes.values()) {
    if (!v.real) {
      continue;
    }
    const n = nodes.get(v.id)!;
    const c = toXY(rankPos[v.rank], v.pos);
    n.x = c.x - n.w / 2;
    n.y = c.y - n.h / 2;
  }
  alignInRank(rankAligns, nodes, rank);
  const dummyPts = new Map<number, Point[]>();
  for (const [idx, chain] of chains) {
    dummyPts.set(
      idx,
      chain.map((id) => {
        const v = vnodes.get(id)!;
        return toXY(rankPos[v.rank], v.pos);
      }),
    );
  }

  // normalise so the auto layout starts near the origin
  const frames = new Map([...nodes.values()].map((n) => [n.id, frameOf(pads, vnodes.get(n.id)!.path)]));
  let minX = Infinity;
  let minY = Infinity;
  for (const n of nodes.values()) {
    minX = Math.min(minX, n.x - frames.get(n.id)!.left);
    minY = Math.min(minY, n.y - frames.get(n.id)!.top);
  }
  if (nodes.size) {
    const ox = -minX;
    const oy = -minY;
    for (const n of nodes.values()) {
      n.x = Math.round(n.x + ox);
      n.y = Math.round(n.y + oy);
    }
    for (const pts of dummyPts.values()) {
      for (const p of pts) {
        p.x = Math.round(p.x + ox);
        p.y = Math.round(p.y + oy);
      }
    }
  }

  // ---- max-width: wrap the ranks into rows -----------------------------------
  const maxW = size(d.settings['max-width'], 0);
  const channels = new Set<string>();
  // pinned nodes keep their place, so wrapping the rest around them would only tangle the edges
  const pins = [...nodes.keys()].some((id) => d.layout.nodes[id]?.x !== undefined);
  if (maxW > 0 && horiz && nodes.size && !pins) {
    const dummyRank = new Map<number, number[]>();
    for (const [idx, chain] of chains) {
      dummyRank.set(
        idx,
        chain.map((id) => vnodes.get(id)!.rank),
      );
    }
    wrapRows(d, nodes, rank, dummyPts, dummyRank, channels, { maxW, dir, rankGap: baseRankGap, frames });
  }

  // ---- manual overrides ----------------------------------------------------
  applyOverrides(d, nodes, horiz, gap);
  const anyPinned = [...nodes.values()].some((n) => n.pinned);
  if (anyPinned) {
    keepGroupLayout(d, nodes, rank, horiz, orderAligns, rankAligns);
  }

  // ---- groups ---------------------------------------------------------------
  const groups = layoutGroups(d, nodes, theme, measure);

  // ---- edges ---------------------------------------------------------------
  const dummyVia = new Map<string, Point[]>();
  if (!anyPinned) {
    d.edges.forEach((e, idx) => dummyPts.has(idx) && dummyVia.set(e.key, dummyPts.get(idx)!));
  }
  const edges = routeEdges(d, nodes, {
    theme,
    measure,
    direction: dir,
    defaultCurve,
    dummyVia,
    channels: anyPinned ? undefined : channels,
    obstacles: [...nodes.values()],
    groups: groups.map((g) => ({
      box: g,
      header: { x: g.x, y: g.y, w: g.w, h: (g.header ?? GROUP_HEADER) + GROUP_PAD / 2 },
    })),
  });

  // ---- edges to and from panels: routed once the panels have their place ---
  const linkPanels = (panels: LaidPanel[]): LaidEdge[] => {
    if (!panels.length) {
      return [];
    }
    const linked = d.edges.filter((e) => !nodes.has(e.from) || !nodes.has(e.to));
    if (!linked.length) {
      return [];
    }
    const ends = new Map<string, EdgeEnd>(nodes);
    for (const p of panels) {
      ends.set(p.decl.id, { ...p.box, id: p.decl.id, shape: 'box' });
    }
    return routeEdges({ ...d, edges: linked }, ends, {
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
  const panels = placePanels(d, theme, measure, graph);
  edges.push(...linkPanels(panels));
  const { bounds, decor } = computeBounds(extent(nodes, groups, edges, panels), d, theme, measure);
  const L: Layout = { nodes, groups, edges, bounds, direction: dir, theme, blocks, decor, panels };
  for (const hook of AFTER_LAYOUT) {
    hook(L, d);
  }
  return L;
}

/**
 * `max-width` for left-to-right and right-to-left diagrams: when the graph is
 * wider than that, cut it into rows of whole ranks and stack the rows top to
 * bottom. A cut never falls inside a group, so a group wider than the limit
 * stays one row. An edge between rows leaves its node in the flow direction,
 * runs through the gap above the target's row and enters the target from
 * the other side.
 */
function wrapRows(
  d: Diagram,
  nodes: Map<string, LaidNode>,
  rank: Map<string, number>,
  dummyPts: Map<number, Point[]>,
  dummyRank: Map<number, number[]>,
  channels: Set<string>,
  o: { maxW: number; dir: Direction; rankGap: number; frames: Map<string, Pad> },
): void {
  const pad = size(d.settings.padding, 24);
  const maxRank = Math.max(...[...nodes.keys()].map((id) => rank.get(id)!));
  // each node's box with the frames of the groups around it
  const outer = new Map<string, Box>();
  for (const n of nodes.values()) {
    const fr = o.frames.get(n.id)!;
    outer.set(n.id, {
      x: n.x - fr.left,
      y: n.y - fr.top,
      w: n.w + fr.left + fr.right,
      h: n.h + fr.top + fr.bottom,
    });
  }
  // no cut between r and r+1 when a group has members on both sides
  const joined = new Array(maxRank + 1).fill(false);
  const span = new Map<string, [number, number]>();
  for (const n of nodes.values()) {
    for (const g of groupPath(d, n.decl.group)) {
      const r = rank.get(n.id)!;
      const sp = span.get(g) ?? [r, r];
      span.set(g, [Math.min(sp[0], r), Math.max(sp[1], r)]);
    }
  }
  for (const [r0, r1] of span.values()) {
    for (let r = r0; r < r1; r++) {
      joined[r] = true;
    }
  }
  const byRank: Box[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (const n of nodes.values()) {
    byRank[rank.get(n.id)!].push(outer.get(n.id)!);
  }
  const ext = (bs: Box[]) => ({
    x0: Math.min(...bs.map((b) => b.x)),
    x1: Math.max(...bs.map((b) => b.x + b.w)),
    y0: Math.min(...bs.map((b) => b.y)),
    y1: Math.max(...bs.map((b) => b.y + b.h)),
  });
  const all = ext([...outer.values()]);
  if (all.x1 - all.x0 + 2 * pad <= o.maxW) {
    return;
  }
  // room for the channels at both ends of a row, where edges to other rows turn
  const room = Math.min(o.rankGap / 2, 36);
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
      const e = ext(next);
      if (e.x1 - e.x0 + 2 * pad + 2 * room > o.maxW) {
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
  const rows = Array.from({ length: row + 1 }, (_, k) => ext(byRank.filter((_, rr) => rowOf[rr] === k).flat()));
  const shift: Point[] = [];
  const top: number[] = [];
  let y = all.y0;
  for (const e of rows) {
    if (!Number.isFinite(e.x0)) {
      shift.push({ x: 0, y: 0 });
      top.push(y);
      continue;
    }
    shift.push({ x: o.dir === 'left' ? all.x1 - e.x1 : all.x0 - e.x0, y: y - e.y0 });
    top.push(y);
    y += e.y1 - e.y0 + o.rankGap;
  }
  const rowOfNode = (id: string) => rowOf[rank.get(id)!];
  for (const n of nodes.values()) {
    const s = shift[rowOfNode(n.id)];
    n.x += s.x;
    n.y += s.y;
  }
  // the room between ranks, after the shift: where edges between rows turn
  const rankBox = byRank.map((_, rr) => {
    const ns = [...nodes.values()].filter((n) => rank.get(n.id) === rr);
    return ns.length ? ext(ns) : undefined;
  });
  const fwd = o.dir === 'left' ? -1 : 1;
  /** the x of the channel after (side 1) or before (side -1) rank rr, in flow order */
  const channel = (rr: number, side: number): number => {
    const b = rankBox[rr]!;
    const edge = fwd * side > 0 ? b.x1 : b.x0;
    const nb = rankBox[rr + side];
    if (nb && rowOf[rr + side] === rowOf[rr]) {
      return (edge + (fwd * side > 0 ? nb.x0 : nb.x1)) / 2;
    }
    return edge + fwd * side * room;
  };
  d.edges.forEach((e, idx) => {
    if (!nodes.has(e.from) || !nodes.has(e.to) || e.from === e.to) {
      return;
    }
    const [ra, rb] = [rowOfNode(e.from), rowOfNode(e.to)];
    if (ra === rb) {
      const s = shift[ra];
      const pts = dummyPts.get(idx);
      if (pts && dummyRank.get(idx)!.every((rr) => rowOf[rr] === ra)) {
        for (const p of pts) {
          p.x += s.x;
          p.y += s.y;
        }
      } else {
        dummyPts.delete(idx);
      }
      return;
    }
    const a = nodes.get(e.from)!;
    const b = nodes.get(e.to)!;
    const xa = channel(rank.get(e.from)!, 1);
    const xb = channel(rank.get(e.to)!, -1);
    const gy = top[Math.max(ra, rb)] - o.rankGap / 2;
    channels.add(e.key);
    dummyPts.set(idx, [
      { x: xa, y: a.y + a.h / 2 },
      { x: xa, y: gy },
      { x: xb, y: gy },
      { x: xb, y: b.y + b.h / 2 },
    ]);
  });
}

function applyOverrides(d: Diagram, nodes: Map<string, LaidNode>, horiz: boolean, gap: number) {
  let dx = 0;
  let dy = 0;
  let count = 0;
  for (const n of nodes.values()) {
    const o = d.layout.nodes[n.id];
    if (o?.x === undefined || o.y === undefined) {
      continue;
    }
    dx += o.x - n.x;
    dy += o.y - n.y;
    count++;
    n.x = o.x;
    n.y = o.y;
    n.pinned = true;
  }
  if (!count || count === nodes.size) {
    return;
  }
  // move un-pinned nodes along with the pinned ones, then push them out of the way
  dx = Math.round(dx / count);
  dy = Math.round(dy / count);
  const placed: Box[] = [...nodes.values()].filter((n) => n.pinned);
  for (const n of nodes.values()) {
    if (n.pinned) {
      continue;
    }
    n.x += dx;
    n.y += dy;
    for (let guard = 0; guard < 200; guard++) {
      const hit = placed.find((p) => overlaps(n, p, gap / 2));
      if (!hit) {
        break;
      }
      if (horiz) {
        n.y = hit.y + hit.h + gap;
      } else {
        n.x = hit.x + hit.w + gap;
      }
    }
    placed.push(n);
  }
}

/**
 * Pinned nodes (`layout { a at x y }`, written by editor drags) still follow
 * their group's `gap` and the `align` props: members of a rank restack along
 * the order axis with the group gap, then the align sets snap again. The
 * first member of each rank keeps its pinned place.
 */
function keepGroupLayout(
  d: Diagram,
  nodes: Map<string, LaidNode>,
  rank: Map<string, number>,
  horiz: boolean,
  orderAligns: Align[],
  rankAligns: Align[],
): void {
  const [pos, len] = horiz ? (['y', 'h'] as const) : (['x', 'w'] as const);
  const byRank = (ids: string[]) => nodesByRank(ids, nodes, rank).map((ns) => ns.sort((a, b) => a[pos] - b[pos]));
  const members = new Map<string, string[]>();
  for (const n of nodes.values()) {
    if (n.decl.group) {
      members.get(n.decl.group)?.push(n.id) ?? members.set(n.decl.group, [n.id]);
    }
  }
  for (const [gid, ids] of members) {
    if (!ids.some((id) => nodes.get(id)!.pinned)) {
      continue;
    }
    const gap = groupGap(d, gid, NaN);
    if (Number.isNaN(gap)) {
      continue;
    }
    for (const ns of byRank(ids)) {
      ns.forEach((n, i) => i && (n[pos] = ns[i - 1][pos] + ns[i - 1][len] + gap));
    }
  }
  for (const { side, ids, within } of orderAligns) {
    // a group's members line up each rank's first node; an id set lines up every node
    const sets = within ? byRank(ids) : ids.flatMap((id) => (nodes.has(id) ? [[nodes.get(id)!]] : []));
    const at = (ns: LaidNode[]) =>
      side === 'center'
        ? ns[0][pos] + ns[0][len] / 2
        : side === 'top' || side === 'left'
          ? ns[0][pos]
          : ns[0][pos] + ns[0][len];
    const ats = sets.map(at);
    const target =
      side === 'center'
        ? ats.reduce((a, b) => a + b, 0) / ats.length
        : side === 'top' || side === 'left'
          ? Math.min(...ats)
          : Math.max(...ats);
    sets.forEach((ns, i) => ns.forEach((n) => (n[pos] += target - ats[i])));
  }
  alignInRank(rankAligns, nodes, rank);
}
