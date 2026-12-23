/**
 * Treemaps as a panel:
 *
 *   treemap disk "Disk usage" {
 *     unit: " GB"
 *     Code [blue]
 *       src: 120
 *       tests: 40
 *     Media
 *       Photos: 300
 *       Video: 520
 *     Other: 30
 *   }
 *
 * Indentation is the tree. A leaf is `Name [color]: value`, a branch a name
 * with lines indented under it; its value is the sum of its leaves. Each
 * top-level branch takes the next series color, and `[color]` recolors a
 * subtree. Rectangles are squarified (Bruls, Huizing and van Wijk), so they
 * stay close to square.
 *
 * Draggable part (`layout { disk size by 80 40 }`): the bottom right corner
 * makes the map wider and taller.
 */
import type { YuhwaPlugin, PanelCtx, PanelEditing, PanelKind, Box, Props } from '../plugin.ts';
import {
  num,
  perPass,
  esc,
  f,
  inkColor,
  parseInline,
  plainText,
  segsW,
  tspans,
  nodeInk,
  onlyColor,
  parseProps,
  splitTrailingProps,
  words,
  wordsWithout,
} from '../plugin.ts';
import { ellipsize, maxOf, partId, unquote, isComment, formatNumber, pick, indentOf, indentTree } from './shared.ts';
import { editTreemap, treemapParts } from './treemap-edit.ts';

export interface TNode {
  name: string;
  id: string;
  value: number;
  tone?: string;
  line: number;
  depth: number;
  children: TNode[];
}

export interface Treemap {
  roots: TNode[];
  total: number;
  /** every node, in source order */
  all: TNode[];
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const LINE_RE: RegExp = new RegExp(
  String.raw`^(${words()})(?:\s*\[([^\]]*)\])?(?:\s*:\s*(-?\d*\.?\d+(?:e[+-]?\d+)?))?$`,
  'i',
);
export const HEAD_RE: RegExp = new RegExp(
  String.raw`^(\s*(?:"[^"]*"|${wordsWithout('[:')}))(?:\s*\[([^\]]*)\])?(\s*(?::.*)?)$`,
);
const FORMATS = ['plain', 'thousands', 'compact', 'percent'] as const;
/** deeper trees cannot be read and would only blow the stack */
const MAX_DEPTH = 32;

export function parseTreemap(body: string[], _props: Props, warn: (i: number, msg: string) => void): Treemap {
  const roots: TNode[] = [];
  const all: TNode[] = [];
  const tree = indentTree<TNode>();
  const own = new Map<TNode, number>();
  const seen = new Set<string>();
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return;
    }
    const indent = indentOf(raw);
    const [core, tail] = splitTrailingProps(line, onlyColor);
    const match = core.match(LINE_RE);
    if (!match) {
      return warn(i, `treemap: cannot read "${line}" (expected "Name: value" or a branch name)`);
    }
    const parent = tree.parent(indent);
    if (tree.depth >= MAX_DEPTH) {
      return warn(i, `treemap: "${line}" nests deeper than ${MAX_DEPTH} levels`);
    }
    const name = unquote(match[1]);
    const id = partId(name, seen, `n${all.length + 1}`, /^(n\d+|size)$/);
    const node: TNode = {
      name,
      id,
      value: 0,
      tone: tail.color ?? parseProps(match[2]).color,
      line: i,
      depth: tree.depth,
      children: [],
    };
    if (match[3] !== undefined) {
      const amount = Number(match[3]);
      if (!(amount >= 0) || !Number.isFinite(amount) || amount > 1e300) {
        warn(i, `treemap: "${name}" needs a value of 0 or more`);
      } else {
        own.set(node, amount);
      }
    }
    (parent ? parent.children : roots).push(node);
    all.push(node);
    tree.push(indent, node);
  });
  // values add up from the leaves; a branch's own value only counts without children
  const sum = (node: TNode): number => {
    if (node.children.length) {
      if (own.has(node)) {
        warn(node.line, `treemap: "${node.name}" has lines under it, so its value is their sum, not ${own.get(node)}`);
      }
      node.value = node.children.reduce((acc, child) => acc + sum(child), 0);
    } else {
      if (!own.has(node)) {
        warn(node.line, `treemap: "${node.name}" has no value and nothing under it (write "${node.name}: 10")`);
      }
      node.value = own.get(node) ?? 0;
    }
    return node.value;
  };
  const total = roots.reduce((acc, root) => acc + sum(root), 0);
  return { roots, total, all };
}

/** squarified layout of `nodes` (largest first) into `bounds` */
function squarify(nodes: TNode[], bounds: Rect): Map<TNode, Rect> {
  const out = new Map<TNode, Rect>();
  const items = nodes.filter((node) => node.value > 0).sort((a, b) => b.value - a.value);
  const total = items.reduce((acc, node) => acc + node.value, 0);
  if (!items.length || bounds.w <= 0 || bounds.h <= 0) {
    return out;
  }
  const scale = (bounds.w * bounds.h) / total;
  let { x, y, w, h } = bounds;
  /** the worst aspect ratio of a row of areas laid along a side of `side` */
  const worst = (row: number[], side: number) => {
    const rowSum = row.reduce((a, b) => a + b, 0);
    let largest = 0;
    let smallest = Infinity;
    for (const area of row) {
      largest = Math.max(largest, area);
      smallest = Math.min(smallest, area);
    }
    return Math.max((side * side * largest) / (rowSum * rowSum), (rowSum * rowSum) / (side * side * smallest));
  };
  let i = 0;
  while (i < items.length) {
    const side = Math.min(w, h);
    const row: TNode[] = [items[i]];
    const areas = [items[i].value * scale];
    i++;
    while (i < items.length) {
      const next = [...areas, items[i].value * scale];
      if (worst(next, side) > worst(areas, side)) {
        break;
      }
      areas.push(items[i].value * scale);
      row.push(items[i]);
      i++;
    }
    const rowArea = areas.reduce((a, b) => a + b, 0);
    if (w >= h) {
      // a column on the left
      const columnWidth = rowArea / h;
      let cy = y;
      row.forEach((node, k) => {
        const cellHeight = areas[k] / columnWidth;
        out.set(node, { x, y: cy, w: columnWidth, h: cellHeight });
        cy += cellHeight;
      });
      x += columnWidth;
      w -= columnWidth;
    } else {
      const rowHeight = rowArea / w;
      let cx = x;
      row.forEach((node, k) => {
        const cellWidth = areas[k] / rowHeight;
        out.set(node, { x: cx, y, w: cellWidth, h: rowHeight });
        cx += cellWidth;
      });
      y += rowHeight;
      h -= rowHeight;
    }
  }
  return out;
}

interface Placed {
  node: TNode;
  rect: Rect;
  tone: string;
  /** a branch with room for its name drawn as a header */
  header: boolean;
  /** drawn as a branch: it has children and is above the `depth` cut */
  branch: boolean;
}

const geometry = perPass(function geometry(data: Treemap, ctx: PanelCtx) {
  const fs = ctx.fs * 0.88;
  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const w = Math.max(fs * 10, (Number(ctx.props.width) || fs * 38) + size.x);
  const h = Math.max(fs * 6, (Number(ctx.props.height) || fs * 24) + size.y);
  const pad = Math.max(0, num(ctx.props.padding, 3));
  // half the gap on each side of a tile, so neighbours sit `gap` apart
  const half = Math.max(0, num(ctx.props.gap, 2)) / 2;
  const depth = Math.max(1, Math.round(num(ctx.props.depth, Infinity)));
  const headers = ctx.props.headers !== 'hide';
  const headH = fs * 1.7;
  const placed: Placed[] = [];
  const place = (nodes: TNode[], bounds: Rect, tones: (node: TNode, k: number) => string) => {
    const rects = squarify(nodes, bounds);
    nodes.forEach((node, k) => {
      const tile = rects.get(node);
      if (!tile) {
        return;
      }
      const rect = {
        x: tile.x + half,
        y: tile.y + half,
        w: Math.max(0, tile.w - half * 2),
        h: Math.max(0, tile.h - half * 2),
      };
      const tone = node.tone ?? tones(node, k);
      const branch = node.children.length > 0 && node.depth + 1 < depth;
      const header = headers && branch && rect.h > headH * 2 && rect.w > fs * 3;
      placed.push({ node, rect, tone, header, branch });
      if (branch) {
        const top = header ? headH : pad;
        place(
          node.children,
          { x: rect.x + pad, y: rect.y + top, w: rect.w - pad * 2, h: rect.h - top - pad },
          () => tone,
        );
      }
    });
  };
  place(data.roots, { x: 0, y: 0, w, h }, (_, k) => ctx.series(k));
  return { fs, w, h, headH, placed };
});

/** `value` in the panel's format and unit */
export function formatValue(value: number, props: Props, total: number): string {
  const decimals =
    props.decimals === undefined ? undefined : Math.min(10, Math.max(0, Math.round(Number(props.decimals)) || 0));
  return formatNumber(value, { unit: props.unit, format: pick(props.format, FORMATS), decimals, total });
}

function renderTreemap(data: Treemap, box: Box, ctx: PanelCtx): string {
  const theme = ctx.theme;
  const layout = geometry(data, ctx);
  const { fs } = layout;
  const showValues = ctx.props.values !== 'hide';
  const ink = nodeInk(theme);
  const out: string[] = [];
  const radius = Math.min(4, theme.radius);
  const pad = fs * 0.45;
  /** a label line clipped to `maxWidth`: the full text, a cut with an ellipsis, or nothing */
  const line = (label: string, maxWidth: number, size: number, weight: number) => {
    const fits = segsW(parseInline(label), size, theme.mono, ctx.measure, weight) <= maxWidth;
    if (fits) {
      return { text: label, cut: false };
    }
    return {
      text: ellipsize(plainText(label), (candidate) => ctx.measure(candidate, size, weight, theme.mono) <= maxWidth, 2),
      cut: true,
    };
  };
  const text = (
    x: number,
    y: number,
    label: { text: string; cut: boolean },
    size: number,
    weight: number,
    fill: string,
  ) =>
    label.text
      ? `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" font-size="${f(size)}"${weight !== 400 ? ` font-weight="${weight}"` : ''} fill="${fill}" xml:space="preserve">${label.cut ? esc(label.text) : tspans(parseInline(label.text), { ...ink, text: fill }, theme)}</text>`
      : '';
  for (const tile of layout.placed) {
    const { node, rect, tone } = tile;
    const x = box.x + rect.x;
    const y = box.y + rect.y;
    const color = inkColor(tone, theme, theme.accent);
    const { branch } = tile;
    const value = showValues ? formatValue(node.value, ctx.props, data.total) : '';
    if (branch) {
      out.push(
        `<rect x="${f(x)}" y="${f(y)}" width="${f(rect.w)}" height="${f(rect.h)}" rx="${f(radius)}" fill="${color}" fill-opacity="${theme.dark ? 0.14 : 0.08}" stroke="${color}" stroke-opacity="0.55" stroke-width="1"/>`,
      );
      if (tile.header) {
        const cy = y + layout.headH / 2 + 1;
        const avail = rect.w - pad * 2;
        const valueWidth = showValues ? ctx.measure(value, fs * 0.8, 400, theme.mono) + fs * 0.6 : 0;
        const name = line(node.name, avail - (valueWidth < avail * 0.5 ? valueWidth : 0), fs * 0.9, 700);
        out.push(text(x + pad, cy, name, fs * 0.9, 700, inkColor(tone, theme, theme.node.text)));
        if (showValues && valueWidth < avail * 0.5 && name.text) {
          out.push(
            `<text x="${f(x + rect.w - pad)}" y="${f(cy)}" dominant-baseline="central" text-anchor="end" font-size="${f(fs * 0.8)}" fill="${theme.node.sub}">${esc(value)}</text>`,
          );
        }
      }
      continue;
    }
    out.push(
      `<rect x="${f(x)}" y="${f(y)}" width="${f(rect.w)}" height="${f(rect.h)}" rx="${f(radius)}" fill="${color}" fill-opacity="${theme.dark ? 0.42 : 0.26}" stroke="${color}" stroke-opacity="0.7" stroke-width="1"/>`,
    );
    const avail = rect.w - pad * 2;
    if (avail < fs * 1.2 || rect.h < fs * 1.5) {
      continue;
    }
    // name and value in the top left corner; the value only when it fits whole
    const name = line(node.name, avail, fs, 600);
    const top = rect.h >= fs * 2.4 ? y + pad + fs * 0.65 : y + rect.h / 2;
    out.push(text(x + pad, top, name, fs, 600, theme.node.text));
    if (showValues && name.text && rect.h >= fs * 3.4) {
      const valueLine = line(value, avail, fs * 0.85, 400);
      if (!valueLine.cut) {
        out.push(text(x + pad, top + fs * 1.25, valueLine, fs * 0.85, 400, theme.node.sub));
      }
    }
  }
  return out.join('');
}

const TREEMAP_EXAMPLE = `treemap disk "Disk usage" {
  unit: " GB"

  Code
    src: 120
    tests: 40
    docs: 18
  Media
    Photos: 300
    Video
      Raw: 380
      Edited: 140
  System [#64748b]: 60
}`;

function treemapText(data: Treemap): string[] {
  const rows: string[][] = [];
  const walk = (node: TNode, depth: number) => {
    const share = data.total ? Math.round((node.value / data.total) * 100) : 0;
    rows.push([`${'  '.repeat(depth)}${plainText(node.name)}`, formatNumber(node.value), `${share}%`]);
    node.children.forEach((child) => walk(child, depth + 1));
  };
  data.roots.forEach((root) => walk(root, 0));
  const widths = [0, 1].map((column) =>
    maxOf(
      rows.map((row) => row[column].length),
      0,
    ),
  );
  return rows.map((row) => `${row[0].padEnd(widths[0])}  ${row[1].padStart(widths[1])}  ${row[2].padStart(4)}`);
}

export const treemapKind: PanelKind<Treemap> = {
  name: 'treemap',
  title: 'Treemap',
  description: 'Nested rectangles sized by value.',
  keywords: [],
  guide:
    'indentation is the tree: a leaf is `Name [color]: value`, a branch a name with lines indented under it (its value is their sum). Each top-level branch takes the next series color; `[color]` recolors a subtree.',
  layoutParts: '`size DX DY` grows the map',
  syntax: 'treemap id "Title" { unit: " GB"; format: thousands; Code [blue] / (indented) src: 120 }',
  parse: parseTreemap,
  example: TREEMAP_EXAMPLE,
  text: treemapText,
  measure(data, ctx) {
    if (!data.roots.length) {
      return { w: 0, h: 0 };
    }
    const layout = geometry(data, ctx);
    return { w: layout.w, h: layout.h };
  },
  render: renderTreemap,
  options: {
    values: ['show', 'hide'],
    format: [...FORMATS],
    decimals: 'number',
    unit: 'text',
    width: 'number',
    height: 'number',
    padding: 'number',
    gap: 'number',
    headers: ['show', 'hide'],
    depth: 'number',
  },
  help: {
    values: 'show each value under its name and next to each branch',
    format: 'plain numbers, thousands separators, 1.2k / 3.4M, or the share of the total',
    decimals: 'digits after the decimal point',
    unit: 'appended to each value; a currency sign ($, €, £) goes in front',
    width: 'the map width in px',
    height: 'the map height in px',
    padding: 'space in px between a branch and the tiles inside it (default 3)',
    gap: 'space in px between neighbouring tiles (default 2)',
    headers: 'show a branch name and total above its tiles, or hide them',
    depth: 'levels drawn; a branch at the last level is one tile with its total',
  },
};

/** The editor's half of {@link treemapKind}: drag handles and part edits. */
export const treemapEditing: PanelEditing<Treemap> = {
  parts: treemapParts,
  editPart: editTreemap,
  adds: 'item',
  handles(data, box, ctx) {
    const layout = geometry(data, ctx);
    return [{ part: 'size', x: box.x + layout.w, y: box.y + layout.h, title: 'resize' }];
  },
};

export const treemap: YuhwaPlugin = {
  name: 'treemap',
  description: 'Adds the treemap panel.',
  panels: [treemapKind],
};
