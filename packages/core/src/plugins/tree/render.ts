/**
 * Tree geometry and drawing. The tree is laid out along two abstract
 * axes, `u` across siblings and `v` down the levels, then mapped to x/y by
 * the direction: `down` keeps them, `right` swaps them.
 */
import type { Box, PanelCtx, Point, Theme } from '../../plugin.ts';
import { esc, f, inkColor, nodeInk, parseInline, perPass, ramp, segsW, tspans } from '../../plugin.ts';
import { chipColors, ellipsize, maxOf } from '../shared.ts';
import { type Drop, droppedAt, dropOf } from './drop.ts';
import { initials, type Tree, type TreeItem } from './parse.ts';

/** a card, placed: its centre in u/v */
export interface Card {
  p: TreeItem;
  u: number;
  v: number;
}

/** how the children of one parent are drawn */
interface Group {
  parent: TreeItem;
  /** children in the level below, joined by a bus */
  row: TreeItem[];
  /** leaf children stacked under the parent on a side rail */
  stack: TreeItem[];
  asides: TreeItem[];
}

export interface Geometry {
  fs: number;
  /** card size along u and v */
  bu: number;
  bv: number;
  /** card size in x and y */
  cw: number;
  ch: number;
  name: string[];
  sub: string[];
  cards: Map<TreeItem, Card>;
  groups: Group[];
  /** how far the stack rail sits in from the parent's edge */
  inset: number;
  w: number;
  h: number;
}

/** extents of a laid-out subtree around its root's centre, and its depth */
interface Ext {
  l: number;
  r: number;
  h: number;
}

const MAX_CARD = 20;

export const geometry: (tree: Tree, ctx: PanelCtx) => Geometry = perPass(function geometry(
  tree: Tree,
  ctx: PanelCtx,
): Geometry {
  const { measure, theme } = ctx;
  const mono = theme.mono;
  const fs = ctx.fs * 0.85;
  const nfs = fs;
  const subFs = fs * 0.85;
  const pad = fs * 0.75;
  const av = tree.avatars ? fs * 2.3 : 0;
  const avGap = tree.avatars ? fs * 0.6 : 0;
  const maxText = fs * MAX_CARD - pad * 2 - av - avGap;
  const nameW = (s: string) => segsW(parseInline(s), nfs, mono, measure, 700);
  const subW = (s: string) => segsW(parseInline(s), subFs, mono, measure);
  /** `s` cut to fit the card, and its width */
  const fit = (s: string, w: (s: string) => number): [string, number] => {
    const full = w(s);
    if (full <= maxText) {
      return [s, full];
    }
    const cut = ellipsize(s, (c) => w(c) <= maxText) || '…';
    return [cut, w(cut)];
  };
  const name: string[] = [];
  const sub: string[] = [];
  let textW = fs * 5;
  for (const p of tree.all) {
    const [n, nw] = fit(p.name, nameW);
    const [subText, subWidth] = p.sub ? fit(p.sub, subW) : ['', 0];
    name.push(n);
    sub.push(subText);
    textW = Math.max(textW, nw, subWidth);
  }
  // a little slack, so fonts that render wider than the measure still fit
  const cw = pad * 2 + av + avGap + textW + fs * 0.4;
  const hasSub = tree.all.some((p) => p.sub);
  const ch = Math.max(av, nfs * 1.3 + (hasSub ? subFs * 1.4 : 0)) + pad * 2;
  const right = tree.direction === 'right';
  const [bu, bv] = right ? [ch, cw] : [cw, ch];
  // gaps between siblings, between levels, and from the stem to an aside
  const sg = right ? fs * 0.8 : fs * 1.2;
  const lg = fs * 2.6;
  const ag = fs * 1.2;
  const inset = Math.min(bu / 2, fs * 1.4);
  const step = bv + sg * 0.6;
  /** the depth of a stack of `n` leaf children, from the band above it */
  const stackH = (n: number) => (n ? lg * 0.6 + n * step - sg * 0.6 : 0);

  const groups: Group[] = [];
  const groupOf = new Map<TreeItem, Group>();
  for (const p of tree.all) {
    if (!p.children.length) {
      continue;
    }
    const asides = p.children.filter((c) => c.aside);
    const children = p.children.filter((c) => !c.aside);
    // left to right, children already run down a column: only a top-down tree stacks them
    const stacked = !right && children.length > tree.wrap && children.every((c) => !c.children.length);
    const g: Group = {
      parent: p,
      row: stacked ? [] : children,
      stack: stacked ? children : [],
      asides,
    };
    groups.push(g);
    groupOf.set(p, g);
  }
  /** the depth of the aside band under a parent */
  const band = (g: Group | undefined) => {
    const rows = Math.ceil((g?.asides.length ?? 0) / 2);
    return rows ? lg * 0.5 + rows * bv + (rows - 1) * sg * 0.6 : 0;
  };

  // pass 1: extents of every subtree, children relative to their parent
  const rel = new Map<TreeItem, number>();
  const ext = new Map<TreeItem, Ext>();
  // tree.all is in reading order, a parent before its children: walk it backwards
  for (const p of [...tree.all].reverse()) {
    const g = groupOf.get(p);
    let l = bu / 2;
    let r = bu / 2;
    let h = bv;
    if (g) {
      const b = band(g);
      if (g.asides.length) {
        r = Math.max(r, ag + bu);
        if (g.asides.length > 1) {
          l = Math.max(l, ag + bu);
        }
      }
      h = bv + b;
      if (g.stack.length) {
        r = Math.max(r, bu / 2 + inset * 2);
        h += stackH(g.stack.length);
      }
      if (g.row.length) {
        let at = 0;
        const xs = g.row.map((c, k) => {
          const e = ext.get(c)!;
          if (k) {
            at += ext.get(g.row[k - 1])!.r + sg + e.l;
          }
          return at;
        });
        const mid = (xs[0] + xs[xs.length - 1]) / 2;
        g.row.forEach((c, k) => rel.set(c, xs[k] - mid));
        const first = ext.get(g.row[0])!;
        const last = ext.get(g.row[g.row.length - 1])!;
        l = Math.max(l, mid - xs[0] + first.l);
        r = Math.max(r, xs[xs.length - 1] - mid + last.r);
        h +=
          lg +
          maxOf(
            g.row.map((c) => ext.get(c)!.h),
            0,
          );
      }
    }
    ext.set(p, { l, r, h });
  }

  // pass 2: place the cards
  const cards = new Map<TreeItem, Card>();
  const place = (p: TreeItem, u: number, top: number) => {
    cards.set(p, { p, u, v: top + bv / 2 });
    const g = groupOf.get(p);
    if (!g) {
      return;
    }
    const below = top + bv;
    g.asides.forEach((a, k) => {
      const side = k % 2 ? -1 : 1;
      const rowK = Math.floor(k / 2);
      cards.set(a, {
        p: a,
        u: u + side * (ag + bu / 2),
        v: below + lg * 0.5 + rowK * (bv + sg * 0.6) + bv / 2,
      });
    });
    const after = below + band(g);
    g.stack.forEach((c, k) => {
      cards.set(c, { p: c, u: u + inset * 2, v: after + lg * 0.6 + k * step + bv / 2 });
    });
    const next = after + stackH(g.stack.length) + lg;
    for (const c of g.row) {
      place(c, u + rel.get(c)!, next);
    }
  };
  let at = 0;
  let H0 = 0;
  tree.roots.forEach((root, k) => {
    const e = ext.get(root)!;
    if (k) {
      at += sg * 2;
    }
    place(root, at + e.l, 0);
    at += e.l + e.r;
    H0 = Math.max(H0, e.h);
  });
  const W0 = at;

  // `size DX DY` spreads the cards apart; the cards keep their size
  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const [du, dv] = right ? [size.y, size.x] : [size.x, size.y];
  const su = W0 > bu + 1 ? 1 + Math.max(0, du) / (W0 - bu) : 1;
  const sv = H0 > bv + 1 ? 1 + Math.max(0, dv) / (H0 - bv) : 1;
  let minU = 0;
  for (const c of cards.values()) {
    c.u = bu / 2 + (c.u - bu / 2) * su;
    c.v = bv / 2 + (c.v - bv / 2) * sv;
    minU = Math.min(minU, c.u - bu / 2);
  }
  // an aside on the left of a lone root can reach past zero
  let W = 0;
  let H = 0;
  for (const c of cards.values()) {
    c.u -= minU;
    W = Math.max(W, c.u + bu / 2);
    H = Math.max(H, c.v + bv / 2);
  }
  const [w, h] = right ? [H, W] : [W, H];
  return { fs, bu, bv, cw, ch, name, sub, cards, groups, inset, w: Math.max(w, cw), h: Math.max(h, ch) };
});

/** an item's card colours: its own colour, else the theme's node colours */
function colors(p: TreeItem, T: Theme) {
  const avatar = p.tone
    ? (ramp(p.tone, T.dark ? 600 : 200) ?? inkColor(p.tone, T, T.accent))
    : (ramp('slate', T.dark ? 700 : 200) ?? T.group.fill);
  return { ...chipColors(p.tone, T), avatar };
}

export function renderTree(tree: Tree, box: Box, ctx: PanelCtx): string {
  const T = ctx.theme;
  const G = geometry(tree, ctx);
  const { fs, bu, bv, cw, ch, cards } = G;
  const right = tree.direction === 'right';
  /** u/v to x/y inside the panel */
  const xy = (u: number, v: number) => (right ? `${f(v)},${f(u)}` : `${f(u)},${f(v)}`);
  const line = T.edge.stroke;
  const out: string[] = [`<g transform="translate(${f(box.x)},${f(box.y)})">`];

  // connectors first, under the cards
  const d: string[] = [];
  for (const g of G.groups) {
    const m = cards.get(g.parent)!;
    const bottom = m.v + bv / 2;
    let stemEnd = bottom;
    for (const a of g.asides) {
      const c = cards.get(a)!;
      const edge = c.u > m.u ? c.u - bu / 2 : c.u + bu / 2;
      d.push(`M${xy(m.u, c.v)}L${xy(edge, c.v)}`);
      stemEnd = Math.max(stemEnd, c.v);
    }
    if (g.stack.length) {
      const rail = m.u - bu / 2 + G.inset;
      const last = cards.get(g.stack[g.stack.length - 1])!;
      d.push(`M${xy(rail, bottom)}L${xy(rail, last.v)}`);
      for (const c of g.stack) {
        const k = cards.get(c)!;
        d.push(`M${xy(rail, k.v)}L${xy(k.u - bu / 2, k.v)}`);
      }
    }
    if (g.row.length) {
      const kids = g.row.map((c) => cards.get(c)!);
      const top = kids[0].v - bv / 2;
      let above = bottom;
      for (const a of [...g.asides, ...g.stack]) {
        above = Math.max(above, cards.get(a)!.v + bv / 2);
      }
      const bus = (above + top) / 2;
      stemEnd = Math.max(stemEnd, bus);
      let lo = m.u;
      let hi = m.u;
      for (const k of kids) {
        lo = Math.min(lo, k.u);
        hi = Math.max(hi, k.u);
      }
      if (hi - lo > 0.5) {
        d.push(`M${xy(lo, bus)}L${xy(hi, bus)}`);
      }
      for (const k of kids) {
        d.push(`M${xy(k.u, bus)}L${xy(k.u, top)}`);
      }
    }
    if (g.asides.length || g.row.length) {
      // the stem also runs past a stack's rail when the parent has asides or a row below
      d.push(`M${xy(m.u, bottom)}L${xy(m.u, stemEnd)}`);
    }
  }
  if (d.length) {
    out.push(
      `<path d="${d.join('')}" fill="none" stroke="${line}" stroke-width="${f(T.edgeWidth || 1.5)}" stroke-linejoin="round"/>`,
    );
  }

  const rx = Math.min(T.radius, ch / 3);
  const pad = fs * 0.75;
  const av = tree.avatars ? fs * 2.3 : 0;
  const avGap = tree.avatars ? fs * 0.6 : 0;
  const subFs = fs * 0.85;
  // a card being dragged (its offset in ctx.offsets) previews where it lands
  const drags = new Map<TreeItem, Drop>();
  for (const p of tree.all) {
    const o = ctx.offsets[p.id];
    const to = o && dropOf(tree, G, p, o);
    if (to) {
      drags.set(p, to);
    }
  }
  tree.all.forEach((p, k) => {
    const c = cards.get(p);
    if (!c) {
      return;
    }
    const [cx, cy] = right ? [c.v, c.u] : [c.u, c.v];
    const x = cx - cw / 2;
    const y = cy - ch / 2;
    const col = colors(p, T);
    const ink = nodeInk(T, col.text, col.stroke);
    const parts = [
      `<g data-part="${esc(p.id)}"${drags.has(p) ? ' opacity="0.45"' : ''}>`,
      `<rect x="${f(x)}" y="${f(y)}" width="${f(cw)}" height="${f(ch)}" rx="${f(rx)}" fill="${col.fill}" stroke="${col.stroke}" stroke-width="${f(T.strokeWidth || 1.5)}"${p.dashed ? ' stroke-dasharray="5 3"' : ''}/>`,
    ];
    let tx = x + pad;
    if (tree.avatars) {
      const r = av / 2;
      parts.push(
        `<circle cx="${f(tx + r)}" cy="${f(cy)}" r="${f(r)}" fill="${col.avatar}"${p.dashed ? ` stroke="${col.stroke}" stroke-dasharray="3 2"` : ''}/>`,
        `<text x="${f(tx + r)}" y="${f(cy)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 0.8)}" font-weight="700" fill="${col.text}">${esc(initials(p.name))}</text>`,
      );
      tx += av + avGap;
    }
    const sub = G.sub[k];
    const ny = sub ? cy - subFs * 0.7 : cy;
    parts.push(
      `<text x="${f(tx)}" y="${f(ny)}" dominant-baseline="central" font-size="${f(fs)}" font-weight="700" xml:space="preserve">${tspans(parseInline(G.name[k]), ink, T)}</text>`,
    );
    if (sub) {
      parts.push(
        `<text x="${f(tx)}" y="${f(cy + fs * 0.75)}" dominant-baseline="central" font-size="${f(subFs)}" xml:space="preserve">${tspans(parseInline(sub), { ...ink, text: T.node.sub }, T)}</text>`,
      );
    }
    parts.push('</g>');
    out.push(parts.join(''));
  });
  for (const [p, to] of drags) {
    out.push(preview(tree, G, p, to, ctx.offsets[p.id], T, rx));
  }
  out.push('</g>');
  return out.join('');
}

/**
 * the preview of a drop in progress: the target card ringed (or the slot
 * among the siblings marked) and a ghost of the card where it is dropped.
 * Only a drop that changes something gets one, so an offset left in the
 * layout that lands nowhere draws nothing.
 */
function preview(tree: Tree, G: Geometry, p: TreeItem, to: Drop, offset: Point, T: Theme, rx: number): string {
  const { bu, bv, cw, ch, fs } = G;
  const right = tree.direction === 'right';
  const xy = (u: number, v: number) => (right ? [v, u] : [u, v]);
  const accent = T.accent;
  const out: string[] = ['<g data-preview="drop" pointer-events="none">'];
  const ring = (q: TreeItem, dashed: boolean) => {
    const c = G.cards.get(q)!;
    const [cx, cy] = xy(c.u, c.v);
    const pad = fs * 0.25;
    return `<rect x="${f(cx - cw / 2 - pad)}" y="${f(cy - ch / 2 - pad)}" width="${f(cw + pad * 2)}" height="${f(ch + pad * 2)}" rx="${f(rx + pad)}" fill="none" stroke="${accent}" stroke-width="2.5"${dashed ? ' stroke-dasharray="6 4"' : ''}/>`;
  };
  if (to.type === 'parent') {
    out.push(ring(to.parent, false));
  } else if (to.swap) {
    out.push(ring(to.swap, true));
  } else {
    // a bar across the slot, as long as a card is deep
    const half = (to.across === 'v' ? bv : bu) / 2;
    const [a, b] =
      to.across === 'v'
        ? [xy(to.mark.u, to.mark.v - half), xy(to.mark.u, to.mark.v + half)]
        : [xy(to.mark.u - half, to.mark.v), xy(to.mark.u + half, to.mark.v)];
    out.push(
      `<path d="M${f(a[0])},${f(a[1])}L${f(b[0])},${f(b[1])}" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>`,
    );
  }
  const at = droppedAt(tree, G, p, offset);
  const [gx, gy] = xy(at.u, at.v);
  out.push(
    `<rect x="${f(gx - cw / 2)}" y="${f(gy - ch / 2)}" width="${f(cw)}" height="${f(ch)}" rx="${f(rx)}" fill="${accent}" fill-opacity="0.12" stroke="${accent}" stroke-width="1.5" stroke-dasharray="5 3"/>`,
    `<text x="${f(gx)}" y="${f(gy)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs)}" font-weight="700" fill="${accent}">${esc(G.name[tree.all.indexOf(p)])}</text>`,
    '</g>',
  );
  return out.join('');
}

/** the tree as an indented outline, for text output */
export function treeText(tree: Tree, opts: { ascii: boolean }): string[] {
  const [branch, last, pipe] = opts.ascii ? ['|-- ', '`-- ', '|   '] : ['├── ', '└── ', '│   '];
  const rows: string[] = [];
  const label = (p: TreeItem) =>
    p.name + (p.sub ? ` (${p.sub})` : '') + (p.aside ? ' [aside]' : '') + (p.dashed ? ' [open]' : '');
  const walk = (list: TreeItem[], lead: string) => {
    list.forEach((p, i) => {
      const end = i === list.length - 1;
      rows.push(lead + (end ? last : branch) + label(p));
      walk(p.children, lead + (end ? '    ' : pipe));
    });
  };
  for (const root of tree.roots) {
    rows.push(label(root));
    walk(root.children, '');
  }
  return rows;
}
