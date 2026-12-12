import type { Point } from '../../plugin.ts';
import { blockMove, childIndent, dropSlot, moveBlock, slotAmong, spanDistance } from '../board.ts';
import type { Block, Card } from '../board.ts';
import { indentOf } from '../shared.ts';
import type { Band, Span, StoryMapGeometry } from './geometry.ts';
import { withRow } from './model.ts';
import type { Activity, Step, StoryMap } from './model.ts';

/** where a dragged story or idea lands: the step in `column`, the row `band`, at place `k` among that cell's other cards */
export interface CardDrop {
  column: number;
  band: Band;
  k: number;
  y: number;
}

/**
 * the drop of `card` moved `offset` away: into the step column and row under
 * its centre (or the nearest ones), before the card whose centre is below it.
 * Only a story drops on the ideas row. Null when that is where it already is.
 */
export function cardDrop(layout: StoryMapGeometry, card: Card, offset: Point): CardDrop | null {
  const from = layout.placed.get(card);
  if (!from) {
    return null;
  }
  const isIdea = layout.bandOf.get(card)?.kind === 'ideas';
  const x = from.x + from.w / 2 + offset.x;
  const y = from.y + from.h / 2 + offset.y;
  let column = -1;
  let bestColumn = Infinity;
  layout.columns.forEach((step, i) => {
    const away = spanDistance(x, layout.xAt(i), layout.colW);
    if (step && away < bestColumn) {
      bestColumn = away;
      column = i;
    }
  });
  let band: Band | undefined;
  let bestBand = Infinity;
  for (const lane of layout.targets) {
    const away = spanDistance(y, lane.y, lane.h);
    if (!(isIdea && lane.kind === 'ideas') && away < bestBand) {
      bestBand = away;
      band = lane;
    }
  }
  if (column < 0 || !band) {
    return null;
  }
  const cell = band.cells.get(column) ?? [];
  const boxes = cell.filter((other) => other !== card).map((other) => layout.placed.get(other)!);
  const { cpad, cardGap } = layout.style;
  const slot = dropSlot(boxes, y, cardGap, band.y + cpad - cardGap / 2);
  return cell.indexOf(card) === slot.k ? null : { column, band, ...slot };
}

/** the body with `card` moved by the drop: under the drop's step and in its row, or among the ideas */
export function moveCard(
  body: string[],
  map: StoryMap,
  layout: StoryMapGeometry,
  card: Card,
  drop: CardDrop,
): string[] | null {
  if (drop.band.kind === 'ideas') {
    const pad = ' '.repeat(indentOf(body[(map.ideas[0] ?? map.activities[0]).start]));
    // ideas fill the columns in turn: this index puts it in the cell it was dropped in
    const index = Math.min(drop.k * layout.columns.length + drop.column, map.ideas.length);
    const { add, at } = blockMove(body, card, pad, map.ideas, index, body.length);
    add[0] = `${pad}idea ${withRow(add[0].trimStart(), undefined)}`;
    return moveBlock(body, card, at, add).body;
  }
  const step = layout.columns[drop.column];
  if (!step) {
    return null;
  }
  const others = (drop.band.cells.get(drop.column) ?? []).filter((other) => other !== card);
  const pad = childIndent(body, step, step.stories[0]);
  const { add, at } = blockMove(body, card, pad, others, drop.k, step.end);
  // an idea dropped in a cell becomes a story
  const text = add[0].trimStart();
  add[0] = withRow(pad + (map.ideas.includes(card) ? text.replace(/^idea\s+/, '') : text), drop.band.row);
  return moveBlock(body, card, at, add).body;
}

/** where a dragged row, activity or step lands: before the `k`-th of the others, with the drop line at `at` */
export interface OrderDrop {
  k: number;
  at: number;
  activity?: Activity;
}

/** the drop of row band `band` moved `distance` down; null when it stays in place */
export function rowDrop(layout: StoryMapGeometry, band: Band, distance: number): OrderDrop | null {
  const rows = layout.bands.filter((lane) => lane.kind === 'row');
  const others = rows.filter((lane) => lane !== band).map((lane) => ({ start: lane.y, size: lane.h }));
  const centre = band.y + band.h / 2 + distance;
  const slot = slotAmong(others, centre, layout.gap, centre);
  return slot.k === rows.indexOf(band) ? null : slot;
}

/** the drop of activity `span` moved `distance` right; null when it stays in place */
export function activityDrop(layout: StoryMapGeometry, span: Span, distance: number): OrderDrop | null {
  const others = layout.spans
    .filter((other) => other !== span)
    .map((other) => ({ start: layout.xAt(other.column), size: layout.spanW(other.count) }));
  const centre = layout.xAt(span.column) + layout.spanW(span.count) / 2 + distance;
  const slot = slotAmong(others, centre, layout.gap, centre);
  return slot.k === layout.spans.indexOf(span) ? null : slot;
}

/** the drop of `step` moved `distance` right: among the steps of the activity nearest its centre; null when it stays */
export function stepDrop(layout: StoryMapGeometry, step: Step, distance: number): OrderDrop | null {
  const column = layout.columns.indexOf(step);
  const centre = layout.xAt(column) + layout.colW / 2 + distance;
  let target: Span | undefined;
  let best = Infinity;
  for (const span of layout.spans) {
    const away = spanDistance(centre, layout.xAt(span.column), layout.spanW(span.count));
    if (away < best) {
      best = away;
      target = span;
    }
  }
  if (!target) {
    return null;
  }
  const activity = target.activity;
  const others = activity.steps
    .filter((other) => other !== step)
    .map((other) => ({ start: layout.xAt(layout.columns.indexOf(other)), size: layout.colW }));
  const slot = slotAmong(others, centre, layout.gap, layout.xAt(target.column) + layout.colW / 2);
  return activity.steps.indexOf(step) === slot.k ? null : { ...slot, activity };
}

/** the body with `block` moved before the `k`-th of `others`, or after the last of them */
export function reorder(body: string[], block: Block, others: Block[], k: number): string[] | null {
  if (!others.length) {
    return null;
  }
  return moveBlock(body, block, k < others.length ? others[k].start : others[others.length - 1].end).body;
}

/** the body with `step` and its stories moved into the drop's activity, before its `k`-th other step */
export function moveStep(body: string[], step: Step, drop: OrderDrop): string[] | null {
  const activity = drop.activity;
  if (!activity) {
    return null;
  }
  const others = activity.steps.filter((other) => other !== step);
  const { add, at } = blockMove(body, step, childIndent(body, activity, others[0]), others, drop.k, activity.end);
  return moveBlock(body, step, at, add).body;
}
