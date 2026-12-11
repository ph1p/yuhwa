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
  const nameW = (text: string) => segsW(parseInline(text), nfs, mono, measure, 700);
  const subW = (text: string) => segsW(parseInline(text), subFs, mono, measure);
  /** `text` cut to fit the card, and its width */
  const fit = (text: string, widthOf: (text: string) => number): [string, number] => {
    const full = widthOf(text);
    if (full <= maxText) {
      return [text, full];
    }
    const cut = ellipsize(text, (candidate) => widthOf(candidate) <= maxText) || '…';
    return [cut, widthOf(cut)];
  };
  const name: string[] = [];
  const sub: string[] = [];
  let textW = fs * 5;
  for (const item of tree.all) {
    const [nameText, nameWidth] = fit(item.name, nameW);
    const [subText, subWidth] = item.sub ? fit(item.sub, subW) : ['', 0];
    name.push(nameText);
    sub.push(subText);
    textW = Math.max(textW, nameWidth, subWidth);
  }
  // a little slack, so fonts that render wider than the measure still fit
  const cw = pad * 2 + av + avGap + textW + fs * 0.4;
  const hasSub = tree.all.some((item) => item.sub);
  const ch = Math.max(av, nfs * 1.3 + (hasSub ? subFs * 1.4 : 0)) + pad * 2;
  const right = tree.direction === 'right';
  const [bu, bv] = right ? [ch, cw] : [cw, ch];
  // gaps between siblings, between levels, and from the stem to an aside
  const siblingGap = right ? fs * 0.8 : fs * 1.2;
  const levelGap = fs * 2.6;
  const asideGap = fs * 1.2;
  const inset = Math.min(bu / 2, fs * 1.4);
  const step = bv + siblingGap * 0.6;
  /** the depth of a stack of `count` leaf children, from the band above it */
  const stackH = (count: number) => (count ? levelGap * 0.6 + count * step - siblingGap * 0.6 : 0);

  const groups: Group[] = [];
  const groupOf = new Map<TreeItem, Group>();
  for (const item of tree.all) {
    if (!item.children.length) {
      continue;
    }
    const asides = item.children.filter((child) => child.aside);
    const children = item.children.filter((child) => !child.aside);
    // left to right, children already run down a column: only a top-down tree stacks them
    const stacked = !right && children.length > tree.wrap && children.every((child) => !child.children.length);
    const group: Group = {
      parent: item,
      row: stacked ? [] : children,
      stack: stacked ? children : [],
      asides,
    };
    groups.push(group);
    groupOf.set(item, group);
  }
  /** the depth of the aside band under a parent */
  const band = (group: Group | undefined) => {
    const rows = Math.ceil((group?.asides.length ?? 0) / 2);
    return rows ? levelGap * 0.5 + rows * bv + (rows - 1) * siblingGap * 0.6 : 0;
  };

  // pass 1: extents of every subtree, children relative to their parent
  const rel = new Map<TreeItem, number>();
  const ext = new Map<TreeItem, Ext>();
  // tree.all is in reading order, a parent before its children: walk it backwards
  for (const item of [...tree.all].reverse()) {
    const group = groupOf.get(item);
    let reachLeft = bu / 2;
    let reachRight = bu / 2;
    let depth = bv;
    if (group) {
      const bandDepth = band(group);
      if (group.asides.length) {
        reachRight = Math.max(reachRight, asideGap + bu);
        if (group.asides.length > 1) {
          reachLeft = Math.max(reachLeft, asideGap + bu);
        }
      }
      depth = bv + bandDepth;
      if (group.stack.length) {
        reachRight = Math.max(reachRight, bu / 2 + inset * 2);
        depth += stackH(group.stack.length);
      }
      if (group.row.length) {
        let at = 0;
        const xs = group.row.map((child, k) => {
          const childExt = ext.get(child)!;
          if (k) {
            at += ext.get(group.row[k - 1])!.r + siblingGap + childExt.l;
          }
          return at;
        });
        const mid = (xs[0] + xs[xs.length - 1]) / 2;
        group.row.forEach((child, k) => rel.set(child, xs[k] - mid));
        const first = ext.get(group.row[0])!;
        const last = ext.get(group.row[group.row.length - 1])!;
        reachLeft = Math.max(reachLeft, mid - xs[0] + first.l);
        reachRight = Math.max(reachRight, xs[xs.length - 1] - mid + last.r);
        depth +=
          levelGap +
          maxOf(
            group.row.map((child) => ext.get(child)!.h),
            0,
          );
      }
    }
    ext.set(item, { l: reachLeft, r: reachRight, h: depth });
  }

  // pass 2: place the cards
  const cards = new Map<TreeItem, Card>();
  const place = (item: TreeItem, u: number, top: number) => {
    cards.set(item, { p: item, u, v: top + bv / 2 });
    const group = groupOf.get(item);
    if (!group) {
      return;
    }
    const below = top + bv;
    group.asides.forEach((aside, k) => {
      const side = k % 2 ? -1 : 1;
      const rowK = Math.floor(k / 2);
      cards.set(aside, {
        p: aside,
        u: u + side * (asideGap + bu / 2),
        v: below + levelGap * 0.5 + rowK * (bv + siblingGap * 0.6) + bv / 2,
      });
    });
    const after = below + band(group);
    group.stack.forEach((child, k) => {
      cards.set(child, { p: child, u: u + inset * 2, v: after + levelGap * 0.6 + k * step + bv / 2 });
    });
    const next = after + stackH(group.stack.length) + levelGap;
    for (const child of group.row) {
      place(child, u + rel.get(child)!, next);
    }
  };
  let at = 0;
  let naturalV = 0;
  tree.roots.forEach((root, k) => {
    const rootExt = ext.get(root)!;
    if (k) {
      at += siblingGap * 2;
    }
    place(root, at + rootExt.l, 0);
    at += rootExt.l + rootExt.r;
    naturalV = Math.max(naturalV, rootExt.h);
  });
  const naturalU = at;

  // `size DX DY` spreads the cards apart; the cards keep their size
  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const [spreadU, spreadV] = right ? [size.y, size.x] : [size.x, size.y];
  const scaleU = naturalU > bu + 1 ? 1 + Math.max(0, spreadU) / (naturalU - bu) : 1;
  const scaleV = naturalV > bv + 1 ? 1 + Math.max(0, spreadV) / (naturalV - bv) : 1;
  let minU = 0;
  for (const card of cards.values()) {
    card.u = bu / 2 + (card.u - bu / 2) * scaleU;
    card.v = bv / 2 + (card.v - bv / 2) * scaleV;
    minU = Math.min(minU, card.u - bu / 2);
  }
  // an aside on the left of a lone root can reach past zero
  let extentU = 0;
  let extentV = 0;
  for (const card of cards.values()) {
    card.u -= minU;
    extentU = Math.max(extentU, card.u + bu / 2);
    extentV = Math.max(extentV, card.v + bv / 2);
  }
  const [width, height] = right ? [extentV, extentU] : [extentU, extentV];
  return { fs, bu, bv, cw, ch, name, sub, cards, groups, inset, w: Math.max(width, cw), h: Math.max(height, ch) };
});

/** an item's card colors: its own color, else the theme's node colors */
function colors(item: TreeItem, theme: Theme) {
  const avatar = item.tone
    ? (ramp(item.tone, theme.dark ? 600 : 200) ?? inkColor(item.tone, theme, theme.accent))
    : (ramp('slate', theme.dark ? 700 : 200) ?? theme.group.fill);
  return { ...chipColors(item.tone, theme), avatar };
}

export function renderTree(tree: Tree, box: Box, ctx: PanelCtx): string {
  const theme = ctx.theme;
  const geo = geometry(tree, ctx);
  const { fs, bu, bv, cw, ch, cards } = geo;
  const right = tree.direction === 'right';
  /** u/v to x/y inside the panel */
  const xy = (u: number, v: number) => (right ? `${f(v)},${f(u)}` : `${f(u)},${f(v)}`);
  const line = theme.edge.stroke;
  const out: string[] = [`<g transform="translate(${f(box.x)},${f(box.y)})">`];

  // connectors first, under the cards
  const path: string[] = [];
  for (const group of geo.groups) {
    const parentCard = cards.get(group.parent)!;
    const bottom = parentCard.v + bv / 2;
    let stemEnd = bottom;
    for (const aside of group.asides) {
      const card = cards.get(aside)!;
      const edge = card.u > parentCard.u ? card.u - bu / 2 : card.u + bu / 2;
      path.push(`M${xy(parentCard.u, card.v)}L${xy(edge, card.v)}`);
      stemEnd = Math.max(stemEnd, card.v);
    }
    if (group.stack.length) {
      const rail = parentCard.u - bu / 2 + geo.inset;
      const last = cards.get(group.stack[group.stack.length - 1])!;
      path.push(`M${xy(rail, bottom)}L${xy(rail, last.v)}`);
      for (const child of group.stack) {
        const card = cards.get(child)!;
        path.push(`M${xy(rail, card.v)}L${xy(card.u - bu / 2, card.v)}`);
      }
    }
    if (group.row.length) {
      const kids = group.row.map((child) => cards.get(child)!);
      const top = kids[0].v - bv / 2;
      let above = bottom;
      for (const other of [...group.asides, ...group.stack]) {
        above = Math.max(above, cards.get(other)!.v + bv / 2);
      }
      const bus = (above + top) / 2;
      stemEnd = Math.max(stemEnd, bus);
      let lo = parentCard.u;
      let hi = parentCard.u;
      for (const kid of kids) {
        lo = Math.min(lo, kid.u);
        hi = Math.max(hi, kid.u);
      }
      if (hi - lo > 0.5) {
        path.push(`M${xy(lo, bus)}L${xy(hi, bus)}`);
      }
      for (const kid of kids) {
        path.push(`M${xy(kid.u, bus)}L${xy(kid.u, top)}`);
      }
    }
    if (group.asides.length || group.row.length) {
      // the stem also runs past a stack's rail when the parent has asides or a row below
      path.push(`M${xy(parentCard.u, bottom)}L${xy(parentCard.u, stemEnd)}`);
    }
  }
  if (path.length) {
    out.push(
      `<path d="${path.join('')}" fill="none" stroke="${line}" stroke-width="${f(theme.edgeWidth || 1.5)}" stroke-linejoin="round"/>`,
    );
  }

  const rx = Math.min(theme.radius, ch / 3);
  const pad = fs * 0.75;
  const av = tree.avatars ? fs * 2.3 : 0;
  const avGap = tree.avatars ? fs * 0.6 : 0;
  const subFs = fs * 0.85;
  // a card being dragged (its offset in ctx.offsets) previews where it lands
  const drags = new Map<TreeItem, Drop>();
  for (const item of tree.all) {
    const offset = ctx.offsets[item.id];
    const to = offset && dropOf(tree, geo, item, offset);
    if (to) {
      drags.set(item, to);
    }
  }
  tree.all.forEach((item, k) => {
    const card = cards.get(item);
    if (!card) {
      return;
    }
    const [cx, cy] = right ? [card.v, card.u] : [card.u, card.v];
    const x = cx - cw / 2;
    const y = cy - ch / 2;
    const palette = colors(item, theme);
    const ink = nodeInk(theme, palette.text, palette.stroke);
    const parts = [
      `<g data-part="${esc(item.id)}"${drags.has(item) ? ' opacity="0.45"' : ''}>`,
      `<rect x="${f(x)}" y="${f(y)}" width="${f(cw)}" height="${f(ch)}" rx="${f(rx)}" fill="${palette.fill}" stroke="${palette.stroke}" stroke-width="${f(theme.strokeWidth || 1.5)}"${item.dashed ? ' stroke-dasharray="5 3"' : ''}/>`,
    ];
    let tx = x + pad;
    if (tree.avatars) {
      const radius = av / 2;
      parts.push(
        `<circle cx="${f(tx + radius)}" cy="${f(cy)}" r="${f(radius)}" fill="${palette.avatar}"${item.dashed ? ` stroke="${palette.stroke}" stroke-dasharray="3 2"` : ''}/>`,
        `<text x="${f(tx + radius)}" y="${f(cy)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 0.8)}" font-weight="700" fill="${palette.text}">${esc(initials(item.name))}</text>`,
      );
      tx += av + avGap;
    }
    const sub = geo.sub[k];
    const ny = sub ? cy - subFs * 0.7 : cy;
    parts.push(
      `<text x="${f(tx)}" y="${f(ny)}" dominant-baseline="central" font-size="${f(fs)}" font-weight="700" xml:space="preserve">${tspans(parseInline(geo.name[k]), ink, theme)}</text>`,
    );
    if (sub) {
      parts.push(
        `<text x="${f(tx)}" y="${f(cy + fs * 0.75)}" dominant-baseline="central" font-size="${f(subFs)}" xml:space="preserve">${tspans(parseInline(sub), { ...ink, text: theme.node.sub }, theme)}</text>`,
      );
    }
    parts.push('</g>');
    out.push(parts.join(''));
  });
  for (const [item, to] of drags) {
    out.push(preview(tree, geo, item, to, ctx.offsets[item.id], theme, rx));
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
function preview(tree: Tree, geo: Geometry, item: TreeItem, to: Drop, offset: Point, theme: Theme, rx: number) {
  const { bu, bv, cw, ch, fs } = geo;
  const right = tree.direction === 'right';
  const xy = (u: number, v: number) => (right ? [v, u] : [u, v]);
  const accent = theme.accent;
  const out: string[] = ['<g data-preview="drop" pointer-events="none">'];
  const ring = (target: TreeItem, dashed: boolean) => {
    const card = geo.cards.get(target)!;
    const [cx, cy] = xy(card.u, card.v);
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
    const [start, end] =
      to.across === 'v'
        ? [xy(to.mark.u, to.mark.v - half), xy(to.mark.u, to.mark.v + half)]
        : [xy(to.mark.u - half, to.mark.v), xy(to.mark.u + half, to.mark.v)];
    out.push(
      `<path d="M${f(start[0])},${f(start[1])}L${f(end[0])},${f(end[1])}" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>`,
    );
  }
  const at = droppedAt(tree, geo, item, offset);
  const [gx, gy] = xy(at.u, at.v);
  out.push(
    `<rect x="${f(gx - cw / 2)}" y="${f(gy - ch / 2)}" width="${f(cw)}" height="${f(ch)}" rx="${f(rx)}" fill="${accent}" fill-opacity="0.12" stroke="${accent}" stroke-width="1.5" stroke-dasharray="5 3"/>`,
    `<text x="${f(gx)}" y="${f(gy)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs)}" font-weight="700" fill="${accent}">${esc(geo.name[tree.all.indexOf(item)])}</text>`,
    '</g>',
  );
  return out.join('');
}

/** the tree as an indented outline, for text output */
export function treeText(tree: Tree, opts: { ascii: boolean }): string[] {
  const [branch, last, pipe] = opts.ascii ? ['|-- ', '`-- ', '|   '] : ['├── ', '└── ', '│   '];
  const rows: string[] = [];
  const label = (item: TreeItem) =>
    item.name + (item.sub ? ` (${item.sub})` : '') + (item.aside ? ' [aside]' : '') + (item.dashed ? ' [open]' : '');
  const walk = (list: TreeItem[], lead: string) => {
    list.forEach((item, i) => {
      const end = i === list.length - 1;
      rows.push(lead + (end ? last : branch) + label(item));
      walk(item.children, lead + (end ? '    ' : pipe));
    });
  };
  for (const root of tree.roots) {
    rows.push(label(root));
    walk(root.children, '');
  }
  return rows;
}
