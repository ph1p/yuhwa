/**
 * Ishikawa (fishbone) diagrams as a panel:
 *
 *   ishikawa why "Blurry photo" {
 *     Blurry photo
 *       Process
 *         Out of focus
 *         Shutter speed too slow
 *       Equipment [amber]
 *         Lens
 *           Dirty lens
 *           Damaged lens
 *       Environment
 *         Too dark
 *   }
 *
 * Indentation is the tree, as in a mind map: the first line is the effect,
 * drawn as the fish's head at the end of the spine. Each line one level in is
 * a category, drawn as a bone that slants into the spine, alternating above
 * and below it; deeper lines are causes along the bone, and causes of causes
 * hang below them. `- ` and `* ` bullets are optional. A trailing `[color]`
 * colours a category (or a cause) and everything under it; categories without
 * one take the next colour of the palette.
 *
 * Header options: `direction: right` (head on the right, the default) or
 * `left`; `colors: categories | mono`.
 */
import type { YuhwaPlugin, PanelCtx, PanelKind, Box, Theme } from '../plugin.ts';
import {
  perPass,
  recolor,
  serializeProps,
  splitTrailingProps,
  onlyColor,
  f,
  inkColor,
  nodeInk,
  parseInline,
  segsW,
  tspans,
} from '../plugin.ts';
import { BRANCH_PALETTE as PALETTE, BULLET, slug, unquote, walk, isComment, indentOf, indentTree } from './shared.ts';

interface FNode {
  text: string;
  tone?: string;
  /** body line of the node */
  line: number;
  children: FNode[];
}

/** the effect (head) and its categories (bones) */
type Fish = FNode | null;

/** a bone leans back this much per px it reaches away from the spine */
const SLANT = 0.5;

function parseIshikawa(body: string[], _props: unknown, warn: (i: number, msg: string) => void): Fish {
  let root: FNode | null = null;
  let rootIndent = 0;
  const tree = indentTree<FNode>(1);
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return;
    }
    let indent = indentOf(raw);
    const [text, p] = splitTrailingProps(line.replace(BULLET, ''), onlyColor);
    const node: FNode = { text: unquote(text), tone: p.color, line: i, children: [] };
    if (!node.text) {
      return warn(i, 'ishikawa: a line needs some text');
    }
    if (!root) {
      root = node;
      rootIndent = indent;
      tree.push(indent, node);
      return;
    }
    // a line as shallow as the effect is one more category
    if (indent <= rootIndent) {
      indent = rootIndent + 0.5;
    }
    tree.parent(indent)!.children.push(node);
    tree.push(indent, node);
  });
  return root;
}

/** part ids: the effect is `effect`, others their slug when unique, else `n<k>` in reading order */
function nodeParts(nodes: FNode[]): string[] {
  const slugs = nodes.map((n) => slug(n.text));
  const counts = new Map<string, number>();
  for (const s of slugs) {
    counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  return nodes.map((_, i) => {
    if (i === 0) {
      return 'effect';
    }
    const s = slugs[i];
    return s && counts.get(s) === 1 && !/^(n\d+|effect)$/.test(s) ? s : `n${i}`;
  });
}

interface Row {
  node: FNode;
  /** 0 a cause on the bone, 1 and deeper its sub-causes */
  depth: number;
  font: number;
  color: string | undefined;
  /** distance of the row's underline from the spine */
  dist: number;
  /** underline from `left` to `end`, relative to the bone's foot on the spine */
  left: number;
  end: number;
  tw: number;
  /** where its text ends */
  tx: number;
  /** x of the stem its children hang from, when it has any */
  stem?: number;
  /** distance of its last child, for the stem */
  stemTo?: number;
}

interface Bone {
  node: FNode;
  side: -1 | 1;
  color: string | undefined;
  /** x of its foot on the spine */
  x: number;
  rows: Row[];
  lw: number;
  tw: number;
}

const geometry = perPass(function geometry(root: FNode, ctx: PanelCtx) {
  const { theme: T, measure } = ctx;
  const fs = ctx.fs * 0.9;
  const mono = ctx.props.colors === 'mono';
  const cfs = fs;
  const lh = (font: number) => font * 1.75;
  const labelH = cfs * 1.9;
  const labelGap = fs * 0.7;
  const pad = fs * 0.35;
  const width = (text: string, font: number, weight = 400) => segsW(parseInline(text), font, T.mono, measure, weight);

  // rows of each bone, top to bottom, with their size
  const bones: Bone[] = root.children.map((c, k) => {
    const color = c.tone ?? (mono ? undefined : PALETTE[k % PALETTE.length]);
    const rows: Row[] = [];
    const add = (n: FNode, depth: number, inherited: string | undefined) => {
      const font = depth ? fs * 0.8 : fs * 0.88;
      const col = n.tone ?? inherited;
      rows.push({ node: n, depth, font, color: col, dist: 0, left: 0, end: 0, tx: 0, tw: width(n.text, font) });
      for (const ch of n.children) {
        add(ch, depth + 1, col);
      }
    };
    for (const ch of c.children) {
      add(ch, 0, color);
    }
    const tw = width(c.text, cfs, 700);
    return { node: c, side: k % 2 ? 1 : -1, color, x: 0, rows, lw: tw + cfs * 1.6, tw };
  });

  // every bone on a side reaches as far as the longest one there
  const need = (b: Bone) => labelGap + b.rows.reduce((s, r) => s + lh(r.font), 0) + fs * 0.9;
  const reach = { [-1]: fs * 3, [1]: fs * 3 } as Record<number, number>;
  for (const b of bones) {
    reach[b.side] = Math.max(reach[b.side], need(b));
  }

  // rows packed toward the label, in reading order; x relative to the foot
  for (const b of bones) {
    const L = reach[b.side];
    const total = b.rows.reduce((s, r) => s + lh(r.font), 0);
    // top bones read down toward the spine, bottom bones away from it
    let at = b.side < 0 ? L - labelGap : L - labelGap - total;
    const parents: Row[] = [];
    for (const r of b.rows) {
      const h = lh(r.font);
      if (b.side < 0) {
        r.dist = at - h + r.font * 0.35;
        at -= h;
      } else {
        at += h;
        r.dist = at - r.font * 0.35;
      }
      parents.length = r.depth;
      const parent = parents[r.depth - 1];
      if (parent) {
        if (parent.stem === undefined) {
          parent.stem = Math.max(parent.left + fs * 0.4, parent.end - fs * 1.1);
        }
        parent.stemTo = r.dist;
        r.end = parent.stem;
      } else {
        r.end = -r.dist * SLANT;
      }
      // text above a cause's line on a top bone sits where the bone has leaned further back
      r.tx = r.end - pad - (!r.depth && b.side < 0 ? r.font * 0.9 * SLANT : 0);
      r.left = r.tx - r.tw - fs * 0.15;
      parents[r.depth] = r;
    }
  }

  // feet along the spine: each bone clears the one before it on its side
  const gap = fs * 1.2;
  const labelLeft = (b: Bone) => -reach[b.side] * SLANT - b.lw / 2;
  const labelRight = (b: Bone) => -reach[b.side] * SLANT + b.lw / 2;
  let x = 0;
  bones.forEach((b, k) => {
    let at = k ? bones[k - 1].x + fs * 2.2 : 0;
    for (let j = k - 1; j >= 0; j--) {
      const p = bones[j];
      if (p.side !== b.side) {
        continue;
      }
      // its rows against that bone, its label against that label
      for (const r of b.rows) {
        at = Math.max(at, p.x - r.dist * SLANT - r.left + gap);
      }
      at = Math.max(at, p.x + labelRight(p) - labelLeft(b) + gap);
      break;
    }
    b.x = at;
    x = at;
  });

  // the head, its text wrapped to a few words a line
  const hfs = fs * 1.05;
  const maxW = fs * 11;
  const lines: string[] = [];
  for (const word of root.text.split(/\s+/)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && width(`${last} ${word}`, hfs, 700) <= maxW) {
      lines[lines.length - 1] = `${last} ${word}`;
    } else {
      lines.push(word);
    }
  }
  const hw = Math.max(...lines.map((l) => width(l, hfs, 700))) + hfs * 2;
  const hh = lines.length * hfs * 1.3 + hfs * 1.3;
  const lastRight = bones.length ? Math.max(...bones.map((b) => b.x + Math.max(0, labelRight(b)))) : fs * 6;
  const headX = Math.max(x, lastRight) + fs * 1.6;

  const above = bones.some((b) => b.side < 0) ? reach[-1] + labelH : 0;
  const below = bones.some((b) => b.side > 0) ? reach[1] + labelH : 0;
  const spineY = Math.max(above, hh / 2, fs);
  const h = spineY + Math.max(below, hh / 2, fs);

  // leftmost ink, the tail included
  let minX = -fs * 1.6;
  for (const b of bones) {
    minX = Math.min(minX, b.x + labelLeft(b), ...b.rows.map((r) => b.x + r.left));
  }
  // the tail clears the causes that sit close to the spine
  let tailX = -fs * 0.8;
  for (const b of bones) {
    for (const r of b.rows) {
      if (r.dist < fs * 1.6) {
        tailX = Math.min(tailX, b.x + r.left - fs * 0.6);
      }
    }
  }
  minX = Math.min(minX, tailX - fs * 0.9);
  const shift = -minX;
  for (const b of bones) {
    b.x += shift;
  }
  return {
    fs,
    cfs,
    hfs,
    labelH,
    reach,
    bones,
    spineY,
    tailX: tailX + shift,
    head: { x: headX + shift, y: spineY - hh / 2, w: hw, h: hh, lines },
    w: headX + shift + hw,
    h,
  };
});

function renderIshikawa(root: Fish, box: Box, ctx: PanelCtx): string {
  if (!root) {
    return '';
  }
  const T: Theme = ctx.theme;
  const g = geometry(root, ctx);
  const flip = ctx.props.direction === 'left';
  // drawn with the head on the right; `left` mirrors every x
  const X = (v: number) => f(box.x + (flip ? g.w - v : v));
  const Y = (v: number) => f(box.y + v);
  const anchor = (a: 'start' | 'end' | 'middle') => (flip && a !== 'middle' ? (a === 'start' ? 'end' : 'start') : a);
  const ink = (c: string | undefined, fallback = T.edge.ink) => inkColor(c, T, fallback);
  const text = (
    x: number,
    y: number,
    s: string,
    font: number,
    a: 'start' | 'end' | 'middle',
    weight = 400,
    color?: string,
  ) =>
    `<text x="${X(x)}" y="${Y(y)}" dominant-baseline="central" text-anchor="${anchor(a)}" font-size="${f(font)}"${weight !== 400 ? ` font-weight="${weight}"` : ''} xml:space="preserve">${tspans(parseInline(s), nodeInk(T, color ?? T.node.text), T)}</text>`;
  const out: string[] = [];
  const { spineY, fs } = g;

  // spine and tail
  const hd = g.head;
  out.push(
    `<path d="M${X(g.tailX)},${Y(spineY)}H${X(hd.x)}" stroke="${T.edge.ink}" stroke-width="3" stroke-linecap="round"/>`,
    `<path d="M${X(g.tailX - fs * 0.9)},${Y(spineY - fs * 0.9)}L${X(g.tailX)},${Y(spineY)}L${X(g.tailX - fs * 0.9)},${Y(spineY + fs * 0.9)}" fill="none" stroke="${T.edge.ink}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
  );

  for (const b of g.bones) {
    const L = g.reach[b.side];
    const c = ink(b.color);
    const topX = b.x - L * SLANT;
    const topY = spineY + b.side * L;
    out.push(
      `<path d="M${X(topX)},${Y(topY)}L${X(b.x)},${Y(spineY)}" stroke="${c}" stroke-width="2.2" stroke-linecap="round"/>`,
    );
    // the category label at the far end of the bone
    const tc = b.color ? T.tone(b.color) : undefined;
    const ly = b.side < 0 ? topY - g.labelH : topY;
    const lx = flip ? g.w - (topX + b.lw / 2) : topX - b.lw / 2;
    out.push(
      `<rect x="${f(box.x + lx)}" y="${Y(ly)}" width="${f(b.lw)}" height="${f(g.labelH)}" rx="${f(Math.min(T.radius + 2, g.labelH / 2))}" fill="${tc?.fill ?? T.node.fill}" stroke="${tc?.stroke ?? T.node.stroke}" stroke-width="1.5"/>`,
      text(topX, ly + g.labelH / 2, b.node.text, g.cfs, 'middle', 700, tc?.text),
    );
    // causes: text on an underline that runs into the bone (or a stem)
    for (const r of b.rows) {
      const y = spineY + b.side * r.dist;
      const rc = ink(r.color);
      out.push(
        `<path d="M${X(b.x + r.left)},${Y(y)}H${X(b.x + r.end)}" stroke="${rc}" stroke-width="${r.depth ? 1 : 1.4}" stroke-linecap="round" opacity="0.75"/>`,
        text(b.x + r.tx, y - r.font * 0.62, r.node.text, r.font, 'end', 400, r.depth ? T.node.sub : undefined),
      );
      if (r.stem !== undefined && r.stemTo !== undefined) {
        out.push(
          `<path d="M${X(b.x + r.stem)},${Y(y)}V${Y(spineY + b.side * r.stemTo)}" stroke="${rc}" stroke-width="1" opacity="0.75"/>`,
        );
      }
    }
  }

  // the head: the effect
  const tc = root.tone ? T.tone(root.tone) : undefined;
  const hx = flip ? g.w - hd.x - hd.w : hd.x;
  out.push(
    `<rect x="${f(box.x + hx)}" y="${Y(hd.y)}" width="${f(hd.w)}" height="${f(hd.h)}" rx="${f(Math.min(hd.h / 2, g.hfs * 1.4))}" fill="${tc?.fill ?? T.node.fill}" stroke="${tc?.stroke ?? T.accent}" stroke-width="2.5"/>`,
  );
  hd.lines.forEach((l, k) => {
    const y = hd.y + g.hfs * 0.65 + g.hfs * 1.3 * (k + 0.5);
    out.push(text(hd.x + hd.w / 2, y, l, g.hfs, 'middle', 700, tc?.text));
  });
  return out.join('');
}

export const ishikawaKind: PanelKind<Fish> = {
  name: 'ishikawa',
  aliases: { fishbone: '' },
  guide:
    'indentation is the tree: the first line is the effect (the head), lines one level in are categories (bones above and below the spine), deeper lines causes and sub-causes; `-` / `*` bullets are optional. A trailing `[color]` tints a category or cause and everything under it.',
  syntax: 'ishikawa id "Title" { Effect\\n  Category [blue]\\n    Cause\\n      Sub-cause }',
  options: { direction: ['right', 'left'], colors: ['categories', 'mono'] },
  help: {
    direction: 'side of the head: right (default) or left',
    colors: 'categories: a palette colour per bone (default); mono: none',
  },
  parse: parseIshikawa,
  measure(root, ctx) {
    if (!root) {
      return { w: 0, h: 0 };
    }
    const g = geometry(root, ctx);
    return { w: g.w, h: g.h };
  },
  render: renderIshikawa,
  parts(root) {
    if (!root) {
      return [];
    }
    const nodes = walk(root);
    const cats = new Set(root.children);
    return nodeParts(nodes).map((id, i) => ({
      id,
      label: nodes[i].text,
      kind: i === 0 ? 'effect' : cats.has(nodes[i]) ? 'category' : 'cause',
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
    const [head] = splitTrailingProps(body[n.line], onlyColor);
    const props = serializeProps(tone ? { color: tone } : {});
    out[n.line] = head.trimEnd() + (props ? ` [${props}]` : '');
    return out;
  }),
};

export const ishikawa: YuhwaPlugin = {
  name: 'ishikawa',
  panels: [ishikawaKind],
};
