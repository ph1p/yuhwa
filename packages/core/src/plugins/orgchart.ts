/**
 * Org charts as a panel:
 *
 *   orgchart eng "Engineering" [wrap: 4, direction: down, avatars: show] {
 *     Ada Lovelace [role: CEO]
 *       Grace Hopper [role: CTO, blue]
 *         Linus [role: Platform lead]
 *           Ken
 *           Dennis
 *         Margaret [role: Apollo lead]
 *       Alan [role: Assistant, assistant]
 *       Barbara [role: CFO]
 *   }
 *
 * One person per line, and indentation is who reports to whom; several
 * top-level people draw a forest side by side. Trailing props: `role: text`
 * (the muted second line), a colour, `assistant` (drawn beside the manager's
 * stem instead of in the level below) and `dashed` (a vacancy or a
 * contractor). A dedent that lands between two levels warns.
 *
 * The tree is laid out top-down (or left to right with `direction: right`)
 * with orthogonal connectors: manager, stem, bus, reports. A manager with more
 * than `wrap` reports that are all leaves stacks them under itself on a side
 * rail, so wide teams stay compact (top-down only: left to right, reports
 * already run down a column).
 *
 * Draggable parts: `size DX DY` (`layout { eng size by 80 40 }`) spreads the
 * cards apart, and every card is a handle. Dropped on another card, a person
 * becomes that person's report, with everyone under them; dropped beside
 * their siblings, they move to that place in the row. An assistant dropped
 * on a sibling assistant takes its place. While a card is dragged, the render
 * previews the drop. The drop is written into the body, and a drop that
 * changes nothing leaves the body as it was, so no layout entry stays behind.
 */
import type { PanelHandle, PanelKind, Point, YuhwaPlugin } from '../plugin.ts';
import { moveActions } from './shared.ts';
import { dropOf } from './orgchart/drop.ts';
import { editOrgchart, PERSON_FIELDS, reorder, reparent, reparse, siblingsOf } from './orgchart/edit.ts';
import { AVATARS, DIRECTIONS, type Org, type Person, parseOrgchart } from './orgchart/parse.ts';
import { type Geometry, geometry, orgText, renderOrgchart } from './orgchart/render.ts';

export type { Org, Person } from './orgchart/parse.ts';

export const orgchartKind: PanelKind<Org> = {
  name: 'orgchart',
  aliases: { organigram: '' },
  guide:
    'one person per line; indentation is who reports to whom, and several top-level people are drawn side by side. Trailing props: `role: text` (a muted second line; quote it when it holds a comma), a colour, `assistant` (drawn beside the manager, not in the level below) and `dashed` (a vacancy or a contractor). A manager with more than `wrap` reports that have no reports of their own stacks them in a column (top-down only).',
  layoutParts:
    '`size DX DY` spreads the cards apart; each person (`ada-lovelace`) is a handle: dropped on another card they become its report, dropped among their siblings they move to that place; an assistant dropped on a sibling assistant takes its place',
  syntax: 'orgchart id "Title" { Ada [role: CEO]\\n  Grace [role: CTO, blue]\\n    Linus\\n  Alan [assistant] }',
  options: { wrap: 'number', direction: [...DIRECTIONS], avatars: [...AVATARS] },
  help: {
    wrap: 'how many leaf reports sit side by side before they stack in a column under their manager',
    direction: 'the tree grows down, or to the right',
    avatars: 'a circle with each person’s initials',
  },
  parse: parseOrgchart,
  measure(org, ctx) {
    const g = geometry(org, ctx);
    return { w: g.w, h: g.h };
  },
  render: renderOrgchart,
  parts: (org) =>
    org.all.map((p) => {
      const list = siblingsOf(org, p);
      return {
        id: p.id,
        label: p.name,
        kind: 'person',
        depth: p.depth,
        tone: p.tone,
        fields: PERSON_FIELDS,
        values: {
          text: p.name,
          role: p.role ?? '',
          assistant: p.assistant ? 'true' : '',
          dashed: p.dashed ? 'true' : '',
        },
        actions: [...moveActions(list.indexOf(p), list.length), 'remove', 'add'],
        adds: 'report',
      };
    }),
  editPart: editOrgchart,
  adds: 'person',
  handles(org, box, ctx) {
    const g = geometry(org, ctx);
    const right = org.direction === 'right';
    const people = org.all.map((p): PanelHandle => {
      const c = g.cards.get(p)!;
      const [x, y] = right ? [c.v, c.u] : [c.u, c.v];
      return {
        part: p.id,
        x: box.x + x,
        y: box.y + y,
        title: `move ${p.name}`,
        editPosition: (body, offset) => drop(body, org, g, p, offset),
      };
    });
    return [...people, { part: 'size', x: box.x + g.w, y: box.y + g.h, title: 'spread' }];
  },
  text: orgText,
};

/**
 * the body after `p`'s card is dropped `offset` away from where it is drawn
 * (see `dropOf`). A drop that changes nothing gives the body back as it is,
 * so the layout entry the drag made goes too; null only when `p` is gone.
 */
function drop(body: string[], org: Org, g: Geometry, p: Person, offset: Point): string[] | null {
  const now = reparse(body);
  if (!now.all.some((x) => x.id === p.id)) {
    return null;
  }
  const to = dropOf(org, g, p, offset);
  const out = !to ? null : to.type === 'boss' ? reparent(body, now, p.id, to.boss.id) : reorder(body, now, p.id, to.k);
  return out ?? body;
}

export const orgchart: YuhwaPlugin = {
  name: 'orgchart',
  panels: [orgchartKind],
};
