/**
 * Mind maps as a panel:
 *
 *   mindmap ideas "Launch" {
 *     sides: both
 *
 *     **Launch**
 *       Marketing [pink]
 *         Blog posts
 *         Newsletter
 *       Product
 *         Beta [green]
 *         - Pricing page
 *   }
 *
 * Indentation is the tree: the first line is the root, each deeper line a
 * child of the last shallower one. `- ` and `* ` bullets are optional, so a
 * Markdown outline pastes as is. A trailing `[color]` colors a node and its
 * subtree; branches without one take the next series color. A
 * trailing `[shape: box | pill | plain | circle]` overrides the node's look,
 * and `text-color`, `font-size` and `font-weight` style its text.
 * A bracket with any other key (`See RFC [draft]`) stays part of the text.
 *
 * Options (in the header or as lines at the top of the body): `sides:` `both` (branches left and right of the root, the
 * default) or `vertical` (above and below it), or one side only: `right`,
 * `left`, `down` (an org chart) or `up`, or `radial` (rings around the root);
 * `colors: branches | mono`, `font-size` (of the first-level branches; the
 * root is 1.2× and deeper nodes 0.92× that).
 *
 * Draggable parts (`layout { ideas:Blog 30 }`): a node, by its text when that
 * is one word and unique, else `n<k>` in reading order, adds room before it
 * among its siblings.
 *
 * Editors list every node with its text and props tail as fields; a node
 * moves up or down among its siblings, or goes, with its subtree, and takes
 * new children (`mindmap/edit.ts`).
 */
import type { YuhwaPlugin, PanelCtx, PanelEditing, PanelKind, Box, PanelHandle, Theme } from '../plugin.ts';
import {
  perPass,
  f,
  inkColor,
  nodeInk,
  parseInline,
  plainText,
  segsW,
  tspans,
  resolveColor,
  posNum,
} from '../plugin.ts';
import { BRANCH_PALETTE as PALETTE, maxOf, minOf, pick, treeLines, walk } from './shared.ts';
import { editMindmap, mindmapParts } from './mindmap/edit.ts';
import { nodeParts, parseMindmap, SHAPES, type MNode, type Shape } from './mindmap/parse.ts';

interface Placed {
  node: MNode;
  part: string;
  depth: number;
  /** 1 right of (or below) the root, -1 left of (or above) it, 0 the root */
  side: number;
  color: string | undefined;
  shape: Shape;
  font: number;
  weight: number;
  x: number;
  y: number;
  w: number;
  h: number;
  parent?: Placed;
  /** direction from the root's centre, in radians; radial layout only */
  angle?: number;
}

const LAYOUTS = ['both', 'vertical', 'right', 'left', 'down', 'up', 'radial'] as const;

const geometry = perPass(function geometry(root: MNode, ctx: PanelCtx) {
  const { theme, measure, props } = ctx;
  const fs = posNum(props['font-size']) ?? ctx.fs * 0.9;
  const mode = pick(props.sides, LAYOUTS);
  const radial = mode === 'radial';
  // branches grow up or down, stacked side by side; else left or right, stacked on top of each other
  const vert = mode === 'down' || mode === 'up' || mode === 'vertical';
  const mono = props.colors === 'mono';
  const nodes = walk(root);
  const parts = nodeParts(nodes);
  const partOf = new Map(nodes.map((node, index) => [node, parts[index]]));

  // sizes first, parents before children
  const placed = new Map<MNode, Placed>();
  const size = (node: MNode, depth: number, color: string | undefined, parent?: Placed) => {
    const shape = (
      SHAPES.includes(node.shape ?? '') ? node.shape : depth === 0 ? 'pill' : depth === 1 ? 'box' : 'plain'
    ) as Shape;
    const font = node.size ?? (depth === 0 ? fs * 1.2 : depth === 1 ? fs : fs * 0.92);
    const weight = node.weight ?? (depth === 0 ? 700 : depth === 1 ? 600 : 400);
    const textWidth = segsW(parseInline(node.text), font, theme.mono, measure, weight);
    const pad = shape === 'plain' ? { x: fs * 0.15, y: fs * 0.3 } : { x: font * (depth ? 0.8 : 1.1), y: font * 0.5 };
    let width = textWidth + pad.x * 2;
    let height = font * 1.25 + pad.y * 2;
    if (shape === 'circle') {
      width = height = Math.max(width, height);
    }
    const entry: Placed = {
      node,
      part: partOf.get(node)!,
      depth,
      side: 0,
      color: node.tone ?? color,
      shape,
      font,
      weight,
      x: 0,
      y: 0,
      w: width,
      h: height,
      parent,
    };
    placed.set(node, entry);
    return entry;
  };
  size(root, 0, root.tone);
  for (const node of nodes) {
    const entry = placed.get(node)!;
    node.children.forEach((child, index) =>
      size(
        child,
        entry.depth + 1,
        child.tone ?? (entry.depth === 0 ? (mono ? undefined : PALETTE[index % PALETTE.length]) : entry.color),
        entry,
      ),
    );
  }
  if (radial) {
    return rings(
      nodes.map((node) => placed.get(node)!),
      (entry) => entry.node.children.map((child) => placed.get(child)!),
      fs,
    );
  }

  // room a drag added before a node among its siblings
  const gapOf = (depth: number) => (vert ? fs * 0.8 : depth <= 1 ? fs * 0.9 : fs * 0.35);
  const extra = (node: MNode, index: number, depth: number) =>
    index ? Math.max(-gapOf(depth) * 0.75, ctx.offsets[partOf.get(node)!]?.x ?? 0) : 0;
  // extent of a subtree across the stacking axis
  const across = (entry: Placed) => (vert ? entry.w : entry.h);
  const extents = new Map<MNode, number>();
  /** extent of `list` (children of `node`, all already measured) stacked next to each other */
  const extent = (node: MNode, list: MNode[]) => {
    const entry = placed.get(node)!;
    let sum = 0;
    list.forEach((child, index) => {
      sum += extents.get(child)! + (index ? gapOf(entry.depth) : 0) + extra(child, index, entry.depth);
    });
    return Math.max(across(entry), sum);
  };
  // children before parents
  for (let index = nodes.length - 1; index >= 0; index--) {
    extents.set(nodes[index], extent(nodes[index], nodes[index].children));
  }

  // root children: split between the sides by extent so both halves balance
  const kids = root.children;
  let first = kids;
  let rest: MNode[] = [];
  if ((mode === 'both' || mode === 'vertical') && kids.length > 1) {
    const total = kids.reduce((sum, child) => sum + extents.get(child)!, 0);
    let acc = 0;
    let cut = 1;
    let best = Infinity;
    for (let split = 1; split < kids.length; split++) {
      acc += extents.get(kids[split - 1])!;
      const diff = Math.abs(total - 2 * acc);
      if (diff < best) {
        [best, cut] = [diff, split];
      }
    }
    first = kids.slice(0, cut);
    rest = kids.slice(cut);
  }
  // the first half goes right, or on top in reading order
  const firstSide = mode === 'left' || mode === 'up' || mode === 'vertical' ? -1 : 1;

  const reach = (depth: number) => (vert ? fs * 1.9 : depth === 0 ? fs * 2.6 : fs * 1.7);
  // lay out `list` below/next to `parentEntry`, centred on its middle, then their children
  const todo: [Placed, MNode[], number][] = [];
  const place = (parentEntry: Placed, list: MNode[], side: number) => {
    const total = extent(parentEntry.node, list);
    const mid = vert ? parentEntry.x + parentEntry.w / 2 : parentEntry.y + parentEntry.h / 2;
    let at = mid - total / 2;
    list.forEach((child, index) => {
      at += (index ? gapOf(parentEntry.depth) : 0) + extra(child, index, parentEntry.depth);
      const entry = placed.get(child)!;
      const childExtent = extents.get(child)!;
      entry.side = side;
      if (vert) {
        entry.x = at + childExtent / 2 - entry.w / 2;
        entry.y =
          side > 0
            ? parentEntry.y + parentEntry.h + reach(parentEntry.depth)
            : parentEntry.y - reach(parentEntry.depth) - entry.h;
      } else {
        entry.y = at + childExtent / 2 - entry.h / 2;
        entry.x =
          side > 0
            ? parentEntry.x + parentEntry.w + reach(parentEntry.depth)
            : parentEntry.x - reach(parentEntry.depth) - entry.w;
      }
      at += childExtent;
      todo.push([entry, child.children, side]);
    });
  };
  const rootEntry = placed.get(root)!;
  todo.push([rootEntry, first, firstSide], [rootEntry, rest, -firstSide]);
  while (todo.length) {
    place(...todo.pop()!);
  }

  const all = nodes.map((node) => placed.get(node)!);
  const x0 = minOf(all.map((entry) => entry.x));
  const y0 = minOf(all.map((entry) => entry.y));
  for (const entry of all) {
    entry.x -= x0;
    entry.y -= y0;
  }
  return {
    all,
    vert,
    radial: false,
    w: maxOf(all.map((entry) => entry.x + entry.w)),
    h: maxOf(all.map((entry) => entry.y + entry.h)),
  };
});

/**
 * `sides: radial`: the root in the middle, each depth on a ring around it.
 * A subtree gets a slice of the circle by its leaf count; a ring sits far
 * enough out that its nodes clear the ring inside and fit their slices.
 */
function rings(all: Placed[], kids: (entry: Placed) => Placed[], fs: number) {
  const root = all[0];
  const leaves = new Map<Placed, number>();
  for (let index = all.length - 1; index >= 0; index--) {
    const list = kids(all[index]);
    leaves.set(all[index], list.length ? list.reduce((sum, child) => sum + leaves.get(child)!, 0) : 1);
  }
  // slices: the first branch starts at the top, going clockwise
  const span = new Map<Placed, number>([[root, Math.PI * 2]]);
  root.angle = -Math.PI / 2;
  for (const entry of all) {
    const list = kids(entry);
    const total = leaves.get(entry)!;
    let at =
      entry === root
        ? -Math.PI / 2 - (Math.PI * 2 * leaves.get(list[0] ?? entry)!) / total / 2
        : entry.angle! - span.get(entry)! / 2;
    for (const child of list) {
      const slice = (span.get(entry)! * leaves.get(child)!) / total;
      span.set(child, slice);
      child.angle = at + slice / 2;
      at += slice;
    }
  }
  // half a node's size along its ray, and across it
  const along = (entry: Placed) =>
    (Math.abs(Math.cos(entry.angle!)) * entry.w + Math.abs(Math.sin(entry.angle!)) * entry.h) / 2;
  const sideways = (entry: Placed) =>
    Math.abs(Math.sin(entry.angle!)) * entry.w + Math.abs(Math.cos(entry.angle!)) * entry.h;
  const depth = maxOf(all.map((entry) => entry.depth));
  const radius = [0];
  for (let level = 1; level <= depth; level++) {
    const inner = all.filter((entry) => entry.depth === level - 1);
    const ring = all.filter((entry) => entry.depth === level);
    const clear = level === 1 ? Math.hypot(root.w, root.h) / 2 : maxOf(inner.map(along));
    let ringRadius = radius[level - 1] + clear + maxOf(ring.map(along)) + fs * (level === 1 ? 2 : 1.4);
    for (const entry of ring) {
      // a slice wider than half the circle holds anything
      const slice = Math.min(span.get(entry)!, Math.PI);
      ringRadius = Math.max(ringRadius, (sideways(entry) + fs * 0.6) / (2 * Math.sin(slice / 2)));
    }
    radius.push(ringRadius);
  }
  for (const entry of all) {
    const ringRadius = radius[entry.depth];
    entry.x = ringRadius * Math.cos(entry.angle!) - entry.w / 2;
    entry.y = ringRadius * Math.sin(entry.angle!) - entry.h / 2;
    entry.side = entry.depth ? (Math.cos(entry.angle!) < 0 ? -1 : 1) : 0;
  }
  const x0 = minOf(all.map((entry) => entry.x));
  const y0 = minOf(all.map((entry) => entry.y));
  for (const entry of all) {
    entry.x -= x0;
    entry.y -= y0;
  }
  return {
    all,
    vert: false,
    radial: true,
    w: maxOf(all.map((entry) => entry.x + entry.w)),
    h: maxOf(all.map((entry) => entry.y + entry.h)),
  };
}

const ink = (theme: Theme, color: string | undefined) => inkColor(color, theme, theme.accent);

function renderMindmap(root: MNode | null, box: Box, ctx: PanelCtx) {
  if (!root) {
    return '';
  }
  const theme = ctx.theme;
  const layout = geometry(root, ctx);
  const links: string[] = [];
  const shapes: string[] = [];
  const X = (value: number) => box.x + value;
  const Y = (value: number) => box.y + value;
  /**
   * where a link meets a node on its `dir` side (1 right or bottom, -1 left or
   * top): that edge's middle, or a plain node's underline end
   */
  const anchor = (entry: Placed, dir: number): [number, number] => {
    if (layout.vert) {
      return [entry.x + entry.w / 2, dir > 0 ? entry.y + entry.h : entry.y];
    }
    return [dir > 0 ? entry.x + entry.w : entry.x, entry.shape === 'plain' ? entry.y + entry.h : entry.y + entry.h / 2];
  };
  /** where the line from a node's middle towards (targetX, targetY) leaves it; a plain node's underline end */
  const rim = (entry: Placed, targetX: number, targetY: number): [number, number] => {
    const centerX = entry.x + entry.w / 2;
    const centerY = entry.y + entry.h / 2;
    if (entry.shape === 'plain') {
      // straight below: into the middle of the underline
      if (targetY > centerY && Math.abs(targetX - centerX) < entry.w / 2) {
        return [centerX, entry.y + entry.h];
      }
      return [targetX < centerX ? entry.x : entry.x + entry.w, entry.y + entry.h];
    }
    const dx = targetX - centerX;
    const dy = targetY - centerY;
    const scale = Math.min(dx ? entry.w / 2 / Math.abs(dx) : Infinity, dy ? entry.h / 2 / Math.abs(dy) : Infinity);
    return [centerX + dx * scale, centerY + dy * scale];
  };
  const mid = (entry: Placed): [number, number] => [entry.x + entry.w / 2, entry.y + entry.h / 2];
  for (const entry of layout.all) {
    const color = ink(theme, entry.color);
    const width = Math.max(1.4, 3.6 - entry.depth * 0.7);
    if (entry.parent && layout.radial) {
      // out along the parent's ray, then bending onto the child's
      const [ax, ay] = rim(entry.parent, ...mid(entry));
      const [bx, by] = rim(entry, ...mid(entry.parent));
      const len = Math.hypot(bx - ax, by - ay) * 0.45;
      const outAngle = entry.parent.depth ? entry.parent.angle! : entry.angle!;
      const path = `M${f(X(ax))},${f(Y(ay))}C${f(X(ax + Math.cos(outAngle) * len))},${f(Y(ay + Math.sin(outAngle) * len))} ${f(X(bx - Math.cos(entry.angle!) * len))},${f(Y(by - Math.sin(entry.angle!) * len))} ${f(X(bx))},${f(Y(by))}`;
      links.push(
        `<path d="${path}" fill="none" stroke="${color}" stroke-width="${f(width)}" stroke-linecap="round" opacity="0.9"/>`,
      );
    } else if (entry.parent) {
      // a link leaves its parent on the side the child sits on
      const [ax, ay] = anchor(entry.parent, entry.side);
      const [bx, by] = anchor(entry, -entry.side);
      const path = layout.vert
        ? `M${f(X(ax))},${f(Y(ay))}C${f(X(ax))},${f(Y((ay + by) / 2))} ${f(X(bx))},${f(Y((ay + by) / 2))} ${f(X(bx))},${f(Y(by))}`
        : `M${f(X(ax))},${f(Y(ay))}C${f(X((ax + bx) / 2))},${f(Y(ay))} ${f(X((ax + bx) / 2))},${f(Y(by))} ${f(X(bx))},${f(Y(by))}`;
      links.push(
        `<path d="${path}" fill="none" stroke="${color}" stroke-width="${f(width)}" stroke-linecap="round" opacity="0.9"/>`,
      );
    }
    const tone = entry.color ? theme.tone(entry.color) : undefined;
    const fill = entry.depth === 0 && !tone ? theme.node.fill : (tone?.fill ?? theme.node.fill);
    const stroke = entry.depth === 0 && !tone ? theme.accent : (tone?.stroke ?? theme.node.stroke);
    const text =
      resolveColor(entry.node.ink, theme, theme.dark ? 100 : 800) ??
      (entry.shape === 'plain' ? theme.node.text : (tone?.text ?? theme.node.text));
    const x = X(entry.x);
    const y = Y(entry.y);
    if (entry.shape === 'plain') {
      shapes.push(
        `<path d="M${f(x)},${f(y + entry.h)}H${f(x + entry.w)}" stroke="${color}" stroke-width="${f(width)}" stroke-linecap="round"/>`,
      );
    } else {
      const rx =
        entry.shape === 'pill' || entry.shape === 'circle' ? entry.h / 2 : Math.min(theme.radius + 2, entry.h / 2);
      shapes.push(
        `<rect x="${f(x)}" y="${f(y)}" width="${f(entry.w)}" height="${f(entry.h)}" rx="${f(rx)}" fill="${fill}" stroke="${stroke}" stroke-width="${entry.depth === 0 ? 2.5 : 1.5}"/>`,
      );
    }
    const textY = entry.shape === 'plain' ? y + entry.h / 2 - ctx.fs * 0.05 : y + entry.h / 2;
    shapes.push(
      `<text x="${f(x + entry.w / 2)}" y="${f(textY)}" dominant-baseline="central" text-anchor="middle" font-size="${f(entry.font)}"${entry.weight !== 400 ? ` font-weight="${entry.weight}"` : ''} xml:space="preserve">${tspans(parseInline(entry.node.text), nodeInk(theme, text, stroke), theme)}</text>`,
    );
  }
  return links.join('') + shapes.join('');
}

const EXAMPLE = `mindmap ideas "Launch plan" {
  sides: both

  **Launch**
    Marketing [#ec4899]
      Blog posts
      Newsletter
    Product
      Beta [#16a34a]
      - Pricing page
    Sales [shape: pill]
}`;

/** the map as an indented tree, the root first */
function mindmapText(root: MNode | null, opts: { ascii: boolean }): string[] {
  if (!root) {
    return [];
  }
  return [plainText(root.text), ...treeLines(root.children, (child) => plainText(child.text), opts.ascii)];
}

export const mindmapKind: PanelKind<MNode | null> = {
  name: 'mindmap',
  title: 'Mind map',
  description: 'A central idea with branches that spread out from it.',
  keywords: [],
  aliases: { mindMap: '' },
  guide:
    'indentation is the tree, the first line the root; `-` / `*` bullets are optional. A trailing `[color]` tints a subtree, `[shape: box|pill|plain|circle]` changes one node, `[text-color: red, font-size: 18, font-weight: 700]` styles its text.',
  layoutParts: 'a node by its one-word text, else `n<k>`, adds room before it among its siblings',
  syntax: 'mindmap id "Title" { sides: both\\n  Root\\n    Branch [green]\\n      Leaf }',
  options: { sides: LAYOUTS, colors: ['branches', 'mono'] },
  help: {
    sides: 'where branches grow: both sides (default), vertical, one side, or radial rings',
    colors: 'branches: a series color per branch (default); mono: none',
  },
  parse: parseMindmap,
  example: EXAMPLE,
  text: mindmapText,
  measure(root, ctx) {
    if (!root) {
      return { w: 0, h: 0 };
    }
    const layout = geometry(root, ctx);
    return { w: layout.w, h: layout.h };
  },
  render: renderMindmap,
};

/** The editor's half of {@link mindmapKind}: drag handles and part edits. */
export const mindmapEditing: PanelEditing<MNode | null> = {
  parts: mindmapParts,
  editPart: editMindmap,
  adds: 'branch',
  handles(root, box, ctx) {
    if (!root) {
      return [];
    }
    const layout = geometry(root, ctx);
    // ring slices follow leaf counts; there is no stacking axis to drag along
    if (layout.radial) {
      return [];
    }
    const out: PanelHandle[] = [];
    for (const entry of layout.all) {
      const siblings = entry.parent?.node.children;
      // the first child of each parent has nothing above it to make room from
      if (!entry.parent || !siblings || siblings[0] === entry.node) {
        continue;
      }
      if (entry.parent.depth === 0) {
        const previousNode = siblings[siblings.indexOf(entry.node) - 1];
        const previous = layout.all.find((candidate) => candidate.node === previousNode);
        // first node on the second side of a two-sided map
        if (previous && previous.side !== entry.side) {
          continue;
        }
      }
      out.push({
        part: entry.part,
        x: box.x + (layout.vert ? entry.x : entry.side < 0 ? entry.x + entry.w : entry.x),
        y: box.y + entry.y + entry.h / 2,
        axis: layout.vert ? 'x' : 'y',
        title: `move ${entry.node.text}`,
      });
    }
    return out;
  },
};

export const mindmap: YuhwaPlugin = {
  name: 'mindmap',
  description: 'Adds the mind map panel.',
  panels: [mindmapKind],
};
