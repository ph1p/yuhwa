import type { Box, PanelCtx } from '../../plugin.ts';
import { esc, f, inkColor, readableOn } from '../../plugin.ts';
import { accentEdge, boardHeading, cardInFlight, dragFaded, dropBar, inFlight, renderBoardCard } from '../board.ts';
import { paper } from '../shared.ts';
import { activityDrop, cardDrop, rowDrop, stepDrop } from './drag.ts';
import { geometry, plural } from './geometry.ts';
import type { Band, Span, StoryMapGeometry } from './geometry.ts';
import type { Step, StoryMap } from './model.ts';

export function renderStoryMap(map: StoryMap, box: Box, ctx: PanelCtx): string {
  if (!map.activities.length) {
    return '';
  }
  const layout = geometry(map, ctx);
  const { fs, cpad, radius } = layout.style;
  const theme = ctx.theme;
  const sub = theme.node.sub;
  const out: string[] = [];
  const left = box.x;
  const xAt = (column: number) => box.x + layout.xAt(column);
  const rect = (x: number, y: number, w: number, h: number, fill: string, stroke: string, extra = '') =>
    `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${f(radius)}" fill="${fill}" stroke="${stroke}"${extra}/>`;
  const heading = (text: string, x: number, y: number, color: string) =>
    boardHeading(text, x + cpad, y, fs, color, theme);
  const small = (text: string, x: number, y: number, color = sub, weight = 400) =>
    `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" font-size="${f(layout.smallFs)}"${weight !== 400 ? ` font-weight="${weight}"` : ''} fill="${color}">${esc(text)}</text>`;
  const caps = (text: string, y: number) =>
    `<text x="${f(left + cpad)}" y="${f(y)}" dominant-baseline="central" font-size="${f(layout.smallFs * 0.9)}" font-weight="700" letter-spacing="1" fill="${sub}">${esc(text.toUpperCase())}</text>`;

  for (const item of layout.info) {
    const x = left + item.x;
    const labelY = box.y + cpad + layout.smallFs * 0.65;
    out.push(
      rect(x, box.y, item.w, layout.infoBoxH, theme.node.fill, theme.node.stroke),
      `<text x="${f(x + cpad)}" y="${f(labelY)}" dominant-baseline="central" font-size="${f(layout.smallFs * 0.9)}" font-weight="700" letter-spacing="1" fill="${sub}">${esc(item.label.toUpperCase())}</text>`,
      `<text x="${f(x + cpad)}" y="${f(labelY + layout.smallFs * 0.65 + fs * 0.65)}" dominant-baseline="central" font-size="${f(fs)}" font-weight="600" fill="${theme.node.text}">${esc(item.text)}</text>`,
    );
  }
  if (layout.journey) {
    const y = box.y + layout.infoH + layout.journeyH / 2 - fs * 0.15;
    const from = xAt(0);
    const to = box.x + layout.w - layout.gap;
    const head = fs * 0.45;
    out.push(
      caps('User journey', y),
      `<line x1="${f(from)}" y1="${f(y)}" x2="${f(to - head)}" y2="${f(y)}" stroke="${sub}" stroke-width="1.5"/>`,
      `<path d="M${f(to)},${f(y)} L${f(to - head * 1.6)},${f(y - head)} L${f(to - head * 1.6)},${f(y + head)} Z" fill="${sub}"/>`,
    );
  }

  // the backbone: activities, dark, then their steps, light
  const activityY = box.y + layout.activityY;
  const stepY = box.y + layout.stepY;
  if (layout.labels) {
    out.push(caps('Activities', activityY + layout.headH / 2), caps('Steps', stepY + layout.headH / 2));
  }
  const drawActivity = (span: Span, shift = 0) => {
    const x = xAt(span.column) + shift;
    const fill = inkColor(span.activity.tone, theme, theme.node.text);
    return (
      rect(x, activityY, layout.spanW(span.count), layout.headH, fill, fill) +
      heading(span.activity.text, x, activityY + layout.headH / 2, readableOn(fill, paper(theme)))
    );
  };
  const drawStep = (step: Step, shift = 0) => {
    const x = xAt(layout.columns.indexOf(step)) + shift;
    const tone = (step.tone && theme.tone(step.tone)) || theme.node;
    return (
      rect(x, stepY, layout.colW, layout.headH, tone.fill, tone.stroke) +
      heading(step.text, x, stepY + layout.headH / 2, tone.text)
    );
  };
  const drawBand = (band: Band, shift = 0) => {
    const parts: string[] = [];
    const y = box.y + band.y + shift;
    const color = band.row?.tone;
    const tone = (color && theme.groupTone(color)) || theme.group;
    const dashed = band.row ? '' : ` stroke-dasharray="4 3"`;
    parts.push(rect(left, y, layout.w, band.h, tone.fill, tone.stroke, dashed));
    if (color) {
      const edge = accentEdge({ x: left, y, w: layout.w, h: band.h }, radius);
      parts.push(`<path d="${edge}" fill="${inkColor(color, theme, theme.accent)}"/>`);
    }
    const labelX = left + layout.labelX;
    let lineY = y + cpad + fs * 0.6;
    parts.push(heading(band.label, labelX - cpad, lineY, tone.text ?? theme.node.text));
    lineY += fs * 0.6 + layout.smallFs * 0.75;
    for (const note of band.row?.notes ?? []) {
      parts.push(small(note, labelX, lineY));
      lineY += layout.smallFs * 1.35;
    }
    if (layout.counts && band.kind !== 'ideas') {
      parts.push(small(plural(band.count), labelX, lineY, sub, 600));
    }
    for (const cell of band.cells.values()) {
      for (const card of cell) {
        const at = layout.placed.get(card)!;
        // a story without a color of its own takes its row's
        const drawn = renderBoardCard(
          { ...card, tone: card.tone ?? color },
          { ...at, x: box.x + at.x, y: box.y + at.y + shift },
          layout.style,
          ctx,
        );
        parts.push(shift ? drawn : dragFaded(drawn, ctx, card.id));
      }
    }
    return parts.join('');
  };

  for (const span of layout.spans) {
    out.push(dragFaded(drawActivity(span), ctx, span.activity.id));
  }
  for (const { activity } of layout.spans) {
    for (const step of activity.steps) {
      // a step moves with its activity
      out.push(dragFaded(drawStep(step), ctx, ctx.offsets[activity.id] ? activity.id : step.id));
    }
  }
  for (const band of layout.bands) {
    out.push(band.row ? dragFaded(drawBand(band), ctx, band.row.id) : drawBand(band));
  }

  // drags in progress in an editor: the moved part over the rest, and the line it drops at
  const backboneH = stepY + layout.headH - activityY;
  for (const span of layout.spans) {
    const offset = ctx.offsets[span.activity.id];
    if (offset) {
      const drop = activityDrop(layout, span, offset.x);
      out.push(
        drop ? dropBar({ x: box.x + drop.at - 1.5, y: activityY, w: 3, h: backboneH }, ctx) : '',
        inFlight(drawActivity(span, offset.x) + span.activity.steps.map((step) => drawStep(step, offset.x)).join('')),
      );
    }
  }
  for (const step of layout.columns) {
    const offset = step && ctx.offsets[step.id];
    if (step && offset) {
      const drop = stepDrop(layout, step, offset.x);
      out.push(
        drop ? dropBar({ x: box.x + drop.at - 1.5, y: stepY, w: 3, h: layout.headH }, ctx) : '',
        inFlight(drawStep(step, offset.x)),
      );
    }
  }
  for (const band of layout.bands) {
    const offset = band.row && ctx.offsets[band.row.id];
    if (offset) {
      const drop = rowDrop(layout, band, offset.x);
      out.push(
        drop ? dropBar({ x: left, y: box.y + drop.at - 1.5, w: layout.w, h: 3 }, ctx) : '',
        inFlight(drawBand(band, offset.x)),
      );
    }
  }
  out.push(...cardPreview(layout, box, ctx));
  return out.join('');
}

/** the story or idea in flight and the slot it drops into, for a drag in progress in an editor */
export function cardPreview(layout: StoryMapGeometry, box: Box, ctx: PanelCtx): string[] {
  const out: string[] = [];
  for (const [card, from] of layout.placed) {
    const offset = ctx.offsets[card.id];
    if (!offset) {
      continue;
    }
    const drop = cardDrop(layout, card, offset);
    const { cpad } = layout.style;
    const slot = drop && { x: box.x + layout.xAt(drop.column) + cpad, y: box.y + drop.y, w: layout.colW - cpad * 2 };
    const drawn = { ...card, tone: card.tone ?? layout.bandOf.get(card)?.row?.tone };
    out.push(cardInFlight(drawn, { ...from, x: box.x + from.x, y: box.y + from.y }, offset, slot, layout.style, ctx));
  }
  return out;
}
