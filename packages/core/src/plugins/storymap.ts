/**
 * User story maps as a panel:
 *
 *   storymap shop "Online shop" {
 *     persona: Busy parent
 *     goal: Order in under two minutes
 *     release MVP [#10b981]
 *       The essential end-to-end experience
 *     lane Tech debt
 *     activity Find a product
 *       Browse
 *         Browse by category [release: MVP, owner: ana]
 *         Cache the catalog [lane: Tech debt]
 *     idea Voice search
 *   }
 *
 * Activities run left to right as the backbone, each with its steps beneath;
 * stories sit under their step, in the row of their release or lane (Backlog
 * without one). `release` and `lane` rows draw alike: a release is a slice to
 * ship, a lane any other grouping. Indented lines under a row describe it.
 * `idea` lines fill a row of future opportunities. Header props: `persona` and
 * `goal` print a line atop the map, `journey: hide` drops the user journey
 * arrow, `labels: hide` the section labels, `counts: hide` the story count per
 * row, and `cards: compact` shows story titles only.
 *
 * Parts: rows `r<n>`, activities `a<n>`, steps `s<n>`, stories `k<n>` and
 * ideas `i<n>`. In an editor, a story or idea dropped in a cell moves under
 * that step and into that row, before the story below it; a story dropped on
 * the ideas row becomes an idea. Rows drag up and down by their label,
 * activities and steps sideways by their heading.
 */
import type {
  Box,
  PanelCtx,
  PanelHandle,
  PanelKind,
  PanelPart,
  PartChange,
  PartEdit,
  Point,
  Props,
  YuhwaPlugin,
} from '../plugin.ts';
import { esc, f, inkColor, perPass, plainText, readableOn } from '../plugin.ts';
import {
  accentEdge,
  blockMove,
  boardCardStyle,
  boardHeading,
  cardFields,
  cardInFlight,
  childIndent,
  dragFaded,
  dropBar,
  dropSlot,
  inFlight,
  moveBlock,
  readCard,
  renderBoardCard,
  rewriteBoardLine,
  setBoardProp,
  slotAmong,
  spanDistance,
  splitBoardLine,
} from './board.ts';
import type { Block, Card } from './board.ts';
import { indentOf, moveActions, paper } from './shared.ts';

interface Heading extends Block {
  id: string;
  text: string;
  tone?: string;
}

/** the kinds of row a story can sit in, named by the prop that puts it there */
type RowKind = 'release' | 'lane';
const ROW_KINDS: readonly RowKind[] = ['release', 'lane'];
const isRowKind = (key: string): key is RowKind => (ROW_KINDS as readonly string[]).includes(key);

interface Row extends Heading {
  kind: RowKind;
  notes: string[];
}

interface Step extends Heading {
  indent: number;
  stories: Card[];
}

interface Activity extends Heading {
  steps: Step[];
}

interface StoryMap {
  persona?: string;
  goal?: string;
  rows: Row[];
  activities: Activity[];
  ideas: Card[];
}

/** the words that start a statement in a story map's body */
const STATEMENTS = ['release', 'lane', 'activity', 'idea'];
const STATEMENT_RE = new RegExp(`^(${STATEMENTS.join('|')})\\s+(.+)$`);

const allStories = (map: StoryMap) =>
  map.activities.flatMap((activity) => activity.steps.flatMap((step) => step.stories));

/** the row a story names with `[release: …]` or `[lane: …]`, if it exists */
function rowOf(map: StoryMap, story: Card): Row | undefined {
  for (const kind of ROW_KINDS) {
    const name = story.props[kind];
    if (name) {
      return map.rows.find((row) => row.kind === kind && row.text === name);
    }
  }
  return undefined;
}

/** `line` placed in `row`: its release or lane prop set, the other one cleared */
function withRow(line: string, row: Row | undefined): string {
  return ROW_KINDS.reduce((out, kind) => setBoardProp(out, kind, row?.kind === kind ? row.text : null), line);
}

function parseStoryMap(body: string[], props: Props, warn: (i: number, message: string) => void): StoryMap {
  const rows: Row[] = [];
  const activities: Activity[] = [];
  const ideas: Card[] = [];
  let row: Row | undefined;
  let idea: Card | undefined;
  let activity: Activity | undefined;
  let step: Step | undefined;
  let story: Card | undefined;
  let storyIndent = 0;
  let stepCount = 0;
  let storyCount = 0;

  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) {
      return;
    }
    const indent = indentOf(raw);
    if (indent === 0) {
      row = idea = activity = step = story = undefined;
      const match = STATEMENT_RE.exec(line);
      if (!match) {
        return warn(i, 'storymap: expected “activity Name”, “release Name”, “lane Name” or “idea Name”');
      }
      const [, kind, label] = match;
      if (kind === 'idea') {
        idea = readCard(`i${ideas.length + 1}`, label, i, (message) => warn(i, `storymap: ${message}`));
        ideas.push(idea);
        return;
      }
      const { text, props } = splitBoardLine(label);
      const heading = { text, tone: props.color, start: i, end: i + 1 };
      if (!text) {
        return warn(i, `storymap: ${kind} needs a name`);
      }
      if (isRowKind(kind)) {
        if (rows.some((other) => other.text === text)) {
          return warn(i, `storymap: duplicate ${kind} “${text}”`);
        }
        row = { ...heading, kind, id: `r${rows.length + 1}`, notes: [] };
        rows.push(row);
      } else {
        activity = { ...heading, id: `a${activities.length + 1}`, steps: [] };
        activities.push(activity);
      }
      return;
    }
    if (row) {
      row.notes.push(line);
      row.end = i + 1;
      return;
    }
    if (idea) {
      idea.details.push(line);
      idea.end = i + 1;
      return;
    }
    if (!activity) {
      return warn(i, 'storymap: indented lines need an activity, release, lane or idea above them');
    }
    activity.end = i + 1;
    if (!step || indent === step.indent) {
      const { text, props } = splitBoardLine(line);
      step = { id: `s${++stepCount}`, text, tone: props.color, start: i, end: i + 1, indent, stories: [] };
      activity.steps.push(step);
      story = undefined;
      return;
    }
    if (indent < step.indent || (story && indent < storyIndent)) {
      return warn(i, 'storymap: align sibling steps and stories at the same indentation');
    }
    step.end = i + 1;
    if (story && indent > storyIndent) {
      story.details.push(line);
      story.end = i + 1;
      return;
    }
    story = readCard(`k${++storyCount}`, line, i, (message) => warn(i, `storymap: ${message}`), ROW_KINDS);
    storyIndent = indent;
    step.stories.push(story);
  });

  const map = { persona: props.persona, goal: props.goal, rows, activities, ideas };
  for (const story of allStories(map)) {
    const kinds = ROW_KINDS.filter((kind) => story.props[kind]);
    if (kinds.length > 1) {
      warn(story.start, 'storymap: a story sits in one row: give it a release or a lane, not both');
    } else if (kinds.length && !rowOf(map, story)) {
      warn(story.start, `storymap: unknown ${kinds[0]} “${story.props[kinds[0]]}”`);
    }
  }
  return map;
}

/** a row of the map under the backbone: a release or lane, the backlog or the ideas */
interface Band {
  kind: 'row' | 'backlog' | 'ideas';
  label: string;
  row?: Row;
  cells: Map<number, Card[]>;
  count: number;
  y: number;
  h: number;
}

/** an activity's heading, over the step columns from `column` on */
interface Span {
  activity: Activity;
  column: number;
  count: number;
}

const plural = (count: number) => `${count} ${count === 1 ? 'story' : 'stories'}`;

const geometry = perPass(function geometry(map: StoryMap, ctx: PanelCtx) {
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

type StoryMapGeometry = ReturnType<typeof geometry>;

/** where a dragged story or idea lands: the step in `column`, the row `band`, at place `k` among that cell's other cards */
interface CardDrop {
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
function cardDrop(layout: StoryMapGeometry, card: Card, offset: Point): CardDrop | null {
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
function moveCard(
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
interface OrderDrop {
  k: number;
  at: number;
  activity?: Activity;
}

/** the drop of row band `band` moved `distance` down; null when it stays in place */
function rowDrop(layout: StoryMapGeometry, band: Band, distance: number): OrderDrop | null {
  const rows = layout.bands.filter((lane) => lane.kind === 'row');
  const others = rows.filter((lane) => lane !== band).map((lane) => ({ start: lane.y, size: lane.h }));
  const centre = band.y + band.h / 2 + distance;
  const slot = slotAmong(others, centre, layout.gap, centre);
  return slot.k === rows.indexOf(band) ? null : slot;
}

/** the drop of activity `span` moved `distance` right; null when it stays in place */
function activityDrop(layout: StoryMapGeometry, span: Span, distance: number): OrderDrop | null {
  const others = layout.spans
    .filter((other) => other !== span)
    .map((other) => ({ start: layout.xAt(other.column), size: layout.spanW(other.count) }));
  const centre = layout.xAt(span.column) + layout.spanW(span.count) / 2 + distance;
  const slot = slotAmong(others, centre, layout.gap, centre);
  return slot.k === layout.spans.indexOf(span) ? null : slot;
}

/** the drop of `step` moved `distance` right: among the steps of the activity nearest its centre; null when it stays */
function stepDrop(layout: StoryMapGeometry, step: Step, distance: number): OrderDrop | null {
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
function reorder(body: string[], block: Block, others: Block[], k: number): string[] | null {
  if (!others.length) {
    return null;
  }
  return moveBlock(body, block, k < others.length ? others[k].start : others[others.length - 1].end).body;
}

/** the body with `step` and its stories moved into the drop's activity, before its `k`-th other step */
function moveStep(body: string[], step: Step, drop: OrderDrop): string[] | null {
  const activity = drop.activity;
  if (!activity) {
    return null;
  }
  const others = activity.steps.filter((other) => other !== step);
  const { add, at } = blockMove(body, step, childIndent(body, activity, others[0]), others, drop.k, activity.end);
  return moveBlock(body, step, at, add).body;
}

function renderStoryMap(map: StoryMap, box: Box, ctx: PanelCtx): string {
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
function cardPreview(layout: StoryMapGeometry, box: Box, ctx: PanelCtx): string[] {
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

function storyMapHandles(map: StoryMap, box: Box, ctx: PanelCtx): PanelHandle[] {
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

function storyMapParts(map: StoryMap): PanelPart[] {
  const names = (kind: RowKind) => ['', ...map.rows.filter((row) => row.kind === kind).map((row) => row.text)];
  const rowFields: PanelPart['fields'] = { release: names('release') };
  if (map.rows.some((row) => row.kind === 'lane')) {
    rowFields.lane = names('lane');
  }
  const heading = (part: Heading, kind: string, siblings: Heading[], depth = 0, adds?: string): PanelPart => ({
    id: part.id,
    label: part.text,
    kind,
    depth,
    tone: part.tone,
    fields: { text: 'text' },
    values: { text: part.text },
    actions: [...moveActions(siblings.indexOf(part), siblings.length), 'remove', ...(adds ? ['add' as const] : [])],
    adds,
  });
  const card = (
    entry: Card,
    kind: string,
    siblings: Card[],
    depth: number,
    extra: PanelPart['fields'] = {},
  ): PanelPart => ({
    id: entry.id,
    label: entry.text,
    kind,
    depth,
    tone: entry.tone,
    fields: { text: 'text', ...extra, ...cardFields },
    values: { ...entry.props, text: entry.text },
    actions: [...moveActions(siblings.indexOf(entry), siblings.length), 'remove'],
  });
  return [
    ...map.rows.map((row): PanelPart => ({
      ...heading(row, row.kind, map.rows),
      fields: { text: 'text', note: 'text' },
      values: { text: row.text, note: row.notes.join(' ') },
    })),
    ...map.activities.flatMap((activity) => [
      heading(activity, 'activity', map.activities, 0, 'step'),
      ...activity.steps.flatMap((step) => [
        heading(step, 'step', activity.steps, 1, 'story'),
        ...step.stories.map((story) => card(story, 'story', step.stories, 2, rowFields)),
      ]),
    ]),
    ...map.ideas.map((idea) => card(idea, 'idea', map.ideas, 0)),
  ];
}

function editStoryMap(body: string[], edit: PartEdit, map: StoryMap): PartChange | null {
  const steps = map.activities.flatMap((activity) => activity.steps);
  const groups: (Heading | Card)[][] = [
    map.rows,
    map.activities,
    map.ideas,
    ...map.activities.map((activity) => activity.steps),
    ...steps.map((step) => step.stories),
  ];
  const siblings = groups.find((group) => group.some((sibling) => sibling.id === edit.id));
  const index = siblings?.findIndex((sibling) => sibling.id === edit.id) ?? -1;
  const part = siblings?.[index];
  const out = [...body];
  // ids follow position, so the edited part is found again by its start line
  const done = (start: number, lines = out) => {
    const next = parseStoryMap(lines, {}, () => {});
    const all = [
      ...next.rows,
      ...next.activities,
      ...next.ideas,
      ...next.activities.flatMap((activity) => activity.steps),
      ...allStories(next),
    ];
    return all.find((found) => found.start === start);
  };

  if (edit.op === 'add') {
    const activity = map.activities.find((candidate) => candidate.id === edit.id);
    const step = steps.find((candidate) => candidate.id === edit.id);
    const parent = activity ?? step;
    if (edit.id !== undefined && !parent) {
      return null;
    }
    const indent = parent ? childIndent(body, parent, activity?.steps[0] ?? step?.stories[0]) : '';
    const at = parent?.end ?? body.length;
    out.splice(at, 0, indent + (activity ? 'New step' : step ? 'New story' : 'activity New activity'));
    return { body: out, id: done(at)?.id };
  }
  if (!part || !siblings) {
    return null;
  }
  const row = map.rows.find((candidate) => candidate.id === part.id);
  /** points the row's stories at its new name, or sends them to Backlog */
  const updateRow = (name: string | null) => {
    for (const story of allStories(map)) {
      if (row && story.props[row.kind] === row.text) {
        out[story.start] = setBoardProp(body[story.start], row.kind, name);
      }
    }
  };

  switch (edit.op) {
    case 'remove':
      if (row) {
        updateRow(null);
      }
      out.splice(part.start, part.end - part.start);
      return { body: out };
    case 'up':
    case 'down': {
      const up = edit.op === 'up';
      const other = siblings[index + (up ? -1 : 1)];
      if (!other) {
        return null;
      }
      const moved = moveBlock(body, part, up ? other.start : other.end);
      return { body: moved.body, id: done(moved.start, moved.body)?.id };
    }
    case 'set': {
      const { key, value } = edit;
      const text = value?.trim();
      if (value && /[\r\n]/.test(value)) {
        return null;
      }
      if (row && key === 'note') {
        // the notes become one line, or none
        const pad = childIndent(body, row);
        out.splice(row.start + 1, row.end - row.start - 1, ...(text ? [pad + text] : []));
        return { body: out, id: row.id };
      }
      if (key === 'text' && (!text || (row && map.rows.some((other) => other !== row && other.text === text)))) {
        return null;
      }
      let line: string;
      if (key === 'text') {
        const prefix = row
          ? `${row.kind} `
          : siblings === map.activities
            ? 'activity '
            : siblings === map.ideas
              ? 'idea '
              : '';
        line = rewriteBoardLine(body[part.start], () => prefix + text);
      } else if (isRowKind(key) && value) {
        // a story sits in one row: setting its release or lane clears the other
        const target = map.rows.find((candidate) => candidate.kind === key && candidate.text === value);
        if (!target) {
          return null;
        }
        line = withRow(body[part.start], target);
      } else {
        line = setBoardProp(body[part.start], key, value);
      }
      out[part.start] = line;
      const next = done(part.start);
      if (!next || (key === 'text' && next.text !== text)) {
        return null;
      }
      if (row && key === 'text' && text !== row.text) {
        updateRow(next.text);
      }
      return { body: out, id: next.id };
    }
  }
}

const EXAMPLE = `storymap shop "Online shop" {
  persona: Busy parent
  goal: Order groceries in two minutes
  release MVP [yellow]
    The essential end-to-end flow
  release Release 2 [green]
  lane Tech debt [red]

  activity Find a product
    Browse
      Browse by category [release: MVP, owner: ana]
      Filter by price [release: Release 2]
      Cache the catalog [lane: Tech debt]
    Search
      Search by name [release: MVP]
      Save favorites
  activity Place an order
    Checkout
      Pay by card [release: MVP, ticket: SHOP-12]
        Support saved cards

  idea Voice search
}`;

const storyLine = (story: Card) => {
  const chips = story.chips.length ? ` [${story.chips.map((chip) => chip.text).join(', ')}]` : '';
  const details = story.details.length ? ` (${story.details.map(plainText).join('; ')})` : '';
  return `${plainText(story.text)}${chips}${details}`;
};

/** persona and goal, the backbone, then each row's stories grouped by step */
function storyMapText(map: StoryMap, opts: { ascii: boolean }): string[] {
  const arrow = opts.ascii ? '>' : '›';
  const lines: string[] = [];
  if (map.persona) {
    lines.push(`Persona: ${map.persona}`);
  }
  if (map.goal) {
    lines.push(`Goal: ${map.goal}`);
  }
  if (lines.length) {
    lines.push('');
  }
  for (const activity of map.activities) {
    const steps = activity.steps.map((step) => plainText(step.text)).join(', ');
    lines.push(`${plainText(activity.text)}${steps ? ` ${arrow} ${steps}` : ''}`);
  }
  const sections = [
    ...map.rows.map((row) => ({
      title: plainText(row.text) + (row.notes.length ? ` (${row.notes.map(plainText).join('; ')})` : ''),
      owns: (story: Card) => rowOf(map, story) === row,
    })),
    { title: 'Backlog', owns: (story: Card) => !rowOf(map, story) },
  ];
  for (const section of sections) {
    const steps = map.activities.flatMap((activity) => activity.steps);
    const grouped = steps.flatMap((step) => {
      const stories = step.stories.filter(section.owns);
      return stories.length ? [`  ${plainText(step.text)}: ${stories.map(storyLine).join('; ')}`] : [];
    });
    if (grouped.length || section.title !== 'Backlog') {
      lines.push('', section.title, ...grouped);
    }
  }
  if (map.ideas.length) {
    lines.push('', 'Ideas', ...map.ideas.map((idea) => `  ${storyLine(idea)}`));
  }
  return lines;
}

export const storymapKind: PanelKind<StoryMap> = {
  name: 'storymap',
  title: 'Story map',
  description: 'User stories under the activities of a journey, sliced into releases.',
  keywords: STATEMENTS,
  syntax:
    'storymap id "Title" {\n  persona: Shopper\n  release MVP\n    The essential flow\n  lane Tech debt\n  activity Shop\n    Browse\n      Find a product [release: MVP]\n      Cache the catalog [lane: Tech debt]\n  idea Voice search\n}',
  guide:
    'declare rows with `release Name` (a slice to ship) or `lane Name` (any other grouping), with an indented line under one to describe it. Under each `activity Name`, indent steps, then indent stories under each step. Set `[release: Name]` or `[lane: Name]` on a story to place it in that row, or omit both for Backlog. `idea Name` lines fill a row of future opportunities.',
  layoutParts:
    'each story (`k<n>`) and idea (`i<n>`) is a handle: dropped in another step or row it moves there, and a story dropped on the ideas row becomes an idea. Rows (`r<n>`) drag up and down, activities (`a<n>`) and steps (`s<n>`) sideways',
  options: {
    cards: ['full', 'compact'],
    persona: 'text',
    goal: 'text',
    journey: ['show', 'hide'],
    labels: ['show', 'hide'],
    counts: ['show', 'hide'],
  },
  help: {
    cards: 'full stories, or compact: titles only, no chips or details',
    persona: 'who the map is for, printed atop it',
    goal: 'what that user wants to achieve, printed atop it',
    journey: 'the user journey arrow above the activities',
    labels: 'the Activities and Steps labels beside the backbone',
    counts: 'the number of stories in each row',
  },
  parse: parseStoryMap,
  example: EXAMPLE,
  text: storyMapText,
  measure: (map, ctx) => (map.activities.length ? geometry(map, ctx) : { w: 0, h: 0 }),
  render: renderStoryMap,
  handles: storyMapHandles,
  parts: storyMapParts,
  editPart: editStoryMap,
  adds: 'activity',
};

export const storymap: YuhwaPlugin = {
  name: 'storymap',
  description: 'Adds the story map panel.',
  panels: [storymapKind],
};
