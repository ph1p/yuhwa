/**
 * Cynefin frameworks as a panel, in the Mermaid cynefin-beta syntax:
 *
 *   cynefin ops "Incident response" {
 *     complex
 *       "Investigate root cause"
 *     complicated [indigo]
 *       "Analyze performance data"
 *     clear
 *       "Restart service"
 *     chaotic
 *       "Page on-call"
 *     confusion
 *       "Unknown failure mode"
 *     complex --> complicated : "Pattern identified"
 *   }
 *
 * A domain line (`complex`, `complicated`, `clear`, `chaotic`, `confusion`;
 * `obvious`/`simple` and `disorder`/`confused` are aliases) opens a domain,
 * and the lines under it are its items, quoted, plain or as `- ` bullets, each
 * with an optional `[color]`. `complex [amber]: text` colours a domain and
 * replaces its description. `A --> B : label` draws a transition between two
 * domains or items (`-.->` dashed). The four domains sit in the classic
 * layout, with confusion as a blob in the centre that shows three items and
 * `+N more`.
 *
 * Draggable parts (`layout { ops:size 80 40 }`): only `size DX DY`, which makes
 * the panel larger.
 */
import type { PanelKind, YuhwaPlugin } from '../plugin.ts';
import { cynefinParts, editCynefin } from './cynefin/edit.ts';
import { type Cynefin, parseCynefin } from './cynefin/parse.ts';
import { geometry, renderCynefin } from './cynefin/render.ts';

export const cynefinKind: PanelKind<Cynefin> = {
  name: 'cynefin',
  guide:
    'A Cynefin framework in the Mermaid cynefin-beta syntax. A domain line `complex`, `complicated`, `clear`, `chaotic` or `confusion` (aliases `obvious`, `simple`, `disorder`) opens a domain; the lines under it are its items, as `"Quoted text"`, plain text or `- bullets`, each with an optional `[color]`. `complex [amber]` colours a domain, `complex: text` replaces its description. `A --> B : label` draws a transition between two domains or items (by name), `-.->` a dashed one, `[color]` at the end colours it. Complex is top left, complicated top right, chaotic bottom left, clear bottom right, confusion in the centre (it shows three items, then `+N more`).',
  layoutParts: '`size DX DY` grows the panel',
  syntax: 'cynefin id "Title" { complex; "Run experiments"; clear; "Restart service"; complex --> clear : "Codified" }',
  options: { descriptions: ['show', 'hide'], boundary: ['wavy', 'straight'] },
  help: {
    descriptions: 'show each domain’s approach, such as Probe – Sense – Respond',
    boundary: 'wavy boundaries between the domains, or straight ones',
  },
  parse: parseCynefin,
  measure(cy, ctx) {
    const g = geometry(cy, ctx);
    return { w: g.w, h: g.h };
  },
  render: renderCynefin,
  parts: cynefinParts,
  editPart: editCynefin,
  handles(cy, box, ctx) {
    const g = geometry(cy, ctx);
    return [{ part: 'size', x: box.x + g.W, y: box.y + g.H, title: 'resize' }];
  },
};

export const cynefin: YuhwaPlugin = {
  name: 'cynefin',
  panels: [cynefinKind],
};
