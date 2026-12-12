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
 * colors a category (or a cause) and everything under it; categories without
 * one take the next series color.
 *
 * Header options: `direction: right` (head on the right, the default) or
 * `left`; `colors: categories | mono`.
 *
 * Draggable parts (`layout { why process by 40 }`): a category, by its part id,
 * adds room before its bone along the spine.
 *
 * Editors list the effect, categories and causes with their text; a category
 * or cause moves up or down, or goes, with what is under it, and takes new
 * children (`ishikawa/edit.ts`).
 */
import type { YuhwaPlugin, PanelCtx, PanelEditing, PanelKind, PanelHandle, Box } from '../plugin.ts';
import { perPass, f, inkColor, nodeInk, parseInline, plainText, segsW, tspans } from '../plugin.ts';
import { BRANCH_PALETTE as PALETTE, treeLines, walk, maxOf } from './shared.ts';
import { editIshikawa, ishikawaParts } from './ishikawa/edit.ts';
import { nodeParts, parseIshikawa, type Fish, type FNode } from './ishikawa/parse.ts';

/** a bone leans back this much per px it reaches away from the spine */
const SLANT = 0.5;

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
  textW: number;
  /** where its text ends */
  textX: number;
  /** x of the stem its children hang from, when it has any */
  stem?: number;
  /** distance of its last child, for the stem */
  stemTo?: number;
}

interface Bone {
  node: FNode;
  part: string;
  side: -1 | 1;
  color: string | undefined;
  /** x of its foot on the spine */
  x: number;
  rows: Row[];
  labelW: number;
  textW: number;
}

const geometry = perPass(function geometry(root: FNode, ctx: PanelCtx) {
  const { theme, measure } = ctx;
  const fs = ctx.fs * 0.9;
  const mono = ctx.props.colors === 'mono';
  const flip = ctx.props.direction === 'left';
  const nodes = walk(root);
  const partOf = new Map(nodeParts(nodes).map((id, index) => [nodes[index], id]));
  // room a drag added before a bone, along the spine toward the head
  const room = (part: string) => Math.max(0, (flip ? -1 : 1) * (ctx.offsets[part]?.x ?? 0));
  const lineHeight = (font: number) => font * 1.75;
  const labelH = fs * 1.9;
  const labelGap = fs * 0.7;
  const pad = fs * 0.35;
  const width = (text: string, font: number, weight = 400) =>
    segsW(parseInline(text), font, theme.mono, measure, weight);

  // rows of each bone, top to bottom, with their size
  const bones: Bone[] = root.children.map((category, index) => {
    const color = category.tone ?? (mono ? undefined : PALETTE[index % PALETTE.length]);
    const rows: Row[] = [];
    const add = (node: FNode, depth: number, inherited: string | undefined) => {
      const font = depth ? fs * 0.8 : fs * 0.88;
      const rowColor = node.tone ?? inherited;
      rows.push({
        node,
        depth,
        font,
        color: rowColor,
        dist: 0,
        left: 0,
        end: 0,
        textX: 0,
        textW: width(node.text, font),
      });
      for (const child of node.children) {
        add(child, depth + 1, rowColor);
      }
    };
    for (const child of category.children) {
      add(child, 0, color);
    }
    const textW = width(category.text, fs, 700);
    return {
      node: category,
      part: partOf.get(category)!,
      side: index % 2 ? 1 : -1,
      color,
      x: 0,
      rows,
      labelW: textW + fs * 1.6,
      textW,
    };
  });

  // every bone on a side reaches as far as the longest one there
  const need = (bone: Bone) => labelGap + bone.rows.reduce((sum, row) => sum + lineHeight(row.font), 0) + fs * 0.9;
  const reach: Record<number, number> = { [-1]: fs * 3, [1]: fs * 3 };
  for (const bone of bones) {
    reach[bone.side] = Math.max(reach[bone.side], need(bone));
  }

  // rows packed toward the label, in reading order; x relative to the foot
  for (const bone of bones) {
    const boneReach = reach[bone.side];
    const total = bone.rows.reduce((sum, row) => sum + lineHeight(row.font), 0);
    // top bones read down toward the spine, bottom bones away from it
    let at = bone.side < 0 ? boneReach - labelGap : boneReach - labelGap - total;
    const parents: Row[] = [];
    for (const row of bone.rows) {
      const rowHeight = lineHeight(row.font);
      if (bone.side < 0) {
        row.dist = at - rowHeight + row.font * 0.35;
        at -= rowHeight;
      } else {
        at += rowHeight;
        row.dist = at - row.font * 0.35;
      }
      parents.length = row.depth;
      const parent = parents[row.depth - 1];
      if (parent) {
        if (parent.stem === undefined) {
          parent.stem = Math.max(parent.left + fs * 0.4, parent.end - fs * 1.1);
        }
        parent.stemTo = row.dist;
        row.end = parent.stem;
      } else {
        row.end = -row.dist * SLANT;
      }
      // text above a cause's line on a top bone sits where the bone has leaned further back
      row.textX = row.end - pad - (!row.depth && bone.side < 0 ? row.font * 0.9 * SLANT : 0);
      row.left = row.textX - row.textW - fs * 0.15;
      parents[row.depth] = row;
    }
  }

  // feet along the spine: each bone clears the one before it on its side
  const gap = fs * 1.2;
  const labelLeft = (bone: Bone) => -reach[bone.side] * SLANT - bone.labelW / 2;
  const labelRight = (bone: Bone) => -reach[bone.side] * SLANT + bone.labelW / 2;
  let lastX = 0;
  bones.forEach((bone, index) => {
    let at = index ? bones[index - 1].x + fs * 2.2 : 0;
    for (let earlier = index - 1; earlier >= 0; earlier--) {
      const previous = bones[earlier];
      if (previous.side !== bone.side) {
        continue;
      }
      // its rows against that bone, its label against that label
      for (const row of bone.rows) {
        at = Math.max(at, previous.x - row.dist * SLANT - row.left + gap);
      }
      at = Math.max(at, previous.x + labelRight(previous) - labelLeft(bone) + gap);
      break;
    }
    bone.x = at + room(bone.part);
    lastX = bone.x;
  });

  // the head, its text wrapped to a few words a line
  const headFont = fs * 1.05;
  const maxW = fs * 11;
  const lines: string[] = [];
  for (const word of root.text.split(/\s+/)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && width(`${last} ${word}`, headFont, 700) <= maxW) {
      lines[lines.length - 1] = `${last} ${word}`;
    } else {
      lines.push(word);
    }
  }
  const headW = maxOf(lines.map((line) => width(line, headFont, 700))) + headFont * 2;
  const headH = lines.length * headFont * 1.3 + headFont * 1.3;
  const lastRight = bones.length ? maxOf(bones.map((bone) => bone.x + Math.max(0, labelRight(bone)))) : fs * 6;
  const headX = Math.max(lastX, lastRight) + fs * 1.6;

  const above = bones.some((bone) => bone.side < 0) ? reach[-1] + labelH : 0;
  const below = bones.some((bone) => bone.side > 0) ? reach[1] + labelH : 0;
  const spineY = Math.max(above, headH / 2, fs);
  const height = spineY + Math.max(below, headH / 2, fs);

  // leftmost ink, the tail included
  let minX = -fs * 1.6;
  for (const bone of bones) {
    minX = Math.min(minX, bone.x + labelLeft(bone), ...bone.rows.map((row) => bone.x + row.left));
  }
  // the tail clears the causes that sit close to the spine
  let tailX = -fs * 0.8;
  for (const bone of bones) {
    for (const row of bone.rows) {
      if (row.dist < fs * 1.6) {
        tailX = Math.min(tailX, bone.x + row.left - fs * 0.6);
      }
    }
  }
  minX = Math.min(minX, tailX - fs * 0.9);
  const shift = -minX;
  for (const bone of bones) {
    bone.x += shift;
  }
  return {
    fs,
    headFont,
    labelH,
    reach,
    bones,
    spineY,
    tailX: tailX + shift,
    head: { x: headX + shift, y: spineY - headH / 2, w: headW, h: headH, lines },
    w: headX + shift + headW,
    h: height,
  };
});

function renderIshikawa(root: Fish, box: Box, ctx: PanelCtx): string {
  if (!root) {
    return '';
  }
  const theme = ctx.theme;
  const geo = geometry(root, ctx);
  const flip = ctx.props.direction === 'left';
  // drawn with the head on the right; `left` mirrors every x
  const X = (value: number) => f(box.x + (flip ? geo.w - value : value));
  const Y = (value: number) => f(box.y + value);
  const anchor = (align: 'start' | 'end' | 'middle') =>
    flip && align !== 'middle' ? (align === 'start' ? 'end' : 'start') : align;
  const ink = (color: string | undefined, fallback = theme.edge.ink) => inkColor(color, theme, fallback);
  const text = (
    x: number,
    y: number,
    content: string,
    font: number,
    align: 'start' | 'end' | 'middle',
    weight = 400,
    color?: string,
  ) =>
    `<text x="${X(x)}" y="${Y(y)}" dominant-baseline="central" text-anchor="${anchor(align)}" font-size="${f(font)}"${weight !== 400 ? ` font-weight="${weight}"` : ''} xml:space="preserve">${tspans(parseInline(content), nodeInk(theme, color ?? theme.node.text), theme)}</text>`;
  const out: string[] = [];
  const { spineY, fs } = geo;

  // spine and tail
  const head = geo.head;
  out.push(
    `<path d="M${X(geo.tailX)},${Y(spineY)}H${X(head.x)}" stroke="${theme.edge.ink}" stroke-width="3" stroke-linecap="round"/>`,
    `<path d="M${X(geo.tailX - fs * 0.9)},${Y(spineY - fs * 0.9)}L${X(geo.tailX)},${Y(spineY)}L${X(geo.tailX - fs * 0.9)},${Y(spineY + fs * 0.9)}" fill="none" stroke="${theme.edge.ink}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
  );

  for (const bone of geo.bones) {
    const boneReach = geo.reach[bone.side];
    const boneInk = ink(bone.color);
    const topX = bone.x - boneReach * SLANT;
    const topY = spineY + bone.side * boneReach;
    out.push(
      `<path d="M${X(topX)},${Y(topY)}L${X(bone.x)},${Y(spineY)}" stroke="${boneInk}" stroke-width="2.2" stroke-linecap="round"/>`,
    );
    // the category label at the far end of the bone
    const tone = bone.color ? theme.tone(bone.color) : undefined;
    const labelY = bone.side < 0 ? topY - geo.labelH : topY;
    const labelX = flip ? geo.w - (topX + bone.labelW / 2) : topX - bone.labelW / 2;
    out.push(
      `<rect x="${f(box.x + labelX)}" y="${Y(labelY)}" width="${f(bone.labelW)}" height="${f(geo.labelH)}" rx="${f(Math.min(theme.radius + 2, geo.labelH / 2))}" fill="${tone?.fill ?? theme.node.fill}" stroke="${tone?.stroke ?? theme.node.stroke}" stroke-width="1.5"/>`,
      text(topX, labelY + geo.labelH / 2, bone.node.text, fs, 'middle', 700, tone?.text),
    );
    // causes: text on an underline that runs into the bone (or a stem)
    for (const row of bone.rows) {
      const y = spineY + bone.side * row.dist;
      const rowInk = ink(row.color);
      out.push(
        `<path d="M${X(bone.x + row.left)},${Y(y)}H${X(bone.x + row.end)}" stroke="${rowInk}" stroke-width="${row.depth ? 1 : 1.4}" stroke-linecap="round" opacity="0.75"/>`,
        text(
          bone.x + row.textX,
          y - row.font * 0.62,
          row.node.text,
          row.font,
          'end',
          400,
          row.depth ? theme.node.sub : undefined,
        ),
      );
      if (row.stem !== undefined && row.stemTo !== undefined) {
        out.push(
          `<path d="M${X(bone.x + row.stem)},${Y(y)}V${Y(spineY + bone.side * row.stemTo)}" stroke="${rowInk}" stroke-width="1" opacity="0.75"/>`,
        );
      }
    }
  }

  // the head: the effect
  const tone = root.tone ? theme.tone(root.tone) : undefined;
  const headX = flip ? geo.w - head.x - head.w : head.x;
  out.push(
    `<rect x="${f(box.x + headX)}" y="${Y(head.y)}" width="${f(head.w)}" height="${f(head.h)}" rx="${f(Math.min(head.h / 2, geo.headFont * 1.4))}" fill="${tone?.fill ?? theme.node.fill}" stroke="${tone?.stroke ?? theme.accent}" stroke-width="2.5"/>`,
  );
  head.lines.forEach((line, index) => {
    const y = head.y + geo.headFont * 0.65 + geo.headFont * 1.3 * (index + 0.5);
    out.push(text(head.x + head.w / 2, y, line, geo.headFont, 'middle', 700, tone?.text));
  });
  return out.join('');
}

const EXAMPLE = `ishikawa why "Blurry photo" {
  Blurry photo
    Process
      Out of focus
      Shutter speed too slow
    User
      Shaky hands
    Equipment
      Lens
        Dirty lens
        Damaged lens
    Environment [amber]
      Too dark
}`;

/** the effect, then each category with its causes as an indented tree */
function ishikawaText(effect: Fish, opts: { ascii: boolean }): string[] {
  if (!effect) {
    return [];
  }
  return [
    `Effect: ${plainText(effect.text)}`,
    ...treeLines(effect.children, (child) => plainText(child.text), opts.ascii),
  ];
}

export const ishikawaKind: PanelKind<Fish> = {
  name: 'ishikawa',
  title: 'Ishikawa diagram',
  description: 'A fishbone of causes grouped by category, leading to one effect.',
  keywords: [],
  aliases: { fishbone: '' },
  guide:
    'indentation is the tree: the first line is the effect (the head), lines one level in are categories (bones above and below the spine), deeper lines causes and sub-causes; `-` / `*` bullets are optional. A trailing `[color]` tints a category or cause and everything under it.',
  syntax: 'ishikawa id "Title" { Effect\\n  Category [blue]\\n    Cause\\n      Sub-cause }',
  layoutParts: 'a category by its part id adds room before its bone along the spine',
  options: { direction: ['right', 'left'], colors: ['categories', 'mono'] },
  help: {
    direction: 'side of the head: right (default) or left',
    colors: 'categories: a series color per bone (default); mono: none',
  },
  parse: parseIshikawa,
  example: EXAMPLE,
  text: ishikawaText,
  measure(root, ctx) {
    if (!root) {
      return { w: 0, h: 0 };
    }
    const geo = geometry(root, ctx);
    return { w: geo.w, h: geo.h };
  },
  render: renderIshikawa,
};

/** The editor's half of {@link ishikawaKind}: drag handles and part edits. */
export const ishikawaEditing: PanelEditing<Fish> = {
  parts: ishikawaParts,
  editPart: editIshikawa,
  adds: 'category',
  handles(root, box, ctx) {
    if (!root) {
      return [];
    }
    const geo = geometry(root, ctx);
    const flip = ctx.props.direction === 'left';
    // one per category, on its label at the far end of the bone
    return geo.bones.map((bone): PanelHandle => {
      const boneReach = geo.reach[bone.side];
      const topX = bone.x - boneReach * SLANT;
      const labelY = bone.side < 0 ? geo.spineY - boneReach - geo.labelH : geo.spineY + boneReach;
      return {
        part: bone.part,
        x: box.x + (flip ? geo.w - topX : topX),
        y: box.y + labelY + geo.labelH / 2,
        axis: 'x',
        title: `move ${bone.node.text}`,
      };
    });
  },
};

export const ishikawa: YuhwaPlugin = {
  name: 'ishikawa',
  description: 'Adds the ishikawa (fishbone) panel.',
  panels: [ishikawaKind],
};
