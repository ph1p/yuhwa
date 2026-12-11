/** Group frames, diagram bounds and panel placement. */
import type {
  Box,
  Diagram,
  GroupDecl,
  PanelDecl,
  LaidEdge,
  LaidGroup,
  LaidNode,
  LaidPanel,
  Layout,
  PanelHandle,
  Point,
} from './types.ts';
import { bool, seriesTone, type Theme } from './theme.ts';
import { startMeasure, type Measure } from './measure.ts';
import {
  effectiveProps,
  panelTheme,
  posNum,
  size,
  resolveGroupStyle,
  textFont,
  type TextFont,
  groupPadding,
  groupPath,
} from './style.ts';
import { lineHeight as linesHeight, parseInline, richW, segsW } from './inline.ts';
import { registry, type PanelCtx } from './plugin.ts';
import { GROUP_PAD, GROUP_HEADER, commonDepth, wrapText, titleBlock, even } from './metrics.ts';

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

/** group boxes round their members; `skip` leaves out groups laid out another way (lanes) */
export function layoutGroups(
  d: Diagram,
  nodes: Map<string, LaidNode>,
  theme: Theme,
  measure: Measure,
  skip: (g: string) => boolean = () => false,
): LaidGroup[] {
  const depth = (id: string) => groupPath(d, id).length;
  const ids = [...d.groups.keys()].filter((g) => !skip(g)).sort((a, b) => depth(b) - depth(a));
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
export function extent(
  nodes: Map<string, LaidNode>,
  groups: LaidGroup[],
  edges: LaidEdge[],
  panels: LaidPanel[],
): Box | null {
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

export function computeBounds(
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
    // the title is start-anchored: the frame holds a fallback font too
    const tm = startMeasure(measure);
    if (d.settings.title) {
      x1 = Math.max(x1, x0 + pad + segsW(parseInline(d.settings.title), head.titleSize, theme.mono, tm, 650) + pad);
    }
    if (d.settings.subtitle) {
      x1 = Math.max(x1, x0 + pad + segsW(parseInline(d.settings.subtitle), head.subSize, theme.mono, tm) + pad);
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
  const fs = posNum(decl.props['font-size']) ?? theme.fontSize;
  const w = posNum(decl.props.width);
  return {
    theme,
    measure,
    fs,
    props: decl.props,
    offsets,
    width: w && Math.max(0, w - PANEL_PAD * 2),
    series: (k, tone) => seriesTone(theme, k, tone),
  };
}

/**
 * Size every panel and place it next to the graph: `panels: row` (default,
 * left to right), `column` (stacked below), `grid` (graph is the first cell)
 * or `wrap` (graph on top, panels in rows as wide as the graph).
 */
export function placePanels(d: Diagram, theme: Theme, measure: Measure, graph: Box | null, grid = 0): LaidPanel[] {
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
    } else if (grid) {
      p.box.x = Math.round((p.box.x + p.box.w / 2) / grid) * grid - p.box.w / 2;
      p.box.y = Math.round((p.box.y + p.box.h / 2) / grid) * grid - p.box.h / 2;
    }
    p.inner.x = p.box.x + PANEL_PAD;
    p.inner.y = p.box.y + PANEL_PAD + panelHead(p.decl.label, p.ctx.fs);
  }
  return out;
}
