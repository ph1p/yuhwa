/**
 * Trees as a panel: `tree` for any hierarchy, `orgchart` for people.
 *
 *   tree animals "Animals" {
 *     wrap: 4
 *     direction: down
 *     Animals
 *       Mammals [sub: warm-blooded]
 *         Dog
 *         Cat
 *       Birds [sub: feathers, amber]
 *       Notes [aside]
 *   }
 *
 *   orgchart eng "Engineering" {
 *     Ada Lovelace [sub: CEO]
 *       Grace Hopper [sub: CTO, blue]
 *         Linus
 *       Alan [sub: Chief of staff, aside]
 *   }
 *
 * One item per line, and indentation is what sits under what; several
 * top-level items draw a forest side by side. Trailing props: `sub: text`
 * (the muted second line), a color, `aside` (drawn beside the parent's stem
 * instead of in the level below, like an assistant) and `dashed` (a vacancy,
 * a contractor, anything tentative). A dedent that lands between two levels
 * warns. Both kinds are the same panel: `orgchart` only shows the avatars
 * (`avatars: show`) by default, `tree` hides them.
 *
 * The tree is laid out top-down (or left to right with `direction: right`)
 * with orthogonal connectors: parent, stem, bus, children. A parent with more
 * than `wrap` children that are all leaves stacks them under itself on a side
 * rail, so wide levels stay compact (top-down only: left to right, children
 * already run down a column).
 *
 * Draggable parts: `size DX DY` (`layout { eng size by 80 40 }`) spreads the
 * cards apart, and every card is a handle. Dropped on another card, an item
 * becomes that item's child, with everything under it; dropped beside its
 * siblings, it moves to that place in the row. An aside dropped on a sibling
 * aside takes its place. While a card is dragged, the render previews the
 * drop. The drop is written into the body, and a drop that changes nothing
 * leaves the body as it was, so no layout entry stays behind.
 */
import type { PanelHandle, PanelKind, Point, YuhwaPlugin } from '../plugin.ts';
import { moveActions } from './shared.ts';
import { dropOf } from './tree/drop.ts';
import { editTree, ITEM_FIELDS, reorder, reparent, reparse, siblingsOf } from './tree/edit.ts';
import { AVATARS, DIRECTIONS, parseTree, type Tree, type TreeItem } from './tree/parse.ts';
import { type Geometry, geometry, renderTree, treeText } from './tree/render.ts';

export type { Tree, TreeItem } from './tree/parse.ts';

const GUIDE =
  'one item per line; indentation is what sits under what, and several top-level items are drawn side by side. Trailing props: `sub: text` (a muted second line; quote it when it holds a comma), a color, `aside` (drawn beside the parent, not in the level below, like an assistant) and `dashed` (a vacancy or anything tentative). A parent with more than `wrap` children that have no children of their own stacks them in a column (top-down only).';

interface TreePanelSpec {
  name: string;
  title: string;
  description: string;
  /** what `avatars` is when the body does not say */
  avatars: (typeof AVATARS)[number];
  guide: string;
  syntax: string;
  aliases?: Record<string, string>;
  example: string;
}

/** the tree panel under `name`, with avatars shown or hidden unless the body says otherwise */
function treePanel({
  name,
  title,
  description,
  avatars,
  guide,
  syntax,
  aliases,
  example,
}: TreePanelSpec): PanelKind<Tree> {
  return {
    name,
    title,
    description,
    keywords: [],
    aliases,
    guide,
    layoutParts:
      '`size DX DY` spreads the cards apart; each item (`ada-lovelace`) is a handle: dropped on another card it becomes its child, dropped among its siblings it moves to that place; an aside dropped on a sibling aside takes its place',
    syntax,
    example,
    // the first value is the default, which the guide and the editor read
    options: {
      wrap: 'number',
      direction: [...DIRECTIONS],
      avatars: [avatars, ...AVATARS.filter((value) => value !== avatars)],
    },
    help: {
      wrap: 'how many leaf children sit side by side before they stack in a column under their parent',
      direction: 'the tree grows down, or to the right',
      avatars: `a circle with each item’s initials (${avatars === 'show' ? 'shown' : 'hidden'} by default)`,
    },
    parse: (body, props, warn) => parseTree(body, props, warn, name, avatars),
    measure(tree, ctx) {
      const geo = geometry(tree, ctx);
      return { w: geo.w, h: geo.h };
    },
    render: renderTree,
    parts: (tree) =>
      tree.all.map((item) => {
        const list = siblingsOf(tree, item);
        return {
          id: item.id,
          label: item.name,
          kind: 'item',
          depth: item.depth,
          tone: item.tone,
          fields: ITEM_FIELDS,
          values: {
            text: item.name,
            sub: item.sub ?? '',
            aside: item.aside ? 'true' : '',
            dashed: item.dashed ? 'true' : '',
          },
          actions: [...moveActions(list.indexOf(item), list.length), 'remove', 'add'],
          adds: 'child',
        };
      }),
    editPart: editTree,
    adds: 'item',
    handles(tree, box, ctx) {
      const geo = geometry(tree, ctx);
      const right = tree.direction === 'right';
      const items = tree.all.map((item): PanelHandle => {
        const card = geo.cards.get(item)!;
        const [x, y] = right ? [card.v, card.u] : [card.u, card.v];
        return {
          part: item.id,
          x: box.x + x,
          y: box.y + y,
          title: `move ${item.name}`,
          editPosition: (body, offset) => drop(body, tree, geo, item, offset),
        };
      });
      return [...items, { part: 'size', x: box.x + geo.w, y: box.y + geo.h, title: 'spread' }];
    },
    text: treeText,
  };
}

/**
 * the body after `item`'s card is dropped `offset` away from where it is drawn
 * (see `dropOf`). A drop that changes nothing gives the body back as it is,
 * so the layout entry the drag made goes too; null only when `item` is gone.
 */
function drop(body: string[], tree: Tree, geo: Geometry, item: TreeItem, offset: Point) {
  const now = reparse(body);
  if (!now.all.some((other) => other.id === item.id)) {
    return null;
  }
  const to = dropOf(tree, geo, item, offset);
  const out = !to
    ? null
    : to.type === 'parent'
      ? reparent(body, now, item.id, to.parent.id)
      : reorder(body, now, item.id, to.k);
  return out ?? body;
}

const TREE_EXAMPLE = `tree animals "Animals" {
  Animals
    Mammals [sub: warm-blooded]
      Cats
      Dogs
    Birds [sub: feathers, #f59e0b]
      Owls
    Reptiles [dashed]
    Notes [aside]
}`;

const ORGCHART_EXAMPLE = `orgchart eng "Engineering" {
  Ada Lovelace [sub: CEO]
    Grace Hopper [sub: CTO, #3b82f6]
      Linus [sub: Platform lead]
        Ken
      Margaret [sub: Apollo lead]
    Alan [sub: Chief of staff, aside]
    Barbara [sub: CFO]
}`;

export const treeKind: PanelKind<Tree> = treePanel({
  name: 'tree',
  title: 'Tree',
  description: 'A hierarchy of cards connected from parent to children.',
  example: TREE_EXAMPLE,
  avatars: 'hide',
  guide: GUIDE,
  syntax: 'tree id "Title" { Animals\\n  Mammals [sub: warm-blooded]\\n    Dog\\n  Birds [amber] }',
});

/** the same panel for people: avatars with initials by default */
export const orgchartKind: PanelKind<Tree> = treePanel({
  name: 'orgchart',
  title: 'Org chart',
  description: 'A reporting hierarchy of people, drawn with avatars.',
  example: ORGCHART_EXAMPLE,
  avatars: 'show',
  guide: `${GUIDE} The same panel as \`tree\`, with avatars shown by default.`,
  syntax:
    'orgchart id "Title" { Ada [sub: CEO]\\n  Grace [sub: CTO, blue]\\n    Linus\\n  Alan [sub: Chief of staff, aside] }',
  aliases: { organigram: '' },
});

export const tree: YuhwaPlugin = {
  name: 'tree',
  description: 'Adds the tree and org chart panels.',
  panels: [treeKind, orgchartKind],
};
