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
 * Draggable parts (`layout { eng:size 80 40 }`): only `size DX DY`, which
 * spreads the cards apart.
 */
import type { PanelKind, YuhwaPlugin } from '../plugin.ts';
import { editOrgchart, PERSON_FIELDS } from './orgchart/edit.ts';
import { AVATARS, DIRECTIONS, type Org, parseOrgchart } from './orgchart/parse.ts';
import { geometry, orgText, renderOrgchart } from './orgchart/render.ts';

export type { Org, Person } from './orgchart/parse.ts';

export const orgchartKind: PanelKind<Org> = {
  name: 'orgchart',
  aliases: { organigram: '' },
  guide:
    'one person per line; indentation is who reports to whom, and several top-level people are drawn side by side. Trailing props: `role: text` (a muted second line; quote it when it holds a comma), a colour, `assistant` (drawn beside the manager, not in the level below) and `dashed` (a vacancy or a contractor). A manager with more than `wrap` reports that have no reports of their own stacks them in a column (top-down only).',
  layoutParts: '`size DX DY` spreads the cards apart',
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
    org.all.map((p) => ({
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
      actions: ['up', 'down', 'remove', 'add'],
      adds: 'report',
    })),
  editPart: editOrgchart,
  adds: 'person',
  handles(org, box, ctx) {
    const g = geometry(org, ctx);
    return [{ part: 'size', x: box.x + g.w, y: box.y + g.h, title: 'spread' }];
  },
  text: orgText,
};

export const orgchart: YuhwaPlugin = {
  name: 'orgchart',
  panels: [orgchartKind],
};
