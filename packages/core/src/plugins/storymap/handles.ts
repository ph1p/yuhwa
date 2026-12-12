import type { Box, PanelCtx, PanelHandle } from '../../plugin.ts';
import { activityDrop, cardDrop, moveCard, moveStep, reorder, rowDrop, stepDrop } from './drag.ts';
import { geometry } from './geometry.ts';
import type { StoryMap } from './model.ts';

export function storyMapHandles(map: StoryMap, box: Box, ctx: PanelCtx): PanelHandle[] {
  if (!map.activities.length) {
    return [];
  }
  const layout = geometry(map, ctx);
  /** a handle that drags `area`, the part drawn there, from anywhere in it */
  const handle = (
    part: string,
    title: string,
    area: Box,
    axis: PanelHandle['axis'],
    editPosition: PanelHandle['editPosition'],
  ): PanelHandle => ({
    part,
    title,
    axis,
    x: box.x + area.x + area.w / 2,
    y: box.y + area.y + area.h / 2,
    areas: [{ ...area, x: box.x + area.x, y: box.y + area.y }],
    editPosition,
  });
  const out: PanelHandle[] = [];
  for (const [card, at] of layout.placed) {
    out.push(
      handle(card.id, `move ${card.text}`, at, 'xy', (body, offset) => {
        const drop = cardDrop(layout, card, offset);
        return drop && moveCard(body, map, layout, card, drop);
      }),
    );
  }
  for (const band of layout.bands) {
    const row = band.row;
    if (row) {
      const area = { x: 0, y: band.y, w: layout.labelW, h: band.h };
      out.push(
        handle(row.id, `move ${row.kind} ${row.text}`, area, 'y', (body, offset) => {
          const drop = rowDrop(layout, band, offset.x);
          const others = map.rows.filter((other) => other !== row);
          return drop && reorder(body, row, others, drop.k);
        }),
      );
    }
  }
  for (const span of layout.spans) {
    const area = { x: layout.xAt(span.column), y: layout.activityY, w: layout.spanW(span.count), h: layout.headH };
    out.push(
      handle(span.activity.id, `move ${span.activity.text}`, area, 'x', (body, offset) => {
        const drop = activityDrop(layout, span, offset.x);
        const others = map.activities.filter((other) => other !== span.activity);
        return drop && reorder(body, span.activity, others, drop.k);
      }),
    );
  }
  layout.columns.forEach((step, column) => {
    if (step) {
      const area = { x: layout.xAt(column), y: layout.stepY, w: layout.colW, h: layout.headH };
      out.push(
        handle(step.id, `move ${step.text}`, area, 'x', (body, offset) => {
          const drop = stepDrop(layout, step, offset.x);
          return drop && moveStep(body, step, drop);
        }),
      );
    }
  });
  return out;
}
