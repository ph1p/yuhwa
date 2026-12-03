/**
 * Mind maps as a panel:
 *
 *   mindmap ideas "Launch" [layout: both] {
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
 * Markdown outline pastes as is. A trailing `[color]` colours a node and its
 * subtree; branches without one take the next colour of the palette. A
 * trailing `[shape: box | pill | plain | circle]` overrides the node's look,
 * and `text` (colour), `font-size` and `font-weight` style its text.
 * A bracket with any other key (`See RFC [draft]`) stays part of the text.
 *
 * Header options: `layout:` `both` (branches left and right of the root, the
 * default) or `vertical` (above and below it), or one side only: `right`,
 * `left`, `down` (an org chart) or `up`, or `radial` (rings around the root);
 * `colors: branches | mono`, `font-size` (of the first-level branches; the
 * root is 1.2× and deeper nodes 0.92× that).
 *
 * Draggable parts (`layout { ideas:Blog 30 }`): a node, by its text when that
 * is one word and unique, else `n<k>` in reading order, adds room before it
 * among its siblings.
 */
import type { YuhwaPlugin, PanelCtx, PanelKind, Box, PanelHandle, Theme } from '../plugin.ts';
import {
  perPass,
  recolor,
  serializeProps,
  splitTrailingProps,
  f,
  inkColor,
  nodeInk,
  parseInline,
  segsW,
  tspans,
  isColor,
  resolveColor,
  posNum,
} from '../plugin.ts';
import { BRANCH_PALETTE as PALETTE, BULLET, indentOf, indentTree, pick, walk } from './shared.ts';

interface MNode {
  text: string;
  tone?: string;
  shape?: string;
  /** `text`, `font-size` and `font-weight` from the tail */
  ink?: string;
  size?: number;
  weight?: number;
  /** body line of the node */
  line: number;
  children: MNode[];
}

type Shape = 'box' | 'pill' | 'plain' | 'circle';
const SHAPES = ['box', 'pill', 'plain', 'circle'];

const isNum = (v: string) => posNum(v) !== undefined;
/** the keys a node tail takes, each with the values that make it one */
const TAIL: Record<string, (v: string) => boolean> = {
  color: isColor,
  shape: () => true,
  text: isColor,
  'font-size': isNum,
  'font-weight': isNum,
};
/** `[pink, shape: plain]`, `[#f80]`, `[text: red, font-size: 18]`; any other bracket is text */
const isTail = (p: Record<string, string>): boolean => {
  const keys = Object.keys(p);
  return keys.length > 0 && keys.every((k) => TAIL[k]?.(p[k]));
};
const splitNode = (line: string): [string, Record<string, string>] => splitTrailingProps(line, isTail);

function parseMindmap(body: string[], _props: unknown, warn: (i: number, msg: string) => void): MNode | null {
  let root: MNode | null = null;
  let rootIndent = 0;
  const tree = indentTree<MNode>(1);
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) {
      return;
    }
    let indent = indentOf(raw);
    const [text, p] = splitNode(line.replace(BULLET, ''));
    if (p.shape && !SHAPES.includes(p.shape)) {
      warn(i, `mindmap: unknown shape "${p.shape}" (use one of: ${SHAPES.join(', ')})`);
    }
    const node: MNode = {
      text: text.trim(),
      tone: p.color,
      shape: p.shape,
      ink: p.text,
      size: posNum(p['font-size']),
      weight: posNum(p['font-weight']),
      line: i,
      children: [],
    };
    if (!node.text) {
      return warn(i, 'mindmap: a node needs some text');
    }
    if (!root) {
      root = node;
      rootIndent = indent;
      tree.push(indent, node);
      return;
    }
    if (indent <= rootIndent) {
      warn(i, `mindmap: "${node.text}" is not indented under the root "${root.text}"; a map has one root`);
      indent = rootIndent + 1;
    }
    tree.parent(indent)!.children.push(node);
    tree.push(indent, node);
  });
  return root;
}

const minOf = (xs: number[]) => xs.reduce((a, b) => Math.min(a, b), Infinity);
const maxOf = (xs: number[]) => xs.reduce((a, b) => Math.max(a, b), -Infinity);

function nodeParts(nodes: MNode[]): string[] {
  const counts = new Map<string, number>();
  for (const n of nodes) {
    counts.set(n.text, (counts.get(n.text) ?? 0) + 1);
  }
  return nodes.map((n, i) =>
    /^[\w-]+$/.test(n.text) && counts.get(n.text) === 1 && !/^n\d+$/.test(n.text) ? n.text : `n${i + 1}`,
  );
}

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
  const mode = pick(props.layout, LAYOUTS);
  const radial = mode === 'radial';
  // branches grow up or down, stacked side by side; else left or right, stacked on top of each other
  const vert = mode === 'down' || mode === 'up' || mode === 'vertical';
  const mono = props.colors === 'mono';
  const nodes = walk(root);
  const parts = nodeParts(nodes);
  const partOf = new Map(nodes.map((n, i) => [n, parts[i]]));

  // sizes first, parents before children
  const placed = new Map<MNode, Placed>();
  const size = (n: MNode, depth: number, color: string | undefined, parent?: Placed): Placed => {
    const shape = (
      SHAPES.includes(n.shape ?? '') ? n.shape : depth === 0 ? 'pill' : depth === 1 ? 'box' : 'plain'
    ) as Shape;
    const font = n.size ?? (depth === 0 ? fs * 1.2 : depth === 1 ? fs : fs * 0.92);
    const weight = n.weight ?? (depth === 0 ? 700 : depth === 1 ? 600 : 400);
    const tw = segsW(parseInline(n.text), font, theme.mono, measure, weight);
    const pad = shape === 'plain' ? { x: fs * 0.15, y: fs * 0.3 } : { x: font * (depth ? 0.8 : 1.1), y: font * 0.5 };
    let w = tw + pad.x * 2;
    let h = font * 1.25 + pad.y * 2;
    if (shape === 'circle') {
      w = h = Math.max(w, h);
    }
    const p: Placed = {
      node: n,
      part: partOf.get(n)!,
      depth,
      side: 0,
      color: n.tone ?? color,
      shape,
      font,
      weight,
      x: 0,
      y: 0,
      w,
      h,
      parent,
    };
    placed.set(n, p);
    return p;
  };
  size(root, 0, root.tone);
  for (const n of nodes) {
    const p = placed.get(n)!;
    n.children.forEach((c, k) =>
      size(c, p.depth + 1, c.tone ?? (p.depth === 0 ? (mono ? undefined : PALETTE[k % PALETTE.length]) : p.color), p),
    );
  }
  if (radial) {
    return rings(
      nodes.map((n) => placed.get(n)!),
      (p) => p.node.children.map((c) => placed.get(c)!),
      fs,
    );
  }

  // room a drag added before a node among its siblings
  const gapOf = (depth: number) => (vert ? fs * 0.8 : depth <= 1 ? fs * 0.9 : fs * 0.35);
  const extra = (n: MNode, k: number, depth: number) =>
    k ? Math.max(-gapOf(depth) * 0.75, ctx.offsets[partOf.get(n)!]?.x ?? 0) : 0;
  // extent of a subtree across the stacking axis
  const across = (p: Placed) => (vert ? p.w : p.h);
  const ext = new Map<MNode, number>();
  /** extent of `list` (children of `n`, all already measured) stacked next to each other */
  const extent = (n: MNode, list: MNode[]): number => {
    const p = placed.get(n)!;
    let sum = 0;
    list.forEach((c, k) => {
      sum += ext.get(c)! + (k ? gapOf(p.depth) : 0) + extra(c, k, p.depth);
    });
    return Math.max(across(p), sum);
  };
  // children before parents
  for (let i = nodes.length - 1; i >= 0; i--) {
    ext.set(nodes[i], extent(nodes[i], nodes[i].children));
  }

  // root children: split between the sides by extent so both halves balance
  const kids = root.children;
  let first = kids;
  let rest: MNode[] = [];
  if ((mode === 'both' || mode === 'vertical') && kids.length > 1) {
    const total = kids.reduce((s, c) => s + ext.get(c)!, 0);
    let acc = 0;
    let cut = 1;
    let best = Infinity;
    for (let k = 1; k < kids.length; k++) {
      acc += ext.get(kids[k - 1])!;
      const diff = Math.abs(total - 2 * acc);
      if (diff < best) {
        [best, cut] = [diff, k];
      }
    }
    first = kids.slice(0, cut);
    rest = kids.slice(cut);
  }
  // the first half goes right, or on top in reading order
  const firstSide = mode === 'left' || mode === 'up' || mode === 'vertical' ? -1 : 1;

  const reach = (depth: number) => (vert ? fs * 1.9 : depth === 0 ? fs * 2.6 : fs * 1.7);
  // lay out `list` below/next to parent `p`, centred on its middle, then their children
  const todo: [Placed, MNode[], number][] = [];
  const place = (p: Placed, list: MNode[], side: number) => {
    const total = extent(p.node, list);
    const mid = vert ? p.x + p.w / 2 : p.y + p.h / 2;
    let at = mid - total / 2;
    list.forEach((c, k) => {
      at += (k ? gapOf(p.depth) : 0) + extra(c, k, p.depth);
      const q = placed.get(c)!;
      const e = ext.get(c)!;
      q.side = side;
      if (vert) {
        q.x = at + e / 2 - q.w / 2;
        q.y = side > 0 ? p.y + p.h + reach(p.depth) : p.y - reach(p.depth) - q.h;
      } else {
        q.y = at + e / 2 - q.h / 2;
        q.x = side > 0 ? p.x + p.w + reach(p.depth) : p.x - reach(p.depth) - q.w;
      }
      at += e;
      todo.push([q, c.children, side]);
    });
  };
  const r = placed.get(root)!;
  todo.push([r, first, firstSide], [r, rest, -firstSide]);
  while (todo.length) {
    place(...todo.pop()!);
  }

  const all = nodes.map((n) => placed.get(n)!);
  const x0 = minOf(all.map((p) => p.x));
  const y0 = minOf(all.map((p) => p.y));
  for (const p of all) {
    p.x -= x0;
    p.y -= y0;
  }
  return {
    all,
    vert,
    radial: false,
    w: maxOf(all.map((p) => p.x + p.w)),
    h: maxOf(all.map((p) => p.y + p.h)),
  };
});

/**
 * `layout: radial`: the root in the middle, each depth on a ring around it.
 * A subtree gets a slice of the circle by its leaf count; a ring sits far
 * enough out that its nodes clear the ring inside and fit their slices.
 */
function rings(all: Placed[], kids: (p: Placed) => Placed[], fs: number) {
  const root = all[0];
  const leaves = new Map<Placed, number>();
  for (let i = all.length - 1; i >= 0; i--) {
    const list = kids(all[i]);
    leaves.set(all[i], list.length ? list.reduce((s, c) => s + leaves.get(c)!, 0) : 1);
  }
  // slices: the first branch starts at the top, going clockwise
  const span = new Map<Placed, number>([[root, Math.PI * 2]]);
  root.angle = -Math.PI / 2;
  for (const p of all) {
    const list = kids(p);
    const total = leaves.get(p)!;
    let at =
      p === root ? -Math.PI / 2 - (Math.PI * 2 * leaves.get(list[0] ?? p)!) / total / 2 : p.angle! - span.get(p)! / 2;
    for (const c of list) {
      const s = (span.get(p)! * leaves.get(c)!) / total;
      span.set(c, s);
      c.angle = at + s / 2;
      at += s;
    }
  }
  // half a node's size along its ray, and across it
  const along = (p: Placed) => (Math.abs(Math.cos(p.angle!)) * p.w + Math.abs(Math.sin(p.angle!)) * p.h) / 2;
  const sideways = (p: Placed) => Math.abs(Math.sin(p.angle!)) * p.w + Math.abs(Math.cos(p.angle!)) * p.h;
  const depth = maxOf(all.map((p) => p.depth));
  const radius = [0];
  for (let d = 1; d <= depth; d++) {
    const inner = all.filter((p) => p.depth === d - 1);
    const ring = all.filter((p) => p.depth === d);
    const clear = d === 1 ? Math.hypot(root.w, root.h) / 2 : maxOf(inner.map(along));
    let r = radius[d - 1] + clear + maxOf(ring.map(along)) + fs * (d === 1 ? 2 : 1.4);
    for (const p of ring) {
      // a slice wider than half the circle holds anything
      const s = Math.min(span.get(p)!, Math.PI);
      r = Math.max(r, (sideways(p) + fs * 0.6) / (2 * Math.sin(s / 2)));
    }
    radius.push(r);
  }
  for (const p of all) {
    const r = radius[p.depth];
    p.x = r * Math.cos(p.angle!) - p.w / 2;
    p.y = r * Math.sin(p.angle!) - p.h / 2;
    p.side = p.depth ? (Math.cos(p.angle!) < 0 ? -1 : 1) : 0;
  }
  const x0 = minOf(all.map((p) => p.x));
  const y0 = minOf(all.map((p) => p.y));
  for (const p of all) {
    p.x -= x0;
    p.y -= y0;
  }
  return {
    all,
    vert: false,
    radial: true,
    w: maxOf(all.map((p) => p.x + p.w)),
    h: maxOf(all.map((p) => p.y + p.h)),
  };
}

const ink = (T: Theme, c: string | undefined) => inkColor(c, T, T.accent);

function renderMindmap(root: MNode | null, box: Box, ctx: PanelCtx): string {
  if (!root) {
    return '';
  }
  const T = ctx.theme;
  const g = geometry(root, ctx);
  const links: string[] = [];
  const shapes: string[] = [];
  const X = (v: number) => box.x + v;
  const Y = (v: number) => box.y + v;
  /**
   * where a link meets a node on its `dir` side (1 right or bottom, -1 left or
   * top): that edge's middle, or a plain node's underline end
   */
  const anchor = (p: Placed, dir: number): [number, number] => {
    if (g.vert) {
      return [p.x + p.w / 2, dir > 0 ? p.y + p.h : p.y];
    }
    return [dir > 0 ? p.x + p.w : p.x, p.shape === 'plain' ? p.y + p.h : p.y + p.h / 2];
  };
  /** where the line from a node's middle towards (tx, ty) leaves it; a plain node's underline end */
  const rim = (p: Placed, tx: number, ty: number): [number, number] => {
    const cx = p.x + p.w / 2;
    const cy = p.y + p.h / 2;
    if (p.shape === 'plain') {
      // straight below: into the middle of the underline
      if (ty > cy && Math.abs(tx - cx) < p.w / 2) {
        return [cx, p.y + p.h];
      }
      return [tx < cx ? p.x : p.x + p.w, p.y + p.h];
    }
    const dx = tx - cx;
    const dy = ty - cy;
    const t = Math.min(dx ? p.w / 2 / Math.abs(dx) : Infinity, dy ? p.h / 2 / Math.abs(dy) : Infinity);
    return [cx + dx * t, cy + dy * t];
  };
  const mid = (p: Placed): [number, number] => [p.x + p.w / 2, p.y + p.h / 2];
  for (const p of g.all) {
    const c = ink(T, p.color);
    if (p.parent && g.radial) {
      // out along the parent's ray, then bending onto the child's
      const [ax, ay] = rim(p.parent, ...mid(p));
      const [bx, by] = rim(p, ...mid(p.parent));
      const len = Math.hypot(bx - ax, by - ay) * 0.45;
      const out = p.parent.depth ? p.parent.angle! : p.angle!;
      const d = `M${f(X(ax))},${f(Y(ay))}C${f(X(ax + Math.cos(out) * len))},${f(Y(ay + Math.sin(out) * len))} ${f(X(bx - Math.cos(p.angle!) * len))},${f(Y(by - Math.sin(p.angle!) * len))} ${f(X(bx))},${f(Y(by))}`;
      links.push(
        `<path d="${d}" fill="none" stroke="${c}" stroke-width="${f(Math.max(1.4, 3.6 - p.depth * 0.7))}" stroke-linecap="round" opacity="0.9"/>`,
      );
    } else if (p.parent) {
      // a link leaves its parent on the side the child sits on
      const [ax, ay] = anchor(p.parent, p.side);
      const [bx, by] = anchor(p, -p.side);
      const width = Math.max(1.4, 3.6 - p.depth * 0.7);
      const d = g.vert
        ? `M${f(X(ax))},${f(Y(ay))}C${f(X(ax))},${f(Y((ay + by) / 2))} ${f(X(bx))},${f(Y((ay + by) / 2))} ${f(X(bx))},${f(Y(by))}`
        : `M${f(X(ax))},${f(Y(ay))}C${f(X((ax + bx) / 2))},${f(Y(ay))} ${f(X((ax + bx) / 2))},${f(Y(by))} ${f(X(bx))},${f(Y(by))}`;
      links.push(
        `<path d="${d}" fill="none" stroke="${c}" stroke-width="${f(width)}" stroke-linecap="round" opacity="0.9"/>`,
      );
    }
    const tc = p.color ? T.tone(p.color) : undefined;
    const fill = p.depth === 0 && !tc ? T.node.fill : (tc?.fill ?? T.node.fill);
    const stroke = p.depth === 0 && !tc ? T.accent : (tc?.stroke ?? T.node.stroke);
    const text =
      resolveColor(p.node.ink, T, T.dark ? 100 : 800) ??
      (p.shape === 'plain' ? T.node.text : (tc?.text ?? T.node.text));
    const x = X(p.x);
    const y = Y(p.y);
    if (p.shape === 'plain') {
      shapes.push(
        `<path d="M${f(x)},${f(y + p.h)}H${f(x + p.w)}" stroke="${c}" stroke-width="${f(Math.max(1.4, 3.6 - p.depth * 0.7))}" stroke-linecap="round"/>`,
      );
    } else {
      const rx = p.shape === 'pill' || p.shape === 'circle' ? p.h / 2 : Math.min(T.radius + 2, p.h / 2);
      shapes.push(
        `<rect x="${f(x)}" y="${f(y)}" width="${f(p.w)}" height="${f(p.h)}" rx="${f(rx)}" fill="${fill}" stroke="${stroke}" stroke-width="${p.depth === 0 ? 2.5 : 1.5}"/>`,
      );
    }
    const cy = p.shape === 'plain' ? y + p.h / 2 - ctx.fs * 0.05 : y + p.h / 2;
    shapes.push(
      `<text x="${f(x + p.w / 2)}" y="${f(cy)}" dominant-baseline="central" text-anchor="middle" font-size="${f(p.font)}"${p.weight !== 400 ? ` font-weight="${p.weight}"` : ''} xml:space="preserve">${tspans(parseInline(p.node.text), nodeInk(T, text, stroke), T)}</text>`,
    );
  }
  return links.join('') + shapes.join('');
}

export const mindmapKind: PanelKind<MNode | null> = {
  name: 'mindmap',
  aliases: { mindMap: '' },
  guide:
    'indentation is the tree, the first line the root; `-` / `*` bullets are optional. A trailing `[color]` tints a subtree, `[shape: box|pill|plain|circle]` changes one node, `[text: red, font-size: 18, font-weight: 700]` styles its text.',
  layoutParts: 'a node by its one-word text, else `n<k>`, adds room before it among its siblings',
  syntax: 'mindmap id "Title" [layout: both] { Root\\n  Branch [green]\\n    Leaf }',
  options: { layout: LAYOUTS, colors: ['branches', 'mono'] },
  parse: parseMindmap,
  measure(root, ctx) {
    if (!root) {
      return { w: 0, h: 0 };
    }
    const g = geometry(root, ctx);
    return { w: g.w, h: g.h };
  },
  render: renderMindmap,
  parts(root) {
    if (!root) {
      return [];
    }
    const nodes = walk(root);
    const depth = new Map<MNode, number>([[root, 0]]);
    for (const n of nodes) {
      for (const c of n.children) {
        depth.set(c, depth.get(n)! + 1);
      }
    }
    return nodeParts(nodes).map((id, i) => ({
      id,
      label: nodes[i].text,
      kind: depth.get(nodes[i]) === 0 ? 'root' : depth.get(nodes[i]) === 1 ? 'branch' : 'node',
      tone: nodes[i].tone,
    }));
  },
  editPart: recolor((body, id, tone, root) => {
    if (!root) {
      return null;
    }
    const nodes = walk(root);
    const n = nodes[nodeParts(nodes).indexOf(id)];
    if (!n) {
      return null;
    }
    const out = [...body];
    // only a props tail is replaced; a bracket that is text stays put
    const [head, { color: _, ...rest }] = splitNode(body[n.line]);
    const props = serializeProps(tone ? { color: tone, ...rest } : rest);
    out[n.line] = head.trimEnd() + (props ? ` [${props}]` : '');
    return out;
  }),
  handles(root, box, ctx) {
    if (!root) {
      return [];
    }
    const g = geometry(root, ctx);
    const out: PanelHandle[] = [];
    // ring slices follow leaf counts; there is no stacking axis to drag along
    if (g.radial) {
      return out;
    }
    for (const p of g.all) {
      // the first child of each parent has nothing above it to make room from
      if (!p.parent || p.parent.node.children[0] === p.node) {
        continue;
      }
      if (p.parent.depth === 0 && p.parent.node.children.indexOf(p.node) > 0) {
        const prev = g.all.find((q) => q.node === p.parent!.node.children[p.parent!.node.children.indexOf(p.node) - 1]);
        // first node on the second side of a two-sided map
        if (prev && prev.side !== p.side) {
          continue;
        }
      }
      out.push({
        part: p.part,
        x: box.x + (g.vert ? p.x : p.side < 0 ? p.x + p.w : p.x),
        y: box.y + p.y + p.h / 2,
        axis: g.vert ? 'x' : 'y',
        title: `move ${p.node.text}`,
      });
    }
    return out;
  },
};

export const mindmap: YuhwaPlugin = {
  name: 'mindmap',
  panels: [mindmapKind],
};
