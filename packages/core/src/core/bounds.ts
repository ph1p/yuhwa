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
  group: GroupDecl,
  theme: Theme,
  measure: Measure,
): { text: string; width: (line: string) => number; meta: number; lineHeight: number } {
  const props = group.props;
  const { size, weight, caps, spacing, mono } = groupFont(group, theme);
  const width = (line: string) => richW(line, size, weight, mono, measure, caps, spacing);
  const meta = props.meta ? richW(props.meta, theme.fontSize * 0.82, 400, theme.mono, measure) : 0;
  return {
    text: group.label,
    width,
    meta,
    lineHeight: Math.round(linesHeight(group.label.split('\n'), size) * 10) / 10,
  };
}

/** a group label's font: `font-size`, `font-weight`, `italic` and `caps` */
export function groupFont(group: GroupDecl, theme: Theme): TextFont & { caps: boolean; spacing: number } {
  const caps = bool(group.props.caps, false);
  const font = textFont(group.props, theme.fontSize * 0.82, 600, theme);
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
  diagram: Diagram,
  groupId: string,
  box: Box,
  nodes: Map<string, LaidNode>,
  laid: Map<string, Box>,
  theme: Theme,
  measure: Measure,
) {
  const group = diagram.groups.get(groupId)!;
  if (!group.label) {
    return;
  }
  const head = groupHeadText(group, theme, measure);
  const labelWidth = Math.max(...head.text.split('\n').map(head.width));
  const need = 2 * HEAD_INSET + labelWidth + (head.meta ? head.meta + META_GAP : 0);
  if (need <= box.w && !head.text.includes('\n')) {
    return;
  }
  if (need > box.w) {
    // the free strip left and right of the group, at the group's height
    const inside = (memberGroup: string | undefined) => groupPath(diagram, memberGroup).includes(groupId);
    const others: Box[] = [];
    // a node in a group not laid out yet stands for that group's box, and this
    // group's own ancestors will wrap it too: pad per level on either side
    const own = groupPath(diagram, groupId);
    const padded = (blocker: Box, path: string[], self: number) => {
      const shared = commonDepth(path, own);
      const levels = [...path.slice(shared, path.length - self), ...own.slice(shared, own.length - 1)];
      const pad = levels.reduce((total, level) => {
        const padding = groupPadding(diagram, level, GROUP_PAD);
        return total + Math.max(padding.top, padding.right, padding.bottom, padding.left);
      }, 0);
      others.push({ x: blocker.x - pad, y: blocker.y - pad, w: blocker.w + 2 * pad, h: blocker.h + 2 * pad });
    };
    for (const node of nodes.values()) {
      const path = groupPath(diagram, node.decl.group);
      if (!path.includes(groupId)) {
        padded(node, path, 0);
      }
    }
    // a laid group's box already holds its own padding
    for (const [childId, childBox] of laid) {
      if (!inside(childId) && !own.includes(childId)) {
        padded(childBox, groupPath(diagram, childId), 1);
      }
    }
    const margin = GROUP_PAD / 2;
    let leftLimit = -Infinity;
    let rightLimit = Infinity;
    for (const other of others) {
      if (other.y >= box.y + box.h + margin || other.y + other.h <= box.y - margin) {
        continue;
      }
      if (other.x + other.w <= box.x + 1) {
        leftLimit = Math.max(leftLimit, other.x + other.w + margin);
      } else if (other.x >= box.x + box.w - 1) {
        rightLimit = Math.min(rightLimit, other.x - margin);
      }
    }
    const extra = need - box.w;
    const right = Math.max(0, Math.min(extra, rightLimit - box.x - box.w));
    const left = Math.max(0, Math.min(extra - right, box.x - leftLimit));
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
  diagram: Diagram,
  nodes: Map<string, LaidNode>,
  theme: Theme,
  measure: Measure,
  skip: (groupId: string) => boolean = () => false,
): LaidGroup[] {
  const depths = new Map([...diagram.groups.keys()].map((id) => [id, groupPath(diagram, id).length]));
  const ids = [...diagram.groups.keys()]
    .filter((groupId) => !skip(groupId))
    .sort((first, second) => depths.get(second)! - depths.get(first)!);
  const boxes = new Map<string, Box>();
  const laid: LaidGroup[] = [];
  const nodesOf = new Map<string, Box[]>();
  for (const node of nodes.values()) {
    const group = node.decl.group;
    if (group !== undefined) {
      (nodesOf.get(group) ?? nodesOf.set(group, []).get(group)!).push(node);
    }
  }
  // laid child boxes by parent, in the order the children were laid (deepest first)
  const childBoxes = new Map<string, Box[]>();
  for (const groupId of ids) {
    const members: Box[] = [...(nodesOf.get(groupId) ?? []), ...(childBoxes.get(groupId) ?? [])];
    if (!members.length) {
      continue;
    }
    const pad = groupPadding(diagram, groupId, GROUP_PAD);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const member of members) {
      minX = Math.min(minX, member.x);
      minY = Math.min(minY, member.y);
      maxX = Math.max(maxX, member.x + member.w);
      maxY = Math.max(maxY, member.y + member.h);
    }
    minX -= pad.left;
    minY -= pad.top + GROUP_HEADER;
    maxX += pad.right;
    maxY += pad.bottom;
    const box = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    const head = fitGroupHead(diagram, groupId, box, nodes, boxes, theme, measure);
    boxes.set(groupId, box);
    const group = diagram.groups.get(groupId)!;
    if (group.parent !== undefined) {
      (childBoxes.get(group.parent) ?? childBoxes.set(group.parent, []).get(group.parent)!).push(box);
    }
    laid.push({
      id: groupId,
      decl: group,
      depth: depths.get(groupId)!,
      ...box,
      ...head,
      style: resolveGroupStyle({ ...group, props: effectiveProps(diagram, group) }, theme),
    });
  }
  return laid.sort((first, second) => first.depth - second.depth);
}

/** the box around nodes, groups, edges (samples and labels) and panels; null when empty */
export function extent(
  nodes: Map<string, LaidNode>,
  groups: LaidGroup[],
  edges: LaidEdge[],
  panels: LaidPanel[],
): Box | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (box: Point & { w?: number; h?: number }) => {
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + (box.w ?? 0));
    maxY = Math.max(maxY, box.y + (box.h ?? 0));
  };
  for (const node of nodes.values()) {
    add(node);
  }
  for (const group of groups) {
    add(group);
  }
  for (const edge of edges) {
    for (const point of edge.samples) {
      add(point);
    }
    if (edge.label) {
      add(edge.label);
    }
  }
  for (const panel of panels) {
    add(panel.box);
  }
  return Number.isFinite(minX) ? { x: minX, y: minY, w: maxX - minX, h: maxY - minY } : null;
}

export function computeBounds(
  box: Box | null,
  diagram: Diagram,
  theme: Theme,
  measure: Measure,
): { bounds: Box; decor: Layout['decor'] } {
  const empty = diagram.panels.length ? 0 : 100;
  let [left, top, right, bottom] = box ? [box.x, box.y, box.x + box.w, box.y + box.h] : [0, 0, empty, empty];
  const pad = size(diagram.settings.padding, 24);
  left -= pad;
  top -= pad;
  right += pad;
  bottom += pad;
  const head = titleBlock(diagram, theme);
  if (head) {
    top -= head.h;
    // the title is start-anchored: the frame holds a fallback font too
    const titleMeasure = startMeasure(measure);
    if (diagram.settings.title) {
      right = Math.max(
        right,
        left + pad + segsW(parseInline(diagram.settings.title), head.titleSize, theme.mono, titleMeasure, 650) + pad,
      );
    }
    if (diagram.settings.subtitle) {
      right = Math.max(
        right,
        left + pad + segsW(parseInline(diagram.settings.subtitle), head.subSize, theme.mono, titleMeasure) + pad,
      );
    }
  }
  // plugin decorations (footers, …) stack below the diagram and above the title
  const decor: Layout['decor'] = [];
  for (const decoration of registry.decorations) {
    const value = diagram.settings[decoration.setting];
    if (!value) {
      continue;
    }
    const space = decoration.measure(value, theme, measure, diagram);
    if (!space) {
      continue;
    }
    if (space.w) {
      right = Math.max(right, left + pad * 2 + space.w);
    }
    if (space.bottom) {
      decor.push({ name: decoration.name, value, area: { x: left, y: bottom, w: 0, h: space.bottom } });
      bottom += space.bottom;
    }
    if (space.top) {
      top -= space.top;
      decor.push({ name: decoration.name, value, area: { x: left, y: top, w: 0, h: space.top } });
    }
  }
  const bounds = { x: Math.floor(left), y: Math.floor(top), w: Math.ceil(right - left), h: Math.ceil(bottom - top) };
  for (const entry of decor) {
    entry.area.x = bounds.x;
    entry.area.w = bounds.w;
  }
  return { bounds, decor };
}

export const PANEL_PAD = 16;

/** height of a panel's title row: the capitals (about 0.74 fontSize) plus a PANEL_PAD-sized gap to the content */
export const panelHead = (label: string | undefined, fontSize: number): number => (label ? fontSize * 1.95 : 0);

/** what a panel plugin gets in `measure`, `render` and `handles` */
export function panelCtx(decl: PanelDecl, offsets: PanelCtx['offsets'], theme: Theme, measure: Measure): PanelCtx {
  // `font-size` on a panel scales all of its text
  const fontSize = posNum(decl.props['font-size']) ?? theme.fontSize;
  const width = posNum(decl.props.width);
  return {
    theme,
    measure,
    fs: fontSize,
    props: decl.props,
    offsets,
    width: width && Math.max(0, width - PANEL_PAD * 2),
    series: (index, tone) => seriesTone(theme, index, tone),
  };
}

/**
 * Size every panel and place it next to the graph: `panels: row` (default,
 * left to right), `column` (stacked below), `grid` (graph is the first cell)
 * or `wrap` (graph on top, panels in rows as wide as the graph).
 */
export function placePanels(
  diagram: Diagram,
  theme: Theme,
  measure: Measure,
  graph: Box | null,
  grid = 0,
): LaidPanel[] {
  const laid: LaidPanel[] = [];
  for (const decl of diagram.panels) {
    const kind = registry.panels.get(decl.kind);
    if (!kind) {
      continue;
    }
    const offsets = diagram.layout.panels?.[decl.id]?.parts ?? {};
    const ctx = panelCtx(decl, offsets, panelTheme(theme, decl.props, diagram.themes), measure);
    const content = decl.failed ? { w: 0, h: 0 } : kind.measure(decl.data, ctx);
    const head = panelHead(decl.label, ctx.fs);
    const titleFont = textFont(decl.props, ctx.fs, 650, theme);
    const titleWidth = decl.label ? richW(decl.label, ctx.fs * 1.05, titleFont.weight, titleFont.mono, measure) : 0;
    // even sizes, so a centre snapped to the grid is still a whole number
    // `width` / `height` make the frame at least that big; the content keeps its own size
    const width = even(Math.max(content.w, titleWidth) + PANEL_PAD * 2, posNum(decl.props.width));
    const height = even(content.h + head + PANEL_PAD * 2, posNum(decl.props.height));
    const inner = {
      x: 0,
      y: 0,
      w: width - PANEL_PAD * 2,
      h: decl.props.height ? height - head - PANEL_PAD * 2 : content.h,
    };
    // handles are only for the editor: ask the plugin on first read, after the box is placed
    let handles: PanelHandle[] | undefined;
    laid.push({
      decl,
      box: { x: 0, y: 0, w: width, h: height },
      inner,
      offsets,
      ctx,
      get handles() {
        return (handles ??= (!decl.failed && kind.handles?.(decl.data, inner, ctx)) || []);
      },
    });
  }
  if (!laid.length) {
    return laid;
  }
  const gap = size(diagram.settings['panel-gap'], 48);
  const mode = diagram.settings.panels ?? 'row';
  const cells: Box[] = [...(graph ? [graph] : []), ...laid.map((panel) => panel.box)];
  const originX = graph?.x ?? 0;
  const originY = graph?.y ?? 0;
  if (mode === 'wrap') {
    // graph on top, panels in source order filling rows as wide as the graph
    const limit = Math.max(graph?.w ?? 0, ...laid.map((panel) => panel.box.w), 1200);
    let x = 0;
    let y = graph ? graph.h + gap : 0;
    let rowHeight = 0;
    for (const panel of laid) {
      if (x > 0 && x + panel.box.w > limit) {
        x = 0;
        y += rowHeight + gap;
        rowHeight = 0;
      }
      panel.box.x = Math.round(originX + x);
      panel.box.y = Math.round(originY + y);
      x += panel.box.w + gap;
      rowHeight = Math.max(rowHeight, panel.box.h);
    }
  }
  const columns = mode === 'column' ? 1 : mode === 'grid' ? Math.ceil(Math.sqrt(cells.length)) : cells.length;
  const colWidths: number[] = [];
  const rowHeights: number[] = [];
  cells.forEach((cell, i) => {
    const row = Math.floor(i / columns);
    const column = i % columns;
    colWidths[column] = Math.max(colWidths[column] ?? 0, cell.w);
    rowHeights[row] = Math.max(rowHeights[row] ?? 0, cell.h);
  });
  const sum = (sizes: number[], count: number) =>
    sizes.slice(0, count).reduce((total, item) => total + item, 0) + count * gap;
  cells.forEach((cell, i) => {
    if ((graph && i === 0) || mode === 'wrap') {
      return;
    }
    cell.x = Math.round(originX + sum(colWidths, i % columns));
    cell.y = Math.round(originY + sum(rowHeights, Math.floor(i / columns)));
  });
  for (const panel of laid) {
    // `layout { flow at x y }` pins a panel like a node
    const at = diagram.layout.panels?.[panel.decl.id]?.at;
    if (at) {
      panel.box.x = at.x;
      panel.box.y = at.y;
    } else if (grid) {
      panel.box.x = Math.round((panel.box.x + panel.box.w / 2) / grid) * grid - panel.box.w / 2;
      panel.box.y = Math.round((panel.box.y + panel.box.h / 2) / grid) * grid - panel.box.h / 2;
    }
    panel.inner.x = panel.box.x + PANEL_PAD;
    panel.inner.y = panel.box.y + PANEL_PAD + panelHead(panel.decl.label, panel.ctx.fs);
  }
  return laid;
}
