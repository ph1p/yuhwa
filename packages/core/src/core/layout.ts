import type {
  Align,
  Box,
  Diagram,
  GroupDecl,
  PanelDecl,
  Direction,
  LaidEdge,
  LaidGroup,
  LaidNode,
  LaidPanel,
  Layout,
  PanelHandle,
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
  panelTheme,
  posNum,
  size,
  resolveGroupStyle,
  resolveNodeStyle,
  textFont,
  withEdgeInk,
  type TextFont,
  type Pad,
  groupGap,
  groupPadding,
  groupPath,
} from './style.ts';
import { routeEdges, FORWARD, OPPOSITE, type EdgeEnd } from './route.ts';
import { cardBlock, type CardBlock } from './card.ts';
import { lineHeight as linesHeight, parseInline, richW, segsW, splitWords } from './inline.ts';
import { registry, type PanelCtx } from './plugin.ts';
import { AFTER_LAYOUT } from './extend.ts';
import { collecting } from './guard.ts';
import { placementOf, propLine } from './lint.ts';
import { alignSets } from './align.ts';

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

export const GROUP_PAD = 18;
export const GROUP_HEADER = 26;

/** the frames around a box in these groups: each group's padding, plus its header on top */
function frameOf(pads: Map<string, Pad>, path: string[]): Pad {
  const out = { top: 0, right: 0, bottom: 0, left: 0 };
  for (const g of path) {
    const p = pads.get(g)!;
    out.top += p.top + GROUP_HEADER;
    out.right += p.right;
    out.bottom += p.bottom;
    out.left += p.left;
  }
  return out;
}

/** how many outer groups two group paths share */
function commonDepth(a: string[], b: string[]): number {
  let c = 0;
  while (c < a.length && c < b.length && a[c] === b[c]) {
    c++;
  }
  return c;
}

/** these nodes bucketed by rank */
function nodesByRank(ids: string[], nodes: Map<string, LaidNode>, rank: Map<string, number>): LaidNode[][] {
  const out = new Map<number, LaidNode[]>();
  for (const id of ids) {
    const n = nodes.get(id);
    if (n) {
      const r = rank.get(id)!;
      out.get(r)?.push(n) ?? out.set(r, [n]);
    }
  }
  return [...out.values()];
}

export interface TextBlock {
  lines: string[];
  sub: string[];
  icon?: string;
  lineHeight: number;
  subSize: number;
  subLineHeight: number;
  iconSize: number;
  /** letter spacing for `caps` labels */
  letterSpacing: number;
  /** `caps`: lines are upper-cased when drawn, so their markup survives */
  caps: boolean;
  /** set for nodes drawn as cards (a body or `meta`) */
  card?: CardBlock;
  w: number;
  h: number;
}

/** Break `text` into lines no wider than `max` px, at spaces; explicit `\n` breaks stay. */
export function wrapText(text: string, max: number, width: (s: string) => number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    if (!(max > 0) || width(para) <= max) {
      out.push(para);
      continue;
    }
    let line = '';
    for (const word of splitWords(para)) {
      const next = line ? `${line} ${word}` : word;
      if (line && width(next) > max) {
        out.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    out.push(line);
  }
  return out;
}

export function textBlock(
  label: string,
  sub: string | undefined,
  icon: string | undefined,
  fontSize: number,
  weight: number,
  theme: Theme,
  measure: Measure,
  caps = false,
  /** wrap labels wider than this, px (0: never) */
  maxWidth = 0,
  /** the label is set in a monospace face */
  mono: boolean = theme.mono,
): TextBlock {
  const letterSpacing = caps ? fontSize * 0.1 : 0;
  const subSize = Math.round(fontSize * 0.82 * 10) / 10;
  // lines keep their markup and case; render applies both
  const memo = (w: (l: string) => number) => {
    const seen = new Map<string, number>();
    return (l: string) => seen.get(l) ?? (seen.set(l, w(l)), seen.get(l)!);
  };
  const labelW = memo((l) => richW(l, fontSize, weight, mono, measure, caps, letterSpacing));
  const subW = memo((l) => richW(l, subSize, 400, mono, measure));
  const lines = wrapText(label, maxWidth, labelW);
  const subLines = sub ? wrapText(sub, maxWidth, subW) : [];
  // a `{size: …}` span makes every line of its block that tall
  const lineHeight = linesHeight(lines, fontSize);
  const subLineHeight = linesHeight(subLines, subSize, 1.35);
  const iconSize = Math.round(fontSize * 1.6);
  let w = 0;
  for (const l of lines) {
    w = Math.max(w, labelW(l));
  }
  for (const l of subLines) {
    w = Math.max(w, subW(l));
  }
  let h = lines.length * lineHeight + subLines.length * subLineHeight + (subLines.length ? 3 : 0);
  if (icon) {
    h += iconSize + 4;
    w = Math.max(w, iconSize);
  }
  return { lines, sub: subLines, icon, lineHeight, subSize, subLineHeight, iconSize, letterSpacing, caps, w, h };
}

/** Sizes of the diagram title and subtitle; null when there is neither. */
export function titleBlock(d: Diagram, theme: Theme): { titleSize: number; subSize: number; h: number } | null {
  const { title, subtitle } = d.settings;
  if (!title && !subtitle) {
    return null;
  }
  const titleSize = theme.fontSize * 1.3;
  const subSize = theme.fontSize * 0.95;
  const h = (title ? titleSize * 1.3 : 0) + (subtitle ? subSize * 1.5 : 0) + 10;
  return { titleSize, subSize, h };
}

interface VNode {
  id: string;
  real: boolean;
  path: string[];
  /** extent along the order axis / rank axis */
  oExt: number;
  rExt: number;
  rank: number;
  pos: number; // order-axis centre
  /** dense index into orderLayers' typed arrays */
  u: number;
}

/**
 * Each group's place among its siblings. Layers where two siblings meet vote
 * on their order; the mean relative position only breaks ties, because a group
 * alone in a short layer would otherwise jump ahead of the groups it follows.
 */
function groupRanks(layers: VNode[][]): Map<string, number> {
  // mean relative position: only the tie-break, since layers differ in size
  const sum = new Map<string, [number, number]>();
  // votes.get(a).get(b): layers where sibling a comes before sibling b
  const votes = new Map<string, Map<string, number>>();
  for (const l of layers) {
    const seen = new Set<string>();
    const siblings = new Map<string, string[]>();
    l.forEach((v, i) => {
      v.path.forEach((g, d) => {
        const s = sum.get(g) ?? [0, 0];
        s[0] += (i + 0.5) / l.length;
        s[1]++;
        sum.set(g, s);
        if (!seen.has(g)) {
          seen.add(g);
          const parent = d ? v.path[d - 1] : '';
          siblings.set(parent, [...(siblings.get(parent) ?? []), g]);
        }
      });
    });
    for (const list of siblings.values()) {
      list.forEach((a, i) => {
        const va = votes.get(a) ?? new Map<string, number>();
        votes.set(a, va);
        for (const b of list.slice(i + 1)) {
          va.set(b, (va.get(b) ?? 0) + 1);
        }
      });
    }
  }
  const mean = new Map([...sum].map(([g, [s, n]]) => [g, s / n]));
  // a before b when more shared layers say so (Kahn's order); the mean breaks ties and cycles
  const after = new Map<string, string[]>();
  const indeg = new Map([...mean.keys()].map((g) => [g, 0]));
  for (const [a, va] of votes) {
    for (const [b, n] of va) {
      if (n > (votes.get(b)?.get(a) ?? 0)) {
        after.set(a, [...(after.get(a) ?? []), b]);
        indeg.set(b, indeg.get(b)! + 1);
      }
    }
  }
  const left = [...mean.keys()].sort((a, b) => mean.get(a)! - mean.get(b)!);
  const rank = new Map<string, number>();
  while (left.length) {
    const i = Math.max(
      0,
      left.findIndex((g) => indeg.get(g) === 0),
    );
    const g = left.splice(i, 1)[0];
    rank.set(g, rank.size);
    for (const b of after.get(g) ?? []) {
      indeg.set(b, indeg.get(b)! - 1);
    }
  }
  return rank;
}

/**
 * A group's box spans every rank between its first and last member, so on the
 * order axis it is a band: non-members in those ranks stay outside it, and
 * sibling groups that share a rank stay apart. Each rule is a constraint
 * `x + w <= y` over node positions and two band edges per group (L, R). One
 * longest-path pass over that graph only moves things forward, so it settles
 * in one go; pushing nodes layer by layer instead can make two bands shove
 * each other apart forever.
 */
function enforceGroupBands(
  layers: VNode[][],
  inset: { low: (g: string) => number; high: (g: string) => number },
  gap: number,
  sep: (a: VNode, b: VNode) => number,
) {
  const all = layers.flat();
  // one pass: each group's members, path from the root, rank span and parent
  const info = new Map<string, { members: VNode[]; gPath: string[]; r0: number; r1: number }>();
  for (const v of all) {
    v.path.forEach((g, i) => {
      let x = info.get(g);
      if (!x) {
        info.set(g, (x = { members: [], gPath: v.path.slice(0, i + 1), r0: v.rank, r1: v.rank }));
      }
      x.members.push(v);
      x.r0 = Math.min(x.r0, v.rank);
      x.r1 = Math.max(x.r1, v.rank);
    });
  }
  const groups = [...info.keys()];
  if (!groups.length) {
    return;
  }
  // first and last index of each group in each layer
  const extent = layers.map((l) => {
    const m = new Map<string, [number, number]>();
    l.forEach((v, i) => {
      for (const g of v.path) {
        const e = m.get(g);
        if (e) {
          e[1] = i;
        } else {
          m.set(g, [i, i]);
        }
      }
    });
    return m;
  });
  const margin = gap * 0.5 + 6;
  const rank = groupRanks(layers);
  const L = (g: string) => `\0L${g}`;
  const R = (g: string) => `\0R${g}`;

  const pos = new Map<string, number>(all.map((v) => [v.id, v.pos]));
  for (const g of groups) {
    pos.set(L(g), -Infinity).set(R(g), -Infinity);
  }
  const out = new Map<string, [string, number][]>([...pos.keys()].map((k) => [k, []]));
  const indeg = new Map<string, number>([...pos.keys()].map((k) => [k, 0]));
  const add = (a: string, b: string, w: number) => {
    out.get(a)!.push([b, w]);
    indeg.set(b, indeg.get(b)! + 1);
  };

  for (const l of layers) {
    for (let i = 1; i < l.length; i++) {
      add(l[i - 1].id, l[i].id, sep(l[i - 1], l[i]));
    }
  }

  for (const [g, { members, gPath, r0, r1 }] of info) {
    let lo = Infinity;
    let hi = -Infinity;
    for (const u of members) {
      // g's frame and the frames of the groups between g and u
      const within = u.path.slice(u.path.indexOf(g));
      const left = u.oExt / 2 + within.reduce((t, h) => t + inset.low(h), 0);
      const right = u.oExt / 2 + within.reduce((t, h) => t + inset.high(h), 0);
      add(L(g), u.id, left);
      add(u.id, R(g), right);
      lo = Math.min(lo, u.pos - left);
      hi = Math.max(hi, u.pos + right);
    }
    const mid = (lo + hi) / 2;
    // which side of g a non-member's block belongs on, when the order is fixed
    const fixedSide = (v: VNode): boolean | undefined => {
      const k = gPath.findIndex((p, i) => v.path[i] !== p);
      const other = v.path[k];
      return other === undefined ? undefined : rank.get(other)! < rank.get(gPath[k])!;
    };
    for (let r = r0; r <= r1; r++) {
      const l = layers[r];
      const here = extent[r].get(g);
      let split: [number, number];
      if (here) {
        split = [here[0] - 1, here[1] + 1];
      } else {
        // no member here: split the layer between "before" and "after"
        let lowS = 0;
        let highS = l.length;
        l.forEach((v, i) => {
          const s = fixedSide(v);
          if (s === true) {
            lowS = Math.max(lowS, i + 1);
          }
          if (s === false) {
            highS = Math.min(highS, i);
          }
        });
        let s = lowS;
        while (s < highS && l[s].pos < mid) {
          s++;
        }
        split = [s - 1, s];
      }
      const [b, a] = split;
      if (b >= 0) {
        add(l[b].id, L(g), l[b].oExt / 2 + margin);
      }
      if (a < l.length) {
        add(R(g), l[a].id, l[a].oExt / 2 + margin);
      }
    }
  }

  // sibling groups whose rank spans overlap keep a margin between their boxes
  const siblings = new Map<string, string[]>();
  for (const [g, x] of info) {
    const p = x.gPath.slice(0, -1).join('\0');
    siblings.set(p, [...(siblings.get(p) ?? []), g]);
  }
  for (const sib of siblings.values()) {
    for (const g of sib) {
      for (const h of sib) {
        const [a, b] = [info.get(g)!, info.get(h)!];
        if (rank.get(g)! >= rank.get(h)! || a.r1 < b.r0 || b.r1 < a.r0) {
          continue;
        }
        add(R(g), L(h), margin);
      }
    }
  }

  // longest path in topological order; on a cycle, release the least-blocked node
  const queue = [...indeg].filter(([, d]) => d === 0).map(([k]) => k);
  const done = new Set<string>();
  while (done.size < pos.size) {
    if (!queue.length) {
      let pick = '';
      let best = Infinity;
      for (const [k, d] of indeg) {
        if (!done.has(k) && d < best) {
          [pick, best] = [k, d];
        }
      }
      queue.push(pick);
    }
    const k = queue.pop()!;
    if (done.has(k)) {
      continue;
    }
    done.add(k);
    for (const [to, w] of out.get(k)!) {
      if (done.has(to)) {
        continue;
      }
      pos.set(to, Math.max(pos.get(to)!, pos.get(k)! + w));
      indeg.set(to, indeg.get(to)! - 1);
      if (indeg.get(to) === 0) {
        queue.push(to);
      }
    }
  }
  for (const v of all) {
    v.pos = pos.get(v.id)!;
  }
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

const isHorizontal = (dir: Direction) => dir === 'right' || dir === 'left';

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

interface RankEdge {
  from: string;
  to: string;
  idx: number;
  reversed: boolean;
  /** minimum rank distance */
  len?: number;
  /** from a placement prop: ranks the nodes, but is not drawn */
  hidden?: boolean;
  /** the node whose placement prop made this edge */
  byNode?: string;
}

/**
 * A placement that loses to the edges (`a -> b` and `b [left-of: a]` in a
 * left-to-right diagram) gets a warning instead of failing silently.
 */
function checkPlacements(d: Diagram, placed: ReturnType<typeof placements>, rank: Map<string, number>): void {
  const bad: [string, string][] = [];
  for (const e of placed.edges) {
    if (rank.get(e.to)! <= rank.get(e.from)!) {
      bad.push([e.byNode!, e.from === e.byNode ? e.to : e.from]);
    }
  }
  for (const [id, [anchor]] of placed.order) {
    if (rank.get(id) !== rank.get(anchor)) {
      bad.push([id, anchor]);
    }
  }
  for (const [id, anchor] of placed.same) {
    if (rank.get(id) !== rank.get(anchor)) {
      bad.push([id, anchor]);
    }
  }
  for (const [id, anchor] of bad) {
    const n = d.nodes.get(id)!;
    const key = placementOf(effectiveProps(d, n))?.[0];
    if (!n.ref || !key) {
      continue;
    }
    const line = propLine(n, key)! + 1;
    const message = `${id} [${key}: ${anchor}] cannot be met: the edges between them run the other way, and the edges win`;
    if (!d.diagnostics.some((x) => x.line === line && x.message === message)) {
      d.diagnostics.push({ line, message, severity: 'warning' });
    }
  }
}

/**
 * Placement props, turned into what the ranking understands. Along the rank
 * axis (`right-of` in a left-to-right diagram) a node goes one rank past its
 * anchor: a hidden edge. Across it (`below` there) the node shares the
 * anchor's rank and sits right after it (+1) or before it (-1). `rank` only
 * shares the rank. Unknown ids and self references are skipped; lint reports them.
 */
function placements(
  d: Diagram,
  nodes: Map<string, LaidNode>,
  dir: Direction,
): { edges: RankEdge[]; order: Map<string, [string, number]>; same: string[][] } {
  const edges: RankEdge[] = [];
  const order = new Map<string, [string, number]>();
  const same: string[][] = [];
  const horiz = isHorizontal(dir);
  // the screen direction that is "one rank further"
  const forward = { right: 'right-of', left: 'left-of', down: 'below', up: 'above' }[dir];
  const back = { right: 'left-of', left: 'right-of', down: 'above', up: 'below' }[dir];
  for (const n of nodes.values()) {
    const p = placementOf(effectiveProps(d, n.decl));
    if (!p) {
      continue;
    }
    const [key, anchor] = p;
    if (anchor === n.id || !nodes.has(anchor)) {
      continue;
    }
    const edge = { idx: -1, reversed: false, len: 1, hidden: true, byNode: n.id };
    if (key === forward) {
      edges.push({ from: anchor, to: n.id, ...edge });
    } else if (key === back) {
      edges.push({ from: n.id, to: anchor, ...edge });
    } else if (key === 'rank') {
      same.push([n.id, anchor]);
    }
    // the order axis runs down (left-to-right diagrams) or right (top-to-bottom ones)
    else {
      order.set(n.id, [anchor, key === (horiz ? 'below' : 'right-of') ? 1 : -1]);
    }
  }
  return { edges, order, same };
}

/**
 * Pull each set onto one rank (the deepest of its members), then push
 * successors down again so every edge still points forward. Edges inside a
 * set are ignored: the set wins.
 */
function alignRanks(rank: Map<string, number>, edges: RankEdge[], sets: string[][]): void {
  const setOf = new Map<string, number>();
  sets.forEach((s, i) => s.forEach((id) => setOf.set(id, i)));
  for (let round = 0; round < 50; round++) {
    let changed = false;
    for (const s of sets) {
      const r = Math.max(...s.map((id) => rank.get(id)!));
      for (const id of s) {
        if (rank.get(id) !== r) {
          rank.set(id, r);
          changed = true;
        }
      }
    }
    for (const e of edges) {
      const [u, v] = e.reversed ? [e.to, e.from] : [e.from, e.to];
      if (setOf.has(u) && setOf.get(u) === setOf.get(v)) {
        continue;
      }
      const need = rank.get(u)! + (e.len ?? 1);
      if (rank.get(v)! < need) {
        rank.set(v, need);
        changed = true;
      }
    }
    if (!changed) {
      return;
    }
  }
}

/**
 * `align` along the order axis: each aligned node or group moves as one block
 * so its edge (or centre) sits on the mean line of its set. A group's own
 * members (`within`) that share a rank move together as one row, so each row
 * lines up like a line of text. Returns the moved vnodes, which stay pinned
 * while the rest of the layout follows them.
 */
function alignOrder(aligns: Align[], vnodes: Map<string, VNode>): Set<VNode> {
  const moved = new Set<VNode>();
  // a group id stands for every vnode inside it
  const inGroup = new Map<string, VNode[]>();
  if (aligns.length) {
    for (const v of vnodes.values()) {
      for (const g of v.path) {
        inGroup.get(g)?.push(v) ?? inGroup.set(g, [v]);
      }
    }
  }
  for (const { side, ids, within } of aligns) {
    let units = ids
      .map((id) => (vnodes.has(id) ? [vnodes.get(id)!] : (inGroup.get(id) ?? [])))
      .filter((u) => u.some((v) => v.real));
    if (within) {
      units = rows(units);
    }
    if (units.length < 2) {
      continue;
    }
    const anchor = (u: VNode[]) => {
      const real = u.filter((v) => v.real);
      const lo = Math.min(...real.map((v) => v.pos - v.oExt / 2));
      const hi = Math.max(...real.map((v) => v.pos + v.oExt / 2));
      return side === 'left' || side === 'top' ? lo : side === 'right' || side === 'bottom' ? hi : (lo + hi) / 2;
    };
    const anchors = units.map(anchor);
    const line = anchors.reduce((a, b) => a + b, 0) / anchors.length;
    units.forEach((u, i) => {
      for (const v of u) {
        v.pos += line - anchors[i];
        moved.add(v);
      }
    });
  }
  return moved;
}

/** units that share a rank, joined into one: the rows of a group's members */
function rows(units: VNode[][]): VNode[][] {
  const out: VNode[][] = [];
  for (const u of units) {
    const ranks = new Set(u.filter((v) => v.real).map((v) => v.rank));
    const hit = out.filter((o) => o.some((v) => v.real && ranks.has(v.rank)));
    out.splice(0, out.length, ...out.filter((o) => !hit.includes(o)), [...hit.flat(), ...u]);
  }
  return out;
}

/** `align top a b` in a down diagram: the nodes of one rank share their top edge */
function alignInRank(aligns: Align[], nodes: Map<string, LaidNode>, rank: Map<string, number>): void {
  for (const { side, ids } of aligns) {
    const [key, len] = side === 'top' || side === 'bottom' ? (['y', 'h'] as const) : (['x', 'w'] as const);
    for (const ns of nodesByRank(ids, nodes, rank)) {
      if (side === 'top' || side === 'left') {
        const lo = Math.min(...ns.map((n) => n[key]));
        ns.forEach((n) => (n[key] = lo));
      } else {
        const hi = Math.max(...ns.map((n) => n[key] + n[len]));
        ns.forEach((n) => (n[key] = hi - n[len]));
      }
    }
  }
}

const even = (n: number, min = 0) => Math.ceil(Math.max(n, min) / 2) * 2;

/** Snap step for editors, in diagram units. The `grid: true` pattern is drawn every 2 steps. */
export const GRID = 12;

function breakCycles(ids: string[], edges: { from: string; to: string; reversed: boolean }[]) {
  const out = new Map<string, typeof edges>();
  for (const id of ids) {
    out.set(id, []);
  }
  for (const e of edges) {
    out.get(e.from)!.push(e);
  }
  const state = new Map<string, number>(); // 1 = on stack, 2 = done
  const visit = (start: string) => {
    const stack: [string, number][] = [[start, 0]];
    state.set(start, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const list = out.get(top[0])!;
      if (top[1] >= list.length) {
        state.set(top[0], 2);
        stack.pop();
        continue;
      }
      const e = list[top[1]++];
      const s = state.get(e.to);
      if (s === 1) {
        e.reversed = true;
      } else if (!s) {
        state.set(e.to, 1);
        stack.push([e.to, 0]);
      }
    }
  };
  for (const id of ids) {
    if (!state.get(id)) {
      visit(id);
    }
  }
}

function assignRanks(ids: string[], edges: RankEdge[]): Map<string, number> {
  const out = new Map<string, [string, number][]>();
  const indeg = new Map<string, number>();
  const inc = new Map<string, string[]>();
  for (const id of ids) {
    out.set(id, []);
    inc.set(id, []);
    indeg.set(id, 0);
  }
  for (const e of edges) {
    const [u, v] = e.reversed ? [e.to, e.from] : [e.from, e.to];
    out.get(u)!.push([v, e.len ?? 1]);
    inc.get(v)!.push(u);
    indeg.set(v, indeg.get(v)! + 1);
  }
  const rank = new Map<string, number>();
  const queue = ids.filter((id) => indeg.get(id) === 0);
  const topo: string[] = [];
  for (const id of queue) {
    rank.set(id, 0);
  }
  while (queue.length) {
    const u = queue.shift()!;
    topo.push(u);
    for (const [v, len] of out.get(u)!) {
      rank.set(v, Math.max(rank.get(v) ?? 0, rank.get(u)! + len));
      indeg.set(v, indeg.get(v)! - 1);
      if (indeg.get(v) === 0) {
        queue.push(v);
      }
    }
  }
  for (const id of ids) {
    if (!rank.has(id)) {
      rank.set(id, 0);
    }
  }
  // pull source nodes towards their successors to avoid long edges
  for (let i = topo.length - 1; i >= 0; i--) {
    const u = topo[i];
    const o = out.get(u)!;
    if (!o.length || inc.get(u)!.length) {
      continue;
    }
    rank.set(u, Math.max(0, Math.min(...o.map(([v, len]) => rank.get(v)! - len))));
  }
  return rank;
}

function orderLayers(
  layers: VNode[][],
  preds: Map<string, [string, number][]>,
  succs: Map<string, [string, number][]>,
  attach: Map<string, [string, number]> = new Map(),
) {
  // this loop runs 24 sweeps over every layer: work on dense indices and
  // typed arrays rather than string-keyed maps
  const uid = new Map<string, number>();
  for (const l of layers) {
    for (const v of l) {
      v.u = uid.size;
      uid.set(v.id, v.u);
    }
  }
  const n = uid.size;
  const predU: number[][] = new Array(n);
  const succU: number[][] = new Array(n);
  for (const [id, u] of uid) {
    predU[u] = preds.get(id)!.map(([w]) => uid.get(w)!);
    succU[u] = succs.get(id)!.map(([w]) => uid.get(w)!);
  }
  const index = new Int32Array(n);
  const reindex = (l: VNode[]) => l.forEach((v, i) => (index[v.u] = i));
  const bary = new Float64Array(n);
  // which layer each node sits in, so pin only touches pairs in the current one
  const layerOf = new Int32Array(n);
  layers.forEach((l, r) => l.forEach((v) => (layerOf[v.u] = r)));
  const pins: [number, number, number][] = [];
  for (const [loose, [anchor, side]] of attach) {
    const lu = uid.get(loose);
    const au = uid.get(anchor);
    if (lu !== undefined && au !== undefined) {
      pins.push([lu, au, side]);
    }
  }
  /** attached nodes ride right after (or before) their partner; repeat so chains follow */
  const pin = (r: number) => {
    for (let pass = 0; pass < Math.min(attach.size, 8); pass++) {
      for (const [lu, au, side] of pins) {
        if (layerOf[lu] === r && layerOf[au] === r) {
          bary[lu] = bary[au] + side * 0.001;
        }
      }
    }
  };

  // initial: keep declaration order but cluster groups
  layers.forEach((l, r) => {
    l.forEach((v, i) => (bary[v.u] = i));
    pin(r);
    sortLayer(l, bary);
    reindex(l);
  });

  // count strictly crossing edge pairs between adjacent layers in O(E log V):
  // walk the edges by source (layer order) then target, and a Fenwick tree
  // over target positions counts earlier edges whose target lies further on
  const crossings = (): number => {
    let c = 0;
    for (let r = 0; r < layers.length - 1; r++) {
      const size = layers[r + 1].length;
      const tree = new Int32Array(size + 1);
      let seen = 0;
      for (const v of layers[r]) {
        const ts = succU[v.u].map((w) => index[w]);
        if (ts.length > 1) {
          ts.sort((a, b) => a - b);
        }
        // edges sharing a source never cross: count them all before adding any
        for (const t of ts) {
          let le = 0;
          for (let i = t + 1; i > 0; i -= i & -i) {
            le += tree[i];
          }
          c += seen - le;
        }
        for (const t of ts) {
          for (let i = t + 1; i <= size; i += i & -i) {
            tree[i]++;
          }
        }
        seen += ts.length;
      }
    }
    return c;
  };
  let best = layers.map((l) => [...l]);
  let bestC = crossings();
  for (let iter = 0; iter < 24 && bestC > 0; iter++) {
    const down = iter % 2 === 0;
    const nbs = down ? predU : succU;
    for (let k = 1; k < layers.length; k++) {
      const r = down ? k : layers.length - 1 - k;
      const layer = layers[r];
      for (const v of layer) {
        const nb = nbs[v.u];
        let s = 0;
        for (const w of nb) {
          s += index[w];
        }
        bary[v.u] = nb.length ? s / nb.length : index[v.u];
      }
      pin(r);
      sortLayer(layer, bary);
      reindex(layer);
    }
    const c = crossings();
    if (c < bestC) {
      bestC = c;
      best = layers.map((l) => [...l]);
    }
  }
  best.forEach((l, i) => (layers[i] = l));
  alignGroupOrder(layers);
}

/**
 * Sibling groups must sit in the same order on every layer: if one layer has
 * A before B and another B before A, the group bands push each other apart
 * forever and the diagram grows thousands of pixels tall. Rank each group by
 * its mean relative position, then reassign group blocks to the slots they
 * already occupy in that order (loose nodes stay put).
 */
function alignGroupOrder(layers: VNode[][]) {
  const ranks = groupRanks(layers);
  if (!ranks.size) {
    return;
  }
  const rank = (g: string) => ranks.get(g)!;
  const reorder = (seg: VNode[], depth: number): VNode[] => {
    // split into entities: a run of nodes sharing path[depth], or one loose node
    const ents: { g?: string; nodes: VNode[] }[] = [];
    for (const v of seg) {
      const g = v.path[depth];
      const last = ents[ents.length - 1];
      if (g !== undefined && last?.g === g) {
        last.nodes.push(v);
      } else {
        ents.push({ g, nodes: [v] });
      }
    }
    const slots = ents.map((e, i) => (e.g !== undefined ? i : -1)).filter((i) => i >= 0);
    const sorted = slots.map((i) => ents[i]).sort((a, b) => rank(a.g!) - rank(b.g!));
    slots.forEach((slot, k) => (ents[slot] = sorted[k]));
    return ents.flatMap((e) => (e.g !== undefined ? reorder(e.nodes, depth + 1) : e.nodes));
  };
  for (let r = 0; r < layers.length; r++) {
    layers[r] = reorder(layers[r], 0);
  }
}

/** Sort a layer by barycentre (indexed by `VNode.u`) while keeping members of each group contiguous. */
function sortLayer(layer: VNode[], bary: Float64Array) {
  // decorate once so the comparator does no map lookups or allocation
  if (layer.every((v) => !v.path.length)) {
    const keyed = layer.map((v, orig) => ({ v, orig, b: bary[v.u] }));
    keyed.sort((ka, kb) => ka.b - kb.b || ka.orig - kb.orig);
    keyed.forEach((k, i) => (layer[i] = k.v));
    return;
  }
  const groupAvg = new Map<string, number>();
  const sums = new Map<string, [number, number]>();
  for (const v of layer) {
    for (const g of v.path) {
      const s = sums.get(g) ?? [0, 0];
      s[0] += bary[v.u];
      s[1]++;
      sums.set(g, s);
    }
  }
  for (const [g, [s, c]] of sums) {
    groupAvg.set(g, s / c);
  }
  const keyed = layer.map((v, orig) => ({
    v,
    orig,
    ent: [...v.path, v.id],
    val: [...v.path.map((g) => groupAvg.get(g)!), bary[v.u]],
  }));
  keyed.sort((ka, kb) => {
    const n = Math.max(ka.ent.length, kb.ent.length);
    for (let i = 0; i < n; i++) {
      if (ka.ent[i] === kb.ent[i]) {
        continue;
      }
      const va = ka.val[i] ?? 0;
      const vb = kb.val[i] ?? 0;
      if (va !== vb) {
        return va - vb;
      }
      // tie: keep stable by first appearance of the entity
      return ka.orig - kb.orig;
    }
    return ka.orig - kb.orig;
  });
  keyed.forEach((k, i) => (layer[i] = k.v));
}

/**
 * Weighted least squares placement with minimum separations:
 * minimise Σ w_i (p_i - d_i)^2  subject to  p_{i+1} - p_i >= s_i  (pool adjacent violators).
 */
export function isotonic(d: number[], w: number[], seps: number[]): number[] {
  const n = d.length;
  const S = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    S[i] = S[i - 1] + seps[i - 1];
  }
  const blocks: { sum: number; w: number; start: number; end: number }[] = [];
  for (let i = 0; i < n; i++) {
    blocks.push({ sum: (d[i] - S[i]) * w[i], w: w[i], start: i, end: i });
    while (blocks.length > 1) {
      const b = blocks[blocks.length - 1];
      const a = blocks[blocks.length - 2];
      if (a.sum / a.w <= b.sum / b.w) {
        break;
      }
      blocks.splice(blocks.length - 2, 2, { sum: a.sum + b.sum, w: a.w + b.w, start: a.start, end: b.end });
    }
  }
  const out = new Array(n);
  for (const b of blocks) {
    for (let i = b.start; i <= b.end; i++) {
      out[i] = b.sum / b.w + S[i];
    }
  }
  return out;
}

function overlaps(a: Box, b: Box, margin: number) {
  return a.x < b.x + b.w + margin && b.x < a.x + a.w + margin && a.y < b.y + b.h + margin && b.y < a.y + a.h + margin;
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

/**
 * The header text of a group: its label (bold, left) and `meta` (right) on
 * the first line. Font sizes match `renderGroup`.
 */
export function groupHeadText(
  g: GroupDecl,
  theme: Theme,
  measure: Measure,
): { text: string; width: (l: string) => number; meta: number; lineHeight: number } {
  const p = g.props;
  const { size, weight, caps, spacing, mono } = groupFont(g, theme);
  const width = (l: string) => richW(l, size, weight, mono, measure, caps, spacing);
  const meta = p.meta ? richW(p.meta, theme.fontSize * 0.82, 400, theme.mono, measure) : 0;
  return { text: g.label, width, meta, lineHeight: Math.round(linesHeight(g.label.split('\n'), size) * 10) / 10 };
}

/** a group label's font: `font-size`, `font-weight`, `italic` and `caps` */
export function groupFont(g: GroupDecl, theme: Theme): TextFont & { caps: boolean; spacing: number } {
  const caps = bool(g.props.caps, false);
  const font = textFont(g.props, theme.fontSize * 0.82, 600, theme);
  const size = caps ? font.size * 0.92 : font.size;
  return {
    ...font,
    size,
    caps,
    spacing: size * (caps ? 0.1 : 0.02),
  };
}

/** room for the header text: the label starts and the meta ends this far in */
const HEAD_INSET = GROUP_PAD - 4;
const META_GAP = 12;

/**
 * Groups wrap their members. A label that does not fit widens the group into
 * the free space to its right, then to its left, like a node grows to fit its
 * label. When neighbours leave too little room, the label wraps and the header
 * grows upward.
 */
function fitGroupHead(
  d: Diagram,
  gid: string,
  box: Box,
  nodes: Map<string, LaidNode>,
  laid: Map<string, Box>,
  theme: Theme,
  measure: Measure,
): { lines: string[]; header: number; lineHeight: number } | undefined {
  const g = d.groups.get(gid)!;
  if (!g.label) {
    return;
  }
  const head = groupHeadText(g, theme, measure);
  const labelW = Math.max(...head.text.split('\n').map(head.width));
  const need = 2 * HEAD_INSET + labelW + (head.meta ? head.meta + META_GAP : 0);
  if (need <= box.w && !head.text.includes('\n')) {
    return;
  }
  if (need > box.w) {
    // the free strip left and right of the group, at the group's height
    const inside = (gr: string | undefined) => groupPath(d, gr).includes(gid);
    const others: Box[] = [];
    // a node in a group not laid out yet stands for that group's box, and this
    // group's own ancestors will wrap it too: pad per level on either side
    const own = groupPath(d, gid);
    const padded = (b: Box, path: string[], self: number) => {
      const c = commonDepth(path, own);
      const levels = [...path.slice(c, path.length - self), ...own.slice(c, own.length - 1)];
      const pad = levels.reduce((t, l) => {
        const p = groupPadding(d, l, GROUP_PAD);
        return t + Math.max(p.top, p.right, p.bottom, p.left);
      }, 0);
      others.push({ x: b.x - pad, y: b.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad });
    };
    for (const n of nodes.values()) {
      const path = groupPath(d, n.decl.group);
      if (!path.includes(gid)) {
        padded(n, path, 0);
      }
    }
    // a laid group's box already holds its own padding
    for (const [cid, b] of laid) {
      if (!inside(cid) && !own.includes(cid)) {
        padded(b, groupPath(d, cid), 1);
      }
    }
    const m = GROUP_PAD / 2;
    let lo = -Infinity;
    let hi = Infinity;
    for (const o of others) {
      if (o.y >= box.y + box.h + m || o.y + o.h <= box.y - m) {
        continue;
      }
      if (o.x + o.w <= box.x + 1) {
        lo = Math.max(lo, o.x + o.w + m);
      } else if (o.x >= box.x + box.w - 1) {
        hi = Math.min(hi, o.x - m);
      }
    }
    const extra = need - box.w;
    const right = Math.max(0, Math.min(extra, hi - box.x - box.w));
    const left = Math.max(0, Math.min(extra - right, box.x - lo));
    box.x = Math.floor(box.x - left);
    box.w = Math.ceil(box.w + left + right);
  }
  const room = box.w - 2 * HEAD_INSET - (head.meta ? head.meta + META_GAP : 0);
  const wrapped = wrapText(head.text, Math.max(room, 40), head.width);
  if (wrapped.length === 1) {
    return;
  }
  const grow = (wrapped.length - 1) * head.lineHeight;
  box.y -= grow;
  box.h += grow;
  return { lines: wrapped, header: GROUP_HEADER + grow, lineHeight: head.lineHeight };
}

function layoutGroups(d: Diagram, nodes: Map<string, LaidNode>, theme: Theme, measure: Measure): LaidGroup[] {
  const depth = (id: string) => groupPath(d, id).length;
  const ids = [...d.groups.keys()].sort((a, b) => depth(b) - depth(a));
  const boxes = new Map<string, Box>();
  const out: LaidGroup[] = [];
  for (const gid of ids) {
    const members: Box[] = [];
    for (const n of nodes.values()) {
      if (n.decl.group === gid) {
        members.push(n);
      }
    }
    for (const [cid, b] of boxes) {
      if (d.groups.get(cid)!.parent === gid) {
        members.push(b);
      }
    }
    if (!members.length) {
      continue;
    }
    const pad = groupPadding(d, gid, GROUP_PAD);
    const x0 = Math.min(...members.map((b) => b.x)) - pad.left;
    const y0 = Math.min(...members.map((b) => b.y)) - pad.top - GROUP_HEADER;
    const x1 = Math.max(...members.map((b) => b.x + b.w)) + pad.right;
    const y1 = Math.max(...members.map((b) => b.y + b.h)) + pad.bottom;
    const box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    const head = fitGroupHead(d, gid, box, nodes, boxes, theme, measure);
    boxes.set(gid, box);
    const g = d.groups.get(gid)!;
    out.push({
      id: gid,
      decl: g,
      depth: depth(gid),
      ...box,
      ...head,
      style: resolveGroupStyle({ ...g, props: effectiveProps(d, g) }, theme),
    });
  }
  return out.sort((a, b) => a.depth - b.depth);
}

/** the box around nodes, groups, edges (samples and labels) and panels; null when empty */
function extent(nodes: Map<string, LaidNode>, groups: LaidGroup[], edges: LaidEdge[], panels: LaidPanel[]): Box | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const add = (b: Point & { w?: number; h?: number }) => {
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + (b.w ?? 0));
    y1 = Math.max(y1, b.y + (b.h ?? 0));
  };
  for (const n of nodes.values()) {
    add(n);
  }
  for (const g of groups) {
    add(g);
  }
  for (const e of edges) {
    for (const p of e.samples) {
      add(p);
    }
    if (e.label) {
      add(e.label);
    }
  }
  for (const p of panels) {
    add(p.box);
  }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

function computeBounds(
  box: Box | null,
  d: Diagram,
  theme: Theme,
  measure: Measure,
): { bounds: Box; decor: Layout['decor'] } {
  const empty = d.panels.length ? 0 : 100;
  let [x0, y0, x1, y1] = box ? [box.x, box.y, box.x + box.w, box.y + box.h] : [0, 0, empty, empty];
  const pad = size(d.settings.padding, 24);
  x0 -= pad;
  y0 -= pad;
  x1 += pad;
  y1 += pad;
  const head = titleBlock(d, theme);
  if (head) {
    y0 -= head.h;
    if (d.settings.title) {
      x1 = Math.max(
        x1,
        x0 + pad + segsW(parseInline(d.settings.title), head.titleSize, theme.mono, measure, 650) + pad,
      );
    }
    if (d.settings.subtitle) {
      x1 = Math.max(x1, x0 + pad + segsW(parseInline(d.settings.subtitle), head.subSize, theme.mono, measure) + pad);
    }
  }
  // plugin decorations (footers, …) stack below the diagram and above the title
  const decor: Layout['decor'] = [];
  for (const dec of registry.decorations) {
    const v = d.settings[dec.setting];
    if (!v) {
      continue;
    }
    const r = dec.measure(v, theme, measure, d);
    if (!r) {
      continue;
    }
    if (r.w) {
      x1 = Math.max(x1, x0 + pad * 2 + r.w);
    }
    if (r.bottom) {
      decor.push({ name: dec.name, value: v, area: { x: x0, y: y1, w: 0, h: r.bottom } });
      y1 += r.bottom;
    }
    if (r.top) {
      y0 -= r.top;
      decor.push({ name: dec.name, value: v, area: { x: x0, y: y0, w: 0, h: r.top } });
    }
  }
  const bounds = { x: Math.floor(x0), y: Math.floor(y0), w: Math.ceil(x1 - x0), h: Math.ceil(y1 - y0) };
  for (const dc of decor) {
    dc.area.x = bounds.x;
    dc.area.w = bounds.w;
  }
  return { bounds, decor };
}

export const PANEL_PAD = 16;

/** height of a panel's title row: the capitals (about 0.74 fs) plus a PANEL_PAD-sized gap to the content */
export const panelHead = (label: string | undefined, fs: number): number => (label ? fs * 1.95 : 0);

/** what a panel plugin gets in `measure`, `render` and `handles` */
export function panelCtx(decl: PanelDecl, offsets: PanelCtx['offsets'], theme: Theme, measure: Measure): PanelCtx {
  // `font-size` on a panel scales all of its text
  return { theme, measure, fs: posNum(decl.props['font-size']) ?? theme.fontSize, props: decl.props, offsets };
}

/**
 * Size every panel and place it next to the graph: `panels: row` (default,
 * left to right), `column` (stacked below), `grid` (graph is the first cell)
 * or `wrap` (graph on top, panels in rows as wide as the graph).
 */
function placePanels(d: Diagram, theme: Theme, measure: Measure, graph: Box | null): LaidPanel[] {
  const out: LaidPanel[] = [];
  for (const decl of d.panels) {
    const kind = registry.panels.get(decl.kind);
    if (!kind) {
      continue;
    }
    const offsets = d.layout.panels?.[decl.id]?.parts ?? {};
    const ctx = panelCtx(decl, offsets, panelTheme(theme, decl.props, d.themes), measure);
    const c = decl.failed ? { w: 0, h: 0 } : kind.measure(decl.data, ctx);
    const head = panelHead(decl.label, ctx.fs);
    const tf = textFont(decl.props, ctx.fs, 650, theme);
    const tw = decl.label ? richW(decl.label, ctx.fs * 1.05, tf.weight, tf.mono, measure) : 0;
    // even sizes, so a centre snapped to the grid is still a whole number
    // `width` / `height` make the frame at least that big; the content keeps its own size
    const w = even(Math.max(c.w, tw) + PANEL_PAD * 2, posNum(decl.props.width));
    const h = even(c.h + head + PANEL_PAD * 2, posNum(decl.props.height));
    const inner = { x: 0, y: 0, w: w - PANEL_PAD * 2, h: decl.props.height ? h - head - PANEL_PAD * 2 : c.h };
    // handles are only for the editor: ask the plugin on first read, after the box is placed
    let handles: PanelHandle[] | undefined;
    out.push({
      decl,
      box: { x: 0, y: 0, w, h },
      inner,
      offsets,
      ctx,
      get handles() {
        return (handles ??= (!decl.failed && kind.handles?.(decl.data, inner, ctx)) || []);
      },
    });
  }
  if (!out.length) {
    return out;
  }
  const gap = size(d.settings['panel-gap'], 48);
  const mode = d.settings.panels ?? 'row';
  const cells: Box[] = [...(graph ? [graph] : []), ...out.map((p) => p.box)];
  const ox = graph?.x ?? 0;
  const oy = graph?.y ?? 0;
  if (mode === 'wrap') {
    // graph on top, panels in source order filling rows as wide as the graph
    const limit = Math.max(graph?.w ?? 0, ...out.map((p) => p.box.w), 1200);
    let x = 0;
    let y = graph ? graph.h + gap : 0;
    let rowH = 0;
    for (const p of out) {
      if (x > 0 && x + p.box.w > limit) {
        x = 0;
        y += rowH + gap;
        rowH = 0;
      }
      p.box.x = Math.round(ox + x);
      p.box.y = Math.round(oy + y);
      x += p.box.w + gap;
      rowH = Math.max(rowH, p.box.h);
    }
  }
  const cols = mode === 'column' ? 1 : mode === 'grid' ? Math.ceil(Math.sqrt(cells.length)) : cells.length;
  const colW: number[] = [];
  const rowH: number[] = [];
  cells.forEach((c, i) => {
    const r = Math.floor(i / cols);
    const k = i % cols;
    colW[k] = Math.max(colW[k] ?? 0, c.w);
    rowH[r] = Math.max(rowH[r] ?? 0, c.h);
  });
  const sum = (xs: number[], n: number) => xs.slice(0, n).reduce((a, b) => a + b, 0) + n * gap;
  cells.forEach((c, i) => {
    if ((graph && i === 0) || mode === 'wrap') {
      return;
    }
    c.x = Math.round(ox + sum(colW, i % cols));
    c.y = Math.round(oy + sum(rowH, Math.floor(i / cols)));
  });
  for (const p of out) {
    // `layout { flow at x y }` pins a panel like a node
    const at = d.layout.panels?.[p.decl.id]?.at;
    if (at) {
      p.box.x = at.x;
      p.box.y = at.y;
    }
    p.inner.x = p.box.x + PANEL_PAD;
    p.inner.y = p.box.y + PANEL_PAD + panelHead(p.decl.label, p.ctx.fs);
  }
  return out;
}
