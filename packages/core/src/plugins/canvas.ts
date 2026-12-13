/**
 * Business model canvas, lean canvas and SWOT as a panel:
 *
 *   canvas lean "Acme lean canvas" {
 *     type: lean
 *     problem
 *       - Slow onboarding
 *       - Pricing unclear [red]
 *     solution
 *       "Guided setup"
 *     segments [teal]: Small agencies
 *       - Freelancers
 *   }
 *
 * `type` picks the blocks and their layout: `business` (the default, the
 * nine Osterwalder blocks), `lean` (the Lean Canvas) or `swot` (a 2×2). A
 * block line (its one-word name in any case, such as `partners`, `uvp`,
 * `segments`) opens a block; the lines under it are its items, quoted,
 * plain or as `- ` bullets, each with an optional `[color]`, drawn as notes.
 * `block [color]` tints a block and `block: text` replaces its hint. A block
 * left out is drawn empty, with its hint. `hints: show|hide` shows every hint
 * or none; by default a hint shows on an empty block or one with its own text.
 *
 * Draggable parts (`layout { lean size by 80 40 }`): `size DX DY` makes the
 * panel larger. Dragging a note into another block moves the item there, at
 * the drop position;
 * dropping it elsewhere in its own block reorders the block's items.
 */
import type { PanelHandle, PanelEditing, PanelKind, PanelPart, YuhwaPlugin } from '../plugin.ts';
import { moveActions } from './shared.ts';
import { editCanvas, moveItem } from './canvas/edit.ts';
import { type Canvas, HINTS, parseCanvas, TYPES } from './canvas/parse.ts';
import { dropAt, geometry, renderCanvas } from './canvas/render.ts';

const EXAMPLE = `canvas bmc "Coffee subscription" {
  partners
    - Roasters
  activities
    - Sourcing beans
  value [#f59e0b]
    - Fresh coffee every week
    - Curated by baristas
  segments
    - Remote workers
  costs
    - Beans and packaging
  revenue
    - Monthly subscription
}`;

export const canvasKind: PanelKind<Canvas> = {
  name: 'canvas',
  title: 'Business canvas',
  description: 'Business model canvas, lean canvas or SWOT, as blocks of notes.',
  aliases: { bmc: '', swot: 'type: swot' },
  guide:
    'A business model canvas, lean canvas or SWOT. `type: business` (default) has the blocks `partners`, `activities`, `resources`, `value`, `relationships`, `channels`, `segments`, `costs`, `revenue`; `type: lean` has `problem`, `solution`, `metrics`, `uvp`, `advantage`, `channels`, `segments`, `costs`, `revenue`; `type: swot` has `strengths`, `weaknesses`, `opportunities`, `threats`. A block line (that word, any case) opens a block; the lines under it are its items, as `"Quoted text"`, plain text or `- bullets`, each with an optional `[color]`. `block [color]` tints a block, `block: text` replaces its hint. Missing blocks are drawn empty.',
  layoutParts:
    '`size DX DY` grows the panel; dragging a note into another block moves the item there at the drop position, within its block it reorders the items',
  syntax: 'canvas id "Title" { type: lean; problem; - Slow onboarding; solution; "Guided setup" }',
  options: { type: TYPES, hints: HINTS },
  help: {
    type: 'business model canvas (nine blocks), lean canvas or SWOT (2×2)',
    hints: 'each block’s guiding question: on empty blocks (auto), always or never',
  },
  parse: parseCanvas,
  measure(cv, ctx) {
    const geo = geometry(cv, ctx);
    return { w: geo.w, h: geo.h };
  },
  render: renderCanvas,
  example: EXAMPLE,
  text(cv, { ascii }) {
    const out: string[] = [];
    for (const block of cv.blocks) {
      if (!block.items.length && block.line === undefined) {
        continue;
      }
      out.push(`${block.name}${block.text ? `: ${block.text}` : ''}`);
      for (const item of block.items) {
        out.push(`  ${ascii ? '-' : '•'} ${item.text}`);
      }
    }
    return out;
  },
};

/** The editor's half of {@link canvasKind}: drag handles and part edits. */
export const canvasEditing: PanelEditing<Canvas> = {
  parts(cv) {
    const keys = cv.blocks.map((block) => block.key);
    return cv.blocks.flatMap((block): PanelPart[] => [
      {
        id: block.key,
        label: block.name,
        kind: 'block',
        tone: block.tone,
        fields: { hint: 'text' },
        values: { hint: block.text ?? '' },
        actions: ['add'],
        adds: 'item',
      },
      ...block.items.map((item, index): PanelPart => ({
        id: item.id,
        label: item.text,
        kind: 'item',
        tone: item.tone,
        fields: { text: 'text', block: keys },
        values: { text: item.text, block: block.key },
        actions: [...moveActions(index, block.items.length), 'remove'],
      })),
    ]);
  },
  editPart: editCanvas,
  handles(cv, box, ctx) {
    const geo = geometry(cv, ctx);
    const notes = geo.cells.flatMap((cell) =>
      cell.notes.map((note): PanelHandle => ({
        part: note.item.id,
        x: box.x + cell.x + note.x + note.w / 2,
        y: box.y + cell.y + note.y + note.h / 2,
        title: `move ${note.item.text}`,
        editPosition(body, offset) {
          const to = dropAt(
            geo,
            cell.x + note.x + note.w / 2 + offset.x,
            cell.y + note.y + note.h / 2 + offset.y,
            note.item,
          );
          if (!to) {
            return null;
          }
          if (to.block !== note.item.block) {
            // a block not written yet gets its header line
            return (
              editCanvas(body, { op: 'set', id: note.item.id, key: 'block', value: to.block }, cv, to.index)?.body ??
              null
            );
          }
          return moveItem(body, cv, note.item, to.index);
        },
      })),
    );
    return [...notes, { part: 'size', x: box.x + geo.w, y: box.y + geo.h, title: 'resize' }];
  },
};

export const canvas: YuhwaPlugin = {
  name: 'canvas',
  description: 'Adds the canvas panel.',
  panels: [canvasKind],
};
