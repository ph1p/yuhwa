/**
 * User story maps as a panel:
 *
 *   storymap shop "Online shop" {
 *     persona: Busy parent
 *     goal: Order in under two minutes
 *     release MVP [#10b981]
 *       The essential end-to-end experience
 *     activity Find a product
 *       Browse
 *         Browse by category [release: MVP, owner: ana]
 *     idea Voice search
 *   }
 *
 * Activities run left to right as the backbone, each with its steps beneath;
 * stories sit under their step, in the row of their release (Backlog without
 * one). Indented lines under a release describe it. `idea` lines fill a row of
 * future opportunities. Header props: `persona` and `goal` print a line atop
 * the map, `journey: hide` drops the user journey arrow, `labels: hide` the
 * section labels, `counts: hide` the story count per release, and
 * `cards: compact` shows story titles only.
 *
 * Parts: releases `r<n>`, activities `a<n>`, steps `s<n>`, stories `k<n>` and
 * ideas `i<n>`. Dragging a story drops it into the step and release under the
 * pointer, before the story below it.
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
  YuhwaPlugin,
} from '../plugin.ts';
import { esc, f, inkColor, perPass, readableOn } from '../plugin.ts';
import {
  accentEdge,
  blockMove,
  boardCardStyle,
  boardHeading,
  cardFields,
  cardInFlight,
  childIndent,
  dragFaded,
  dropSlot,
  moveBlock,
  readCard,
  renderBoardCard,
  rewriteBoardLine,
  setBoardProp,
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

interface Release extends Heading {
  /** the indented lines under it: what the release is for */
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
  releases: Release[];
  activities: Activity[];
  ideas: Card[];
}

/** the words that start a statement in a story map's body */
const STATEMENTS = ['release', 'activity', 'idea'];
const STATEMENT_RE = new RegExp(`^(${STATEMENTS.join('|')})\\s+(.+)$`);

const allStories = (map: StoryMap) =>
  map.activities.flatMap((activity) => activity.steps.flatMap((step) => step.stories));

function parseStoryMap(body: string[], warn: (i: number, message: string) => void): StoryMap {
  const releases: Release[] = [];
  const activities: Activity[] = [];
  const ideas: Card[] = [];
  const releaseNames = new Set<string>();
  let release: Release | undefined;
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
      release = idea = activity = step = story = undefined;
      const match = STATEMENT_RE.exec(line);
      if (!match) {
        return warn(i, 'storymap: expected “activity Name”, “release Name” or “idea Name”');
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
      if (kind === 'release') {
        if (releaseNames.has(text)) {
          return warn(i, `storymap: duplicate release “${text}”`);
        }
        releaseNames.add(text);
        release = { ...heading, id: `r${releases.length + 1}`, notes: [] };
        releases.push(release);
      } else {
        activity = { ...heading, id: `a${activities.length + 1}`, steps: [] };
        activities.push(activity);
      }
      return;
    }
    if (release || idea) {
      const owner = (release ?? idea)!;
      (release ? release.notes : idea!.details).push(line);
      owner.end = i + 1;
      return;
    }
    if (!activity) {
      return warn(i, 'storymap: indented lines need an activity, release or idea above them');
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
    story = readCard(`k${++storyCount}`, line, i, (message) => warn(i, `storymap: ${message}`), 'release');
    storyIndent = indent;
    step.stories.push(story);
  });

  const map = { releases, activities, ideas };
  for (const story of allStories(map)) {
    const name = story.props.release;
    if (name && !releaseNames.has(name)) {
      warn(story.start, `storymap: unknown release “${name}”`);
    }
  }
  return map;
}

/** a row of the map under the backbone: a release, the backlog or the ideas */
interface Band {
  kind: 'release' | 'backlog' | 'ideas';
  label: string;
  tone?: string;
  notes: string[];
  /** the release a story dropped here gets; null clears it */
  release: string | null;
  cells: Map<number, Card[]>;
  count: number;
  y: number;
  h: number;
}

const plural = (count: number) => `${count} ${count === 1 ? 'story' : 'stories'}`;

const geometry = perPass(function geometry(map: StoryMap, ctx: PanelCtx) {
  const style = boardCardStyle(ctx);
  const { fs, pad, cpad, cardGap, cardSize } = style;
  const { measure, theme, props } = ctx;
  const gap = fs * 0.6;
  const headH = fs * 2.4;
  const smallFs = fs * 0.8;
  const labels = props.labels !== 'hide';
  const counts = props.counts !== 'hide';
  const journey = props.journey !== 'hide' && map.activities.length > 0;
  const info = [props.persona && `Persona: ${props.persona}`, props.goal && `Goal: ${props.goal}`].filter(
    (part): part is string => !!part,
  );
  const infoH = info.length ? fs * 1.8 : 0;
  const journeyH = journey ? fs * 1.8 : 0;
  const titleW = (title: string) => style.headingW(title, fs) + 2 * cpad;
  const smallW = (text: string) => style.textMeasure(text, smallFs, 400, theme.mono) + 2 * cpad;
  const capsW = (text: string) => measure(text.toUpperCase(), smallFs * 0.9, 700, theme.mono) + 2 * cpad + text.length;
  const columns = map.activities.flatMap((activity) => (activity.steps.length ? activity.steps : [undefined]));

  const band = (kind: Band['kind'], label: string, release: string | null, tone?: string, notes: string[] = []) =>
    ({ kind, label, tone, notes, release, cells: new Map(), count: 0, y: 0, h: 0 }) as Band;
  const rows = new Map(
    map.releases.map((entry) => [entry.text, band('release', entry.text, entry.text, entry.tone, entry.notes)]),
  );
  const backlog = band('backlog', 'Backlog', null);
  const ideas = band('ideas', 'Ideas', null);

  let colW = 11 * fs;
  for (const activity of map.activities) {
    colW = Math.max(colW, titleW(activity.text) / Math.max(1, activity.steps.length));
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
        place(rows.get(card.props.release) ?? backlog, column, card);
      }
    }
  });
  map.ideas.forEach((card, k) => place(ideas, k % Math.max(1, columns.length), card));

  const lanes = [...rows.values()];
  if (!lanes.length || backlog.count) {
    lanes.push(backlog);
  }
  if (map.ideas.length) {
    lanes.push(ideas);
  }

  let labelW = Math.max(6 * fs, journey ? capsW('User journey') : 0, labels ? capsW('Activities') : 0);
  const top = infoH + journeyH;
  let y = top + 2 * (headH + gap);
  const placed = new Map<Card, Box>();
  /** the row each card sits in */
  const bandOf = new Map<Card, Band>();
  const xAt = (column: number) => labelW + gap + column * (colW + gap);
  for (const lane of lanes) {
    labelW = Math.max(labelW, titleW(lane.label), ...lane.notes.map(smallW), counts ? smallW(plural(lane.count)) : 0);
    const labelH =
      2 * cpad + fs * 1.2 + (lane.notes.length + (counts && lane.kind !== 'ideas' ? 1 : 0)) * smallFs * 1.35;
    let cellsH = 0;
    for (const cell of lane.cells.values()) {
      cellsH = Math.max(cellsH, 2 * cpad - cardGap + cell.reduce((sum, card) => sum + sizes.get(card)!.h + cardGap, 0));
    }
    lane.y = y;
    lane.h = Math.max(headH, labelH, cellsH);
    y += lane.h + gap;
  }
  // the cards go where they are drawn once the label column is as wide as it gets
  for (const lane of lanes) {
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
    labels,
    counts,
    journey,
    info,
    infoH,
    journeyH,
    top,
    columns,
    colW,
    labelW,
    bands: lanes,
    placed,
    bandOf,
    xAt,
    w: Math.max(w, info.length ? measure(info.join('  ·  '), smallFs, 400, theme.mono) + cpad : 0),
    h: y - gap,
  };
});

type StoryMapGeometry = ReturnType<typeof geometry>;

/** where a dragged story lands: the step in `column`, the row `band`, at place `k` among that cell's other stories */
interface StoryDrop {
  column: number;
  band: Band;
  k: number;
  /** the slot's top edge, relative to the panel */
  y: number;
}

/**
 * the drop of `story` moved `offset` away: into the step column and release
 * row under its centre (or the nearest ones), before the story whose centre is
 * below it. Null when that is where it already is.
 */
function storyDrop(layout: StoryMapGeometry, story: Card, offset: Point): StoryDrop | null {
  const from = layout.placed.get(story);
  if (!from) {
    return null;
  }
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
  for (const lane of layout.bands) {
    const away = spanDistance(y, lane.y, lane.h);
    if (lane.kind !== 'ideas' && away < bestBand) {
      bestBand = away;
      band = lane;
    }
  }
  if (column < 0 || !band) {
    return null;
  }
  const cell = band.cells.get(column) ?? [];
  const boxes = cell.filter((card) => card !== story).map((card) => layout.placed.get(card)!);
  const { cpad, cardGap } = layout.style;
  const slot = dropSlot(boxes, y, cardGap, band.y + cpad - cardGap / 2);
  return cell.indexOf(story) === slot.k ? null : { column, band, ...slot };
}

/** the body with `story` moved under the drop's step, in its release, before the cell's `k`-th other story */
function moveStory(body: string[], layout: StoryMapGeometry, story: Card, drop: StoryDrop): string[] | null {
  const step = layout.columns[drop.column];
  if (!step) {
    return null;
  }
  const others = (drop.band.cells.get(drop.column) ?? []).filter((card) => card !== story);
  const { add, at } = blockMove(body, story, childIndent(body, step, step.stories[0]), others, drop.k, step.end);
  add[0] = setBoardProp(add[0], 'release', drop.band.release);
  return moveBlock(body, story, at, add).body;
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

  if (layout.info.length) {
    out.push(small(layout.info.join('  ·  '), left, box.y + layout.infoH / 2 - fs * 0.15));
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
  const activityY = box.y + layout.top;
  const stepY = activityY + layout.headH + layout.gap;
  if (layout.labels) {
    out.push(caps('Activities', activityY + layout.headH / 2), caps('Steps', stepY + layout.headH / 2));
  }
  let column = 0;
  for (const activity of map.activities) {
    const span = Math.max(1, activity.steps.length);
    const w = span * (layout.colW + layout.gap) - layout.gap;
    const fill = inkColor(activity.tone, theme, theme.node.text);
    out.push(rect(xAt(column), activityY, w, layout.headH, fill, fill));
    out.push(heading(activity.text, xAt(column), activityY + layout.headH / 2, readableOn(fill, paper(theme))));
    column += span;
  }
  layout.columns.forEach((step, i) => {
    if (step) {
      const tone = (step.tone && theme.tone(step.tone)) || theme.node;
      out.push(rect(xAt(i), stepY, layout.colW, layout.headH, tone.fill, tone.stroke));
      out.push(heading(step.text, xAt(i), stepY + layout.headH / 2, tone.text));
    }
  });

  for (const band of layout.bands) {
    const y = box.y + band.y;
    const tone = (band.tone && theme.groupTone(band.tone)) || theme.group;
    const dashed = band.kind === 'release' ? '' : ` stroke-dasharray="4 3"`;
    out.push(rect(left, y, layout.w, band.h, tone.fill, tone.stroke, dashed));
    if (band.tone) {
      const edge = accentEdge({ x: left, y, w: layout.w, h: band.h }, radius);
      out.push(`<path d="${edge}" fill="${inkColor(band.tone, theme, theme.accent)}"/>`);
    }
    let lineY = y + cpad + fs * 0.6;
    out.push(heading(band.label, left, lineY, tone.text ?? theme.node.text));
    lineY += fs * 0.6 + layout.smallFs * 0.75;
    for (const note of band.notes) {
      out.push(small(note, left + cpad, lineY));
      lineY += layout.smallFs * 1.35;
    }
    if (layout.counts && band.kind !== 'ideas') {
      out.push(small(plural(band.count), left + cpad, lineY, sub, 600));
    }
    for (const cell of band.cells.values()) {
      for (const card of cell) {
        const at = layout.placed.get(card)!;
        // a story without a color of its own takes its release's
        const drawn = renderBoardCard(
          { ...card, tone: card.tone ?? band.tone },
          { ...at, x: box.x + at.x, y: box.y + at.y },
          layout.style,
          ctx,
        );
        out.push(dragFaded(drawn, ctx, card.id));
      }
    }
  }
  out.push(...dragPreview(layout, box, ctx));
  return out.join('');
}

/** the story in flight and the slot it drops into, for a drag in progress in an editor */
function dragPreview(layout: StoryMapGeometry, box: Box, ctx: PanelCtx): string[] {
  const out: string[] = [];
  for (const [story, from] of layout.placed) {
    const offset = ctx.offsets[story.id];
    if (!offset) {
      continue;
    }
    const drop = storyDrop(layout, story, offset);
    const { cpad } = layout.style;
    const slot = drop && { x: box.x + layout.xAt(drop.column) + cpad, y: box.y + drop.y, w: layout.colW - cpad * 2 };
    const drawn = { ...story, tone: story.tone ?? layout.bandOf.get(story)?.tone };
    out.push(cardInFlight(drawn, { ...from, x: box.x + from.x, y: box.y + from.y }, offset, slot, layout.style, ctx));
  }
  return out;
}

function storyMapHandles(map: StoryMap, box: Box, ctx: PanelCtx): PanelHandle[] {
  if (!map.activities.length) {
    return [];
  }
  const layout = geometry(map, ctx);
  return allStories(map).flatMap((story): PanelHandle[] => {
    const at = layout.placed.get(story);
    if (!at) {
      return [];
    }
    return [
      {
        part: story.id,
        x: box.x + at.x + at.w / 2,
        y: box.y + at.y + at.h / 2,
        title: `move ${story.text}`,
        areas: [{ ...at, x: box.x + at.x, y: box.y + at.y }],
        editPosition(body, offset) {
          const drop = storyDrop(layout, story, offset);
          return drop && moveStory(body, layout, story, drop);
        },
      },
    ];
  });
}

function storyMapParts(map: StoryMap): PanelPart[] {
  const releases = ['', ...map.releases.map((release) => release.text)];
  const heading = (part: Heading, kind: string, siblings: Heading[], depth = 0, adds?: string): PanelPart => ({
    id: part.id,
    label: part.text,
    kind,
    depth,
    tone: part.tone,
    fields: { text: 'text' as const },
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
    fields: { text: 'text' as const, ...extra, ...cardFields },
    values: { ...entry.props, text: entry.text },
    actions: [...moveActions(siblings.indexOf(entry), siblings.length), 'remove' as const],
  });
  return [
    ...map.releases.map((release) => ({
      ...heading(release, 'release', map.releases),
      fields: { text: 'text', note: 'text' } as PanelPart['fields'],
      values: { text: release.text, note: release.notes.join(' ') },
    })),
    ...map.activities.flatMap((activity) => [
      heading(activity, 'activity', map.activities, 0, 'step'),
      ...activity.steps.flatMap((step) => [
        heading(step, 'step', activity.steps, 1, 'story'),
        ...step.stories.map((story) => card(story, 'story', step.stories, 2, { release: releases })),
      ]),
    ]),
    ...map.ideas.map((idea) => card(idea, 'idea', map.ideas, 0)),
  ];
}

function editStoryMap(body: string[], edit: PartEdit, map: StoryMap): PartChange | null {
  const steps = map.activities.flatMap((activity) => activity.steps);
  const groups: (Heading | Card)[][] = [
    map.releases,
    map.activities,
    map.ideas,
    ...map.activities.map((activity) => activity.steps),
    ...steps.map((step) => step.stories),
  ];
  const siblings = groups.find((group) => group.some((sibling) => sibling.id === edit.id));
  const index = siblings?.findIndex((sibling) => sibling.id === edit.id) ?? -1;
  const part = siblings?.[index];
  const out = [...body];
  /** the part starting at `start` once `lines` is parsed again (ids follow position) */
  const done = (start: number, lines = out) => {
    const next = parseStoryMap(lines, () => {});
    const all = [
      ...next.releases,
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
  const release = map.releases.find((candidate) => candidate.id === part.id);
  const updateRelease = (name: string | null) => {
    for (const story of allStories(map)) {
      if (story.props.release === release?.text) {
        out[story.start] = setBoardProp(body[story.start], 'release', name);
      }
    }
  };

  switch (edit.op) {
    case 'remove':
      if (release) {
        updateRelease(null);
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
      if (release && key === 'note') {
        // the notes become one line, or none
        const pad = childIndent(body, release);
        out.splice(release.start + 1, release.end - release.start - 1, ...(text ? [pad + text] : []));
        return { body: out, id: release.id };
      }
      if (
        key === 'text' &&
        (!text || (release && map.releases.some((other) => other !== release && other.text === text)))
      ) {
        return null;
      }
      if (key === 'release' && value && !map.releases.some((candidate) => candidate.text === value)) {
        return null;
      }
      const prefix = release
        ? 'release '
        : siblings === map.activities
          ? 'activity '
          : siblings === map.ideas
            ? 'idea '
            : '';
      out[part.start] =
        key === 'text'
          ? rewriteBoardLine(body[part.start], () => prefix + text)
          : setBoardProp(body[part.start], key, value);
      const next = done(part.start);
      if (!next || (key === 'text' && next.text !== text)) {
        return null;
      }
      if (release && key === 'text' && text !== release.text) {
        updateRelease(next.text);
      }
      return { body: out, id: next.id };
    }
  }
}

export const storymapKind: PanelKind<StoryMap> = {
  name: 'storymap',
  keywords: STATEMENTS,
  syntax:
    'storymap id "Title" {\n  persona: Shopper\n  release MVP\n    The essential flow\n  activity Shop\n    Browse\n      Find a product [release: MVP]\n  idea Voice search\n}',
  guide:
    'declare release rows with `release Name`, with an indented line under it to describe it. Under each `activity Name`, indent steps, then indent stories under each step. Set `[release: Name]` on a story to place it in that release, or omit it for Backlog. `idea Name` lines fill a row of future opportunities.',
  layoutParts: 'each story (`k<n>`) is a handle: dropped in another step or release row it moves there',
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
    counts: 'the number of stories in each release row',
  },
  parse: (body, _props, warn) => parseStoryMap(body, warn),
  measure: (map, ctx) => (map.activities.length ? geometry(map, ctx) : { w: 0, h: 0 }),
  render: renderStoryMap,
  handles: storyMapHandles,
  parts: storyMapParts,
  editPart: editStoryMap,
  adds: 'activity',
};

export const storymap: YuhwaPlugin = { name: 'storymap', panels: [storymapKind] };
