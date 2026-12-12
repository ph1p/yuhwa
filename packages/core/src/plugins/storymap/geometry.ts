import type { Box, PanelCtx } from '../../plugin.ts';
import { perPass } from '../../plugin.ts';
import { boardCardStyle } from '../board.ts';
import type { BoardCardStyle, Card } from '../board.ts';
import { rowOf } from './model.ts';
import type { Activity, Row, Step, StoryMap } from './model.ts';

/** a row of the map under the backbone: a release or lane, the backlog or the ideas */
export interface Band {
  kind: 'row' | 'backlog' | 'ideas';
  label: string;
  row?: Row;
  cells: Map<number, Card[]>;
  count: number;
  y: number;
  h: number;
}

/** an activity's heading, over the step columns from `column` on */
export interface Span {
  activity: Activity;
  column: number;
  count: number;
}

export const plural = (count: number) => `${count} ${count === 1 ? 'story' : 'stories'}`;

export const geometry: (map: StoryMap, ctx: PanelCtx) => StoryMapGeometry = perPass(function geometry(
  map: StoryMap,
  ctx: PanelCtx,
): StoryMapGeometry {
  const style = boardCardStyle(ctx);
  const { fs, pad, cpad, cardGap, cardSize } = style;
  const { measure, theme, props } = ctx;
  const gap = fs * 0.6;
  const headH = fs * 2.4;
  const smallFs = fs * 0.8;
  // a row's label sits clear of the accent strip on its left edge
  const labelX = cpad + fs * 0.4;
  const labels = props.labels !== 'hide';
  const counts = props.counts !== 'hide';
  const journey = props.journey !== 'hide' && map.activities.length > 0;
  const journeyH = journey ? fs * 1.8 : 0;
  const titleW = (title: string) => style.headingW(title, fs) + 2 * cpad;
  const smallW = (text: string) => style.textMeasure(text, smallFs, 400, theme.mono) + labelX + cpad;
  const capsW = (text: string) => measure(text.toUpperCase(), smallFs * 0.9, 700, theme.mono) + 2 * cpad + text.length;
  // persona and goal: a labelled box each, side by side above the journey
  const infoBoxH = 2 * cpad + smallFs * 1.3 + fs * 1.3;
  let infoX = 0;
  const info = (['persona', 'goal'] as const).flatMap((key) => {
    const text = props[key];
    if (!text) {
      return [];
    }
    const w = Math.max(capsW(key), style.textMeasure(text, fs, 600, theme.mono) + 2 * cpad);
    const item = { label: key, text, x: infoX, w };
    infoX += w + gap;
    return [item];
  });
  const infoH = info.length ? infoBoxH + gap * 1.5 : 0;
  const columns = map.activities.flatMap((activity) => (activity.steps.length ? activity.steps : [undefined]));
  const spans: Span[] = [];
  let nextColumn = 0;
  for (const activity of map.activities) {
    const count = Math.max(1, activity.steps.length);
    spans.push({ activity, column: nextColumn, count });
    nextColumn += count;
  }

  const band = (kind: Band['kind'], label: string, row?: Row): Band => ({
    kind,
    label,
    row,
    cells: new Map(),
    count: 0,
    y: 0,
    h: 0,
  });
  const rowBands = new Map(map.rows.map((row) => [row, band('row', row.text, row)]));
  const backlog = band('backlog', 'Backlog');
  const ideas = band('ideas', 'Ideas');

  let colW = 11 * fs;
  for (const span of spans) {
    colW = Math.max(colW, titleW(span.activity.text) / span.count);
  }
  const sizes = new Map<Card, { w: number; h: number }>();
  const place = (target: Band, column: number, card: Card) => {
    const size = cardSize(card);
    sizes.set(card, size);
    colW = Math.max(colW, size.w + 2 * (pad + cpad));
    const cell = target.cells.get(column) ?? [];
    cell.push(card);
    target.cells.set(column, cell);
    target.count++;
  };
  columns.forEach((step, column) => {
    if (step) {
      colW = Math.max(colW, titleW(step.text));
      for (const card of step.stories) {
        const row = rowOf(map, card);
        place((row && rowBands.get(row)) ?? backlog, column, card);
      }
    }
  });
  map.ideas.forEach((card, k) => place(ideas, k % Math.max(1, columns.length), card));

  const bands = [...rowBands.values()];
  // an empty backlog or ideas row is hidden: it sits below the others as a drop target, shown while a card is dragged
  const hidden: Band[] = [];
  (!bands.length || backlog.count ? bands : hidden).push(backlog);
  (map.ideas.length ? bands : hidden).push(ideas);
  const targets = [...bands, ...hidden];

  let labelW = Math.max(6 * fs, journey ? capsW('User journey') : 0, labels ? capsW('Activities') : 0);
  const top = infoH + journeyH;
  let y = top + 2 * (headH + gap);
  const placed = new Map<Card, Box>();
  const bandOf = new Map<Card, Band>();
  const xAt = (column: number) => labelW + gap + column * (colW + gap);
  let bottom = y;
  for (const lane of targets) {
    const notes = lane.row?.notes ?? [];
    labelW = Math.max(
      labelW,
      titleW(lane.label) + labelX - cpad,
      ...notes.map(smallW),
      counts ? smallW(plural(lane.count)) : 0,
    );
    const labelH = 2 * cpad + fs * 1.2 + (notes.length + (counts && lane.kind !== 'ideas' ? 1 : 0)) * smallFs * 1.35;
    let cellsH = 0;
    for (const cell of lane.cells.values()) {
      cellsH = Math.max(cellsH, 2 * cpad - cardGap + cell.reduce((sum, card) => sum + sizes.get(card)!.h + cardGap, 0));
    }
    lane.y = y;
    lane.h = Math.max(headH, labelH, cellsH);
    y += lane.h + gap;
    if (bands.includes(lane)) {
      bottom = y;
    }
  }
  const cardDragged = [...sizes.keys()].some((card) => ctx.offsets[card.id]);
  if (!cardDragged) {
    y = bottom;
  }
  for (const lane of bands) {
    for (const [column, cell] of lane.cells) {
      let cardY = lane.y + cpad;
      for (const card of cell) {
        const h = sizes.get(card)!.h;
        placed.set(card, { x: xAt(column) + cpad, y: cardY, w: colW - cpad * 2, h });
        bandOf.set(card, lane);
        cardY += h + cardGap;
      }
    }
  }
  const w = labelW + columns.length * (colW + gap);
  return {
    style,
    gap,
    headH,
    smallFs,
    labelX,
    labels,
    counts,
    journey,
    info,
    infoH,
    infoBoxH,
    journeyH,
    activityY: top,
    stepY: top + headH + gap,
    columns,
    spans,
    colW,
    labelW,
    bands: cardDragged ? targets : bands,
    targets,
    placed,
    bandOf,
    xAt,
    spanW: (count: number) => count * (colW + gap) - gap,
    w: Math.max(w, infoX - gap),
    h: y - gap,
  };
});

/** the measured map: sizes, the places of cards and bands, and the columns they sit in */
export interface StoryMapGeometry {
  style: BoardCardStyle;
  gap: number;
  headH: number;
  smallFs: number;
  labelX: number;
  labels: boolean;
  counts: boolean;
  journey: boolean;
  info: { label: string; text: string; x: number; w: number }[];
  infoH: number;
  infoBoxH: number;
  journeyH: number;
  activityY: number;
  stepY: number;
  columns: (Step | undefined)[];
  spans: Span[];
  colW: number;
  labelW: number;
  bands: Band[];
  targets: Band[];
  placed: Map<Card, Box>;
  bandOf: Map<Card, Band>;
  xAt: (column: number) => number;
  spanW: (count: number) => number;
  w: number;
  h: number;
}
