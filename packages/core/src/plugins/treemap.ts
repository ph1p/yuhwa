/**
 * Treemaps as a panel:
 *
 *   treemap disk "Disk usage" [unit: " GB"] {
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
 * top-level branch takes the next palette colour, and `[color]` recolours a
 * subtree. Rectangles are squarified (Bruls, Huizing and van Wijk), so they
 * stay close to square.
 *
 * Draggable part (`layout { disk:size 80 40 }`): the bottom right corner
 * makes the map wider and taller.
 */
import type { YuhwaPlugin, PanelCtx, PanelKind, Box, Props } from '../plugin.ts';
import {
  num,
  perPass,
  recolor,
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
  setLineProp,
  splitTrailingProps,
} from '../plugin.ts';
import {
  ellipsize,
  partId,
  unquote,
  isComment,
  formatNumber,
  pick,
  indentOf,
  indentTree,
  seriesTone,
} from './shared.ts';

interface TNode {
  name: string;
  id: string;
  value: number;
  tone?: string;
  line: number;
  depth: number;
  children: TNode[];
}

interface Treemap {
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

const LINE_RE = /^(.+?)(?:\s*\[([^\]]*)\])?(?:\s*:\s*(-?\d*\.?\d+(?:e[+-]?\d+)?))?$/i;
const HEAD_RE = /^(\s*(?:"[^"]*"|[^[:]+?))(?:\s*\[([^\]]*)\])?(\s*(?::.*)?)$/;
const FORMATS = ['plain', 'thousands', 'compact', 'percent'] as const;
/** deeper trees cannot be read and would only blow the stack */
const MAX_DEPTH = 32;

function parseTreemap(body: string[], _props: Props, warn: (i: number, msg: string) => void): Treemap {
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
    const m = core.match(LINE_RE);
    if (!m) {
      return warn(i, `treemap: cannot read "${line}" (expected "Name: value" or a branch name)`);
    }
    const parent = tree.parent(indent);
    if (tree.depth >= MAX_DEPTH) {
      return warn(i, `treemap: "${line}" nests deeper than ${MAX_DEPTH} levels`);
    }
    const name = unquote(m[1]);
    const id = partId(name, seen, `n${all.length + 1}`, /^(n\d+|size)$/);
    const node: TNode = {
      name,
      id,
      value: 0,
      tone: tail.color ?? parseProps(m[2]).color,
      line: i,
      depth: tree.depth,
      children: [],
    };
    if (m[3] !== undefined) {
      const v = Number(m[3]);
      if (!(v >= 0) || !Number.isFinite(v) || v > 1e300) {
        warn(i, `treemap: "${name}" needs a value of 0 or more`);
      } else {
        own.set(node, v);
      }
    }
    (parent ? parent.children : roots).push(node);
    all.push(node);
    tree.push(indent, node);
  });
  // values add up from the leaves; a branch's own value only counts without children
  const sum = (n: TNode): number => {
    if (n.children.length) {
      if (own.has(n)) {
        warn(n.line, `treemap: "${n.name}" has lines under it, so its value is their sum, not ${own.get(n)}`);
      }
      n.value = n.children.reduce((a, c) => a + sum(c), 0);
    } else {
      if (!own.has(n)) {
        warn(n.line, `treemap: "${n.name}" has no value and nothing under it (write "${n.name}: 10")`);
      }
      n.value = own.get(n) ?? 0;
    }
    return n.value;
  };
  const total = roots.reduce((a, n) => a + sum(n), 0);
  return { roots, total, all };
}

/** squarified layout of `nodes` (largest first) into `r` */
function squarify(nodes: TNode[], r: Rect): Map<TNode, Rect> {
  const out = new Map<TNode, Rect>();
  const items = nodes.filter((n) => n.value > 0).sort((a, b) => b.value - a.value);
  const total = items.reduce((a, n) => a + n.value, 0);
  if (!items.length || r.w <= 0 || r.h <= 0) {
    return out;
  }
  const scale = (r.w * r.h) / total;
  let { x, y, w, h } = r;
  /** the worst aspect ratio of a row of areas laid along a side of `side` */
  const worst = (row: number[], side: number) => {
    const s = row.reduce((a, b) => a + b, 0);
    let mx = 0;
    let mn = Infinity;
    for (const a of row) {
      mx = Math.max(mx, a);
      mn = Math.min(mn, a);
    }
    return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn));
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
    const s = areas.reduce((a, b) => a + b, 0);
    if (w >= h) {
      // a column on the left
      const cw = s / h;
      let cy = y;
      row.forEach((n, k) => {
        const ch = areas[k] / cw;
        out.set(n, { x, y: cy, w: cw, h: ch });
        cy += ch;
      });
      x += cw;
      w -= cw;
    } else {
      const rh = s / w;
      let cx = x;
      row.forEach((n, k) => {
        const rw = areas[k] / rh;
        out.set(n, { x: cx, y, w: rw, h: rh });
        cx += rw;
      });
      y += rh;
      h -= rh;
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

const geometry = perPass(function geometry(t: Treemap, ctx: PanelCtx) {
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
  const place = (nodes: TNode[], r: Rect, tones: (n: TNode, k: number) => string) => {
    const rects = squarify(nodes, r);
    nodes.forEach((n, k) => {
      const tile = rects.get(n);
      if (!tile) {
        return;
      }
      const rect = {
        x: tile.x + half,
        y: tile.y + half,
        w: Math.max(0, tile.w - half * 2),
        h: Math.max(0, tile.h - half * 2),
      };
      const tone = n.tone ?? tones(n, k);
      const branch = n.children.length > 0 && n.depth + 1 < depth;
      const header = headers && branch && rect.h > headH * 2 && rect.w > fs * 3;
      placed.push({ node: n, rect, tone, header, branch });
      if (branch) {
        const top = header ? headH : pad;
        place(n.children, { x: rect.x + pad, y: rect.y + top, w: rect.w - pad * 2, h: rect.h - top - pad }, () => tone);
      }
    });
  };
  place(t.roots, { x: 0, y: 0, w, h }, (_, k) => seriesTone(undefined, k));
  return { fs, w, h, headH, placed };
});

/** `v` in the panel's format and unit */
export function formatValue(v: number, props: Props, total: number): string {
  const decimals =
    props.decimals === undefined ? undefined : Math.min(10, Math.max(0, Math.round(Number(props.decimals)) || 0));
  return formatNumber(v, { unit: props.unit, format: pick(props.format, FORMATS), decimals, total });
}

function renderTreemap(t: Treemap, box: Box, ctx: PanelCtx): string {
  const T = ctx.theme;
  const G = geometry(t, ctx);
  const { fs } = G;
  const showValues = ctx.props.values !== 'hide';
  const ink = nodeInk(T);
  const out: string[] = [];
  const r = Math.min(4, T.radius);
  const pad = fs * 0.45;
  /** a label line clipped to `w`: the full text, a cut with an ellipsis, or nothing */
  const line = (s: string, w: number, size: number, weight: number) => {
    const fits = segsW(parseInline(s), size, T.mono, ctx.measure, weight) <= w;
    if (fits) {
      return { text: s, cut: false };
    }
    return { text: ellipsize(plainText(s), (c) => ctx.measure(c, size, weight, T.mono) <= w, 2), cut: true };
  };
  const text = (x: number, y: number, s: { text: string; cut: boolean }, size: number, weight: number, fill: string) =>
    s.text
      ? `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" font-size="${f(size)}"${weight !== 400 ? ` font-weight="${weight}"` : ''} fill="${fill}" xml:space="preserve">${s.cut ? esc(s.text) : tspans(parseInline(s.text), { ...ink, text: fill }, T)}</text>`
      : '';
  for (const p of G.placed) {
    const { node, rect, tone } = p;
    const x = box.x + rect.x;
    const y = box.y + rect.y;
    const color = inkColor(tone, T, T.accent);
    const { branch } = p;
    const value = showValues ? formatValue(node.value, ctx.props, t.total) : '';
    if (branch) {
      out.push(
        `<rect x="${f(x)}" y="${f(y)}" width="${f(rect.w)}" height="${f(rect.h)}" rx="${f(r)}" fill="${color}" fill-opacity="${T.dark ? 0.14 : 0.08}" stroke="${color}" stroke-opacity="0.55" stroke-width="1"/>`,
      );
      if (p.header) {
        const cy = y + G.headH / 2 + 1;
        const avail = rect.w - pad * 2;
        const vw = showValues ? ctx.measure(value, fs * 0.8, 400, T.mono) + fs * 0.6 : 0;
        const name = line(node.name, avail - (vw < avail * 0.5 ? vw : 0), fs * 0.9, 700);
        out.push(text(x + pad, cy, name, fs * 0.9, 700, inkColor(tone, T, T.node.text)));
        if (showValues && vw < avail * 0.5 && name.text) {
          out.push(
            `<text x="${f(x + rect.w - pad)}" y="${f(cy)}" dominant-baseline="central" text-anchor="end" font-size="${f(fs * 0.8)}" fill="${T.node.sub}">${esc(value)}</text>`,
          );
        }
      }
      continue;
    }
    out.push(
      `<rect x="${f(x)}" y="${f(y)}" width="${f(rect.w)}" height="${f(rect.h)}" rx="${f(r)}" fill="${color}" fill-opacity="${T.dark ? 0.42 : 0.26}" stroke="${color}" stroke-opacity="0.7" stroke-width="1"/>`,
    );
    const avail = rect.w - pad * 2;
    if (avail < fs * 1.2 || rect.h < fs * 1.5) {
      continue;
    }
    // name and value in the top left corner; the value only when it fits whole
    const name = line(node.name, avail, fs, 600);
    const top = rect.h >= fs * 2.4 ? y + pad + fs * 0.65 : y + rect.h / 2;
    out.push(text(x + pad, top, name, fs, 600, T.node.text));
    if (showValues && name.text && rect.h >= fs * 3.4) {
      const v = line(value, avail, fs * 0.85, 400);
      if (!v.cut) {
        out.push(text(x + pad, top + fs * 1.25, v, fs * 0.85, 400, T.node.sub));
      }
    }
  }
  return out.join('');
}

export const treemapKind: PanelKind<Treemap> = {
  name: 'treemap',
  guide:
    'indentation is the tree: a leaf is `Name [color]: value`, a branch a name with lines indented under it (its value is their sum). Each top-level branch takes the next palette colour; `[color]` recolours a subtree.',
  layoutParts: '`size DX DY` grows the map',
  syntax: 'treemap id "Title" [unit: " GB", format: thousands] { Code [blue] / (indented) src: 120 }',
  parse: parseTreemap,
  measure(t, ctx) {
    if (!t.roots.length) {
      return { w: 0, h: 0 };
    }
    const G = geometry(t, ctx);
    return { w: G.w, h: G.h };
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
  parts: (t) =>
    t.all.map((n) => ({
      id: n.id,
      label: n.name,
      kind: n.children.length ? 'branch' : 'leaf',
      depth: n.depth,
      tone: n.tone,
    })),
  editPart: recolor((body, id, tone, t) => {
    const n = t.all.find((x) => x.id === id);
    if (!n) {
      return null;
    }
    const out = [...body];
    out[n.line] = setLineProp(body[n.line], HEAD_RE, 'color', tone, onlyColor);
    return out;
  }),
  handles(t, box, ctx) {
    const G = geometry(t, ctx);
    return [{ part: 'size', x: box.x + G.w, y: box.y + G.h, title: 'resize' }];
  },
};

export const treemap: YuhwaPlugin = {
  name: 'treemap',
  panels: [treemapKind],
};
