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
 * Draggable parts (`layout { lean:size 80 40 }`): only `size DX DY`, which
 * makes the panel larger.
 */
import type { PanelKind, PanelPart, YuhwaPlugin } from '../plugin.ts';
import { editCanvas } from './canvas/edit.ts';
import { type Canvas, parseCanvas } from './canvas/parse.ts';
import { geometry, renderCanvas } from './canvas/render.ts';

export const canvasKind: PanelKind<Canvas> = {
  name: 'canvas',
  aliases: { bmc: '', swot: '[type: swot]' },
  guide:
    'A business model canvas, lean canvas or SWOT. `type: business` (default) has the blocks `key partners`, `key activities`, `key resources`, `value propositions`, `customer relationships`, `channels`, `customer segments`, `cost structure`, `revenue streams`; `type: lean` has `problem`, `solution`, `key metrics`, `unique value proposition`, `unfair advantage`, `channels`, `customer segments`, `cost structure`, `revenue streams`; `type: swot` has `strengths`, `weaknesses`, `opportunities`, `threats`. A block line (any case; short aliases such as `partners`, `activities`, `resources`, `value`, `uvp`, `relationships`, `segments`, `costs`, `revenue`, `metrics`, `advantage`) opens a block; the lines under it are its items, as `"Quoted text"`, plain text or `- bullets`, each with an optional `[color]`. `block [color]` tints a block, `block: text` replaces its hint. Missing blocks are drawn empty.',
  layoutParts: '`size DX DY` grows the panel',
  syntax: 'canvas id "Title" [type: lean] { problem; - Slow onboarding; solution; "Guided setup" }',
  options: { type: ['business', 'lean', 'swot'], hints: ['auto', 'show', 'hide'] },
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
      ...b.items.map((it): PanelPart => ({
        id: it.id,
        label: it.text,
        kind: 'item',
        tone: it.tone,
        fields: { text: 'text', block: keys },
        values: { text: it.text, block: b.key },
        actions: ['up', 'down', 'remove'],
      })),
    ]);
  },
  editPart: editCanvas,
  handles(cv, box, ctx) {
    const g = geometry(cv, ctx);
    return [{ part: 'size', x: box.x + g.w, y: box.y + g.h, title: 'resize' }];
  },
};

export const canvas: YuhwaPlugin = {
  name: 'canvas',
  panels: [canvasKind],
};
