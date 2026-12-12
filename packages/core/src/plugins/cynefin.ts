/**
 * Cynefin frameworks as a panel:
 *
 *   cynefin ops "Incident response" {
 *     complex
 *       Investigate root cause
 *     complicated [indigo]
 *       Analyze performance data
 *     clear
 *       Restart service
 *     chaotic
 *       Page on-call
 *     confusion
 *       Unknown failure mode
 *     complex -> complicated: Pattern identified
 *   }
 *
 * A domain line (`complex`, `complicated`, `clear`, `chaotic`, `confusion`)
 * opens a domain,
 * and the lines under it are its items, plain or as `- ` bullets (quoted when
 * they would read as something else), each with an optional `[color]`.
 * `complex [amber]: text` colors a domain and replaces its description.
 * `A -> B: label` draws a transition between two domains or items (`-->`
 * dashed). The four domains sit in the classic
 * layout, with confusion as a blob in the centre that shows three items and
 * `+N more`.
 *
 * Draggable parts (`layout { ops size by 80 40 }`): only `size DX DY`, which makes
 * the panel larger.
 */
import type { PanelKind, YuhwaPlugin } from '../plugin.ts';
import { cynefinParts, editCynefin } from './cynefin/edit.ts';
import { type Cynefin, DOMAIN_WORDS, parseCynefin } from './cynefin/parse.ts';
import { geometry, renderCynefin } from './cynefin/render.ts';

export const cynefinKind: PanelKind<Cynefin> = {
  name: 'cynefin',
  keywords: Object.keys(DOMAIN_WORDS),
  guide:
    'A Cynefin framework. A domain line `complex`, `complicated`, `clear`, `chaotic` or `confusion` opens a domain; the lines under it are its items, as plain text or `- bullets` (quote one that reads like a domain or an arrow), each with an optional `[color]`. `complex [amber]` colors a domain, `complex: text` replaces its description. `A -> B: label` draws a transition between two domains or items (by name), `-->` a dashed one, `[color]` at the end colors it. Complex is top left, complicated top right, chaotic bottom left, clear bottom right, confusion in the centre (it shows three items, then `+N more`).',
  layoutParts: '`size DX DY` grows the panel',
  syntax: 'cynefin id "Title" { complex; Run experiments; clear; Restart service; complex -> clear: Codified }',
  options: { descriptions: ['show', 'hide'], boundary: ['wavy', 'straight'] },
  help: {
    descriptions: 'show each domain’s approach, such as Probe – Sense – Respond',
    boundary: 'wavy boundaries between the domains, or straight ones',
  },
  parse: parseCynefin,
  measure(cynefin, ctx) {
    const size = geometry(cynefin, ctx);
    return { w: size.w, h: size.h };
  },
  render: renderCynefin,
  parts: cynefinParts,
  editPart: editCynefin,
  handles(cynefin, box, ctx) {
    const size = geometry(cynefin, ctx);
    return [{ part: 'size', x: box.x + size.W, y: box.y + size.H, title: 'resize' }];
  },
};

export const cynefin: YuhwaPlugin = {
  name: 'cynefin',
  panels: [cynefinKind],
};
