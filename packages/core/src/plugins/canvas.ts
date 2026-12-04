/**
 * Business model canvas, lean canvas and SWOT as a panel:
 *
 *   canvas lean "Acme lean canvas" [type: lean] {
 *     problem
 *       - Slow onboarding
 *       - Pricing unclear [red]
 *     solution
 *       "Guided setup"
 *     customer segments [teal]: Small agencies
 *       - Freelancers
 *   }
 *
 * `type` picks the blocks and their layout: `business` (the default, the
 * nine Osterwalder blocks), `lean` (the Lean Canvas) or `swot` (a 2×2). A
 * block line (its name in any case, or a short alias such as `partners`,
 * `uvp`, `segments`) opens a block; the lines under it are its items, quoted,
 * plain or as `- ` bullets, each with an optional `[color]`, drawn as notes.
 * `block [color]` tints a block and `block: text` replaces its hint. A block
 * left out is drawn empty, with its hint. `hints: show|hide` shows every hint
 * or none; by default a hint shows on an empty block or one with its own text.
 *
 * Draggable parts (`layout { lean:size 80 40 }`): `size DX DY` makes the
 * panel larger. Dragging a note into another block moves the item there;
 * dropping it elsewhere in its own block reorders the block's items.
 */
import type { PanelHandle, PanelKind, PanelPart, YuhwaPlugin } from '../plugin.ts';
import { moveActions } from './shared.ts';
import { editCanvas, moveItem } from './canvas/edit.ts';
import { type Canvas, HINTS, parseCanvas, TYPES } from './canvas/parse.ts';
import { dropAt, geometry, renderCanvas } from './canvas/render.ts';

export const canvasKind: PanelKind<Canvas> = {
  name: 'canvas',
  aliases: { bmc: '', swot: '[type: swot]' },
  guide:
    'A business model canvas, lean canvas or SWOT. `type: business` (default) has the blocks `key partners`, `key activities`, `key resources`, `value propositions`, `customer relationships`, `channels`, `customer segments`, `cost structure`, `revenue streams`; `type: lean` has `problem`, `solution`, `key metrics`, `unique value proposition`, `unfair advantage`, `channels`, `customer segments`, `cost structure`, `revenue streams`; `type: swot` has `strengths`, `weaknesses`, `opportunities`, `threats`. A block line (any case; short aliases such as `partners`, `activities`, `resources`, `value`, `uvp`, `relationships`, `segments`, `costs`, `revenue`, `metrics`, `advantage`) opens a block; the lines under it are its items, as `"Quoted text"`, plain text or `- bullets`, each with an optional `[color]`. `block [color]` tints a block, `block: text` replaces its hint. Missing blocks are drawn empty.',
  layoutParts:
    '`size DX DY` grows the panel; dragging a note into another block moves the item there, within its block it reorders the items',
  syntax: 'canvas id "Title" [type: lean] { problem; - Slow onboarding; solution; "Guided setup" }',
  options: { type: TYPES, hints: HINTS },
  help: {
    type: 'business model canvas (nine blocks), lean canvas or SWOT (2×2)',
    hints: 'each block’s guiding question: on empty blocks (auto), always or never',
  },
  parse: parseCanvas,
  measure(cv, ctx) {
    const g = geometry(cv, ctx);
    return { w: g.w, h: g.h };
  },
  render: renderCanvas,
  parts(cv) {
    const keys = cv.blocks.map((b) => b.key);
    return cv.blocks.flatMap((b): PanelPart[] => [
      {
        id: b.key,
        label: b.name,
        kind: 'block',
        tone: b.tone,
        fields: { hint: 'text' },
        values: { hint: b.text ?? '' },
        actions: ['add'],
        adds: 'item',
      },
      ...b.items.map((it, k): PanelPart => ({
        id: it.id,
        label: it.text,
        kind: 'item',
        tone: it.tone,
        fields: { text: 'text', block: keys },
        values: { text: it.text, block: b.key },
        actions: [...moveActions(k, b.items.length), 'remove'],
      })),
    ]);
  },
  editPart: editCanvas,
  handles(cv, box, ctx) {
    const g = geometry(cv, ctx);
    const notes = g.cells.flatMap((c) =>
      c.notes.map((n): PanelHandle => ({
        part: n.item.id,
        x: box.x + c.x + n.x + n.w / 2,
        y: box.y + c.y + n.y + n.h / 2,
        title: `move ${n.item.text}`,
        editPosition(body, o) {
          const to = dropAt(g, c.x + n.x + n.w / 2 + o.x, c.y + n.y + n.h / 2 + o.y, n.item);
          if (!to) {
            return null;
          }
          if (to.block !== n.item.block) {
            // the line count must stay, so a block not written yet is no target
            const b = cv.blocks.find((x) => x.key === to.block);
            return b?.line === undefined
              ? null
              : (editCanvas(body, { op: 'set', id: n.item.id, key: 'block', value: to.block }, cv)?.body ?? null);
          }
          return moveItem(body, cv, n.item, to.index);
        },
      })),
    );
    return [...notes, { part: 'size', x: box.x + g.w, y: box.y + g.h, title: 'resize' }];
  },
  text(cv, { ascii }) {
    const out: string[] = [];
    for (const b of cv.blocks) {
      if (!b.items.length && b.line === undefined) {
        continue;
      }
      out.push(`${b.name}${b.text ? `: ${b.text}` : ''}`);
      for (const it of b.items) {
        out.push(`  ${ascii ? '-' : '•'} ${it.text}`);
      }
    }
    return out;
  },
};

export const canvas: YuhwaPlugin = {
  name: 'canvas',
  panels: [canvasKind],
};
