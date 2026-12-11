import type { Box, PanelCtx, PanelKind, PanelPart, PartChange, PartEdit, YuhwaPlugin } from '../plugin.ts';
import { f, nodeInk, parseInline, perPass, segsW, startMeasure, tspans } from '../plugin.ts';
import { boardCardStyle, cardFields, readCard, renderBoardCard, rewriteBoardLine, splitBoardLine } from './board.ts';
import type { Block, Card } from './board.ts';
import { indentOf } from './shared.ts';

interface Heading extends Block {
  id: string;
  text: string;
  tone?: string;
}

interface Step extends Heading {
  indent: number;
  stories: Card[];
}

interface Activity extends Heading {
  steps: Step[];
}

interface StoryMap {
  releases: Heading[];
  activities: Activity[];
}

function parseStoryMap(body: string[], warn: (i: number, message: string) => void): StoryMap {
  const releases: Heading[] = [];
  const activities: Activity[] = [];
  const releaseNames = new Set<string>();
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
      activity = step = story = undefined;
      const match = /^(release|activity)\s+(.+)$/.exec(line);
      if (!match) {
        return warn(i, 'storymap: expected “activity Name” or “release Name”');
      }
      const [, kind, label] = match;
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
        releases.push({ ...heading, id: `r${releases.length + 1}` });
      } else {
        activity = { ...heading, id: `a${activities.length + 1}`, steps: [] };
        activities.push(activity);
      }
      return;
    }
    if (!activity) {
      return warn(i, 'storymap: indented lines need an activity above them');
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
    story.end = i + 1;
    storyIndent = indent;
    step.stories.push(story);
  });

  for (const a of activities) {
    for (const s of a.steps) {
      for (const k of s.stories) {
        const name = k.props.release;
        if (name && !releaseNames.has(name)) {
          warn(k.start, `storymap: unknown release “${name}”`);
        }
      }
    }
  }
  return { releases, activities };
}

const geometry = perPass(function geometry(map: StoryMap, ctx: PanelCtx) {
  const style = boardCardStyle(ctx);
  const { fs, pad, cpad, cardGap, cardSize } = style;
  const gap = fs * 0.6;
  const headH = fs * 2.4;
  const measure = startMeasure(ctx.measure);
  const titleW = (t: string) => segsW(parseInline(t), fs, ctx.theme.mono, measure, 700) + 2 * cpad;
  const columns = map.activities.flatMap((a) => (a.steps.length ? a.steps : [undefined]));
  const row = (label: string, tone?: string) => ({
    label,
    tone,
    cells: new Map<number, { cards: { card: Card; h: number }[]; h: number }>(),
    h: headH,
  });
  const rows = new Map(map.releases.map(({ text, tone }) => [text, row(text, tone)]));
  const backlog = row('Backlog');
  let colW = 11 * fs;
  for (const activity of map.activities) {
    colW = Math.max(colW, titleW(activity.text) / Math.max(1, activity.steps.length));
  }
  columns.forEach((step, i) => {
    if (!step) {
      return;
    }
    colW = Math.max(colW, titleW(step.text));
    for (const card of step.stories) {
      const { w, h } = cardSize(card);
      colW = Math.max(colW, w + 2 * (pad + cpad));
      const band = rows.get(card.props.release) ?? backlog;
      let cell = band.cells.get(i);
      if (!cell) {
        cell = { cards: [], h: 2 * cpad - cardGap };
        band.cells.set(i, cell);
      }
      cell.cards.push({ card, h });
      cell.h += h + cardGap;
      band.h = Math.max(band.h, cell.h);
    }
  });
  const lanes = [...rows.values()];
  if (!lanes.length || backlog.cells.size) {
    lanes.push(backlog);
  }
  let labelW = 6 * fs;
  let y = 2 * (headH + gap);
  const bands = lanes.map((lane) => {
    labelW = Math.max(labelW, titleW(lane.label));
    const band = { ...lane, y };
    y += lane.h + gap;
    return band;
  });
  return {
    style,
    gap,
    headH,
    columns,
    colW,
    labelW,
    bands,
    w: labelW + columns.length * (colW + gap),
    h: y - gap,
  };
});

function renderStoryMap(map: StoryMap, box: Box, ctx: PanelCtx): string {
  if (!map.activities.length) {
    return '';
  }
  const g = geometry(map, ctx);
  const { fs, cpad, cardGap } = g.style;
  const t = ctx.theme;
  const ink = nodeInk(t);
  const radius = Math.min(t.radius, fs * 0.6);
  const out: string[] = [];
  const xAt = (i: number) => box.x + g.labelW + g.gap + i * (g.colW + g.gap);
  const rect = (x: number, y: number, w: number, h: number, fill: string, stroke: string) =>
    `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${f(radius)}" fill="${fill}" stroke="${stroke}"/>`;
  const heading = (text: string, x: number, y: number, color: string) =>
    `<text x="${f(x + cpad)}" y="${f(y)}" dominant-baseline="central" font-size="${f(fs)}" font-weight="700" xml:space="preserve">${tspans(parseInline(text), { ...ink, text: color }, t)}</text>`;

  let i = 0;
  for (const activity of map.activities) {
    const columns = Math.max(1, activity.steps.length);
    const w = columns * (g.colW + g.gap) - g.gap;
    const tone = (activity.tone && t.groupTone(activity.tone)) || t.group;
    const x = xAt(i);
    out.push(rect(x, box.y, w, g.headH, tone.fill, tone.stroke));
    out.push(heading(activity.text, x, box.y + g.headH / 2, tone.text ?? t.node.text));
    i += columns;
  }
  g.columns.forEach((step, col) => {
    if (step) {
      const x = xAt(col);
      const y = box.y + g.headH + g.gap;
      const tone = (step.tone && t.tone(step.tone)) || t.node;
      out.push(rect(x, y, g.colW, g.headH, tone.fill, tone.stroke));
      out.push(heading(step.text, x, y + g.headH / 2, tone.text));
    }
  });
  for (const band of g.bands) {
    const y = box.y + band.y;
    const tone = (band.tone && t.groupTone(band.tone)) || t.group;
    out.push(rect(box.x, y, g.w, band.h, tone.fill, tone.stroke));
    out.push(heading(band.label, box.x, y + g.headH / 2, tone.text ?? t.node.text));
    for (const [j, cell] of band.cells) {
      let cy = y + cpad;
      for (const { card, h } of cell.cards) {
        out.push(renderBoardCard(card, { x: xAt(j) + cpad, y: cy, w: g.colW - cpad * 2, h }, g.style, ctx));
        cy += h + cardGap;
      }
    }
  }
  return out.join('');
}

function storyMapParts(map: StoryMap): PanelPart[] {
  const releases = ['', ...map.releases.map((r) => r.text)];
  const heading = (h: Heading, kind: string, depth = 0, adds?: string): PanelPart => ({
    id: h.id,
    label: h.text,
    kind,
    depth,
    tone: h.tone,
    fields: { text: 'text' },
    values: { text: h.text },
    actions: adds ? ['up', 'down', 'remove', 'add'] : ['up', 'down', 'remove'],
    adds,
  });
  return [
    ...map.releases.map((r) => heading(r, 'release')),
    ...map.activities.flatMap((a) => [
      heading(a, 'activity', 0, 'step'),
      ...a.steps.flatMap((s) => [
        heading(s, 'step', 1, 'story'),
        ...s.stories.map((k): PanelPart => ({
          id: k.id,
          label: k.text,
          kind: 'story',
          depth: 2,
          tone: k.tone,
          fields: { text: 'text', release: releases, ...cardFields },
          values: { ...k.props, text: k.text },
          actions: ['up', 'down', 'remove'],
        })),
      ]),
    ]),
  ];
}

function editStoryMap(body: string[], edit: PartEdit, map: StoryMap): PartChange | null {
  const steps = map.activities.flatMap((a) => a.steps);
  const stories = steps.flatMap((s) => s.stories);
  const groups = [map.releases, map.activities, ...map.activities.map((a) => a.steps), ...steps.map((s) => s.stories)];
  const siblings = groups.find((group) => group.some((p) => p.id === edit.id));
  const index = siblings?.findIndex((p) => p.id === edit.id) ?? -1;
  const part = siblings?.[index];
  const out = [...body];
  const done = (start: number) => {
    const next = parseStoryMap(out, () => {});
    const all = [
      ...next.releases,
      ...next.activities,
      ...next.activities.flatMap((a) => a.steps.flatMap((s) => [s, ...s.stories])),
    ];
    return all.find((p) => p.start === start);
  };

  if (edit.op === 'add') {
    const activity = map.activities.find((a) => a.id === edit.id);
    const step = steps.find((s) => s.id === edit.id);
    const parent = activity ?? step;
    if (edit.id !== undefined && !parent) {
      return null;
    }
    const first = activity?.steps[0] ?? step?.stories[0];
    const indent = first ? indentOf(body[first.start]) : parent ? indentOf(body[parent.start]) + 2 : 0;
    const at = parent?.end ?? body.length;
    out.splice(at, 0, ' '.repeat(indent) + (activity ? 'New step' : step ? 'New story' : 'activity New activity'));
    return { body: out, id: done(at)?.id };
  }
  if (!part || !siblings) {
    return null;
  }
  const release = map.releases.find((r) => r.id === part.id);
  const updateRelease = (name: string | null) => {
    for (const story of stories) {
      if (story.props.release === release?.text) {
        out[story.start] = rewriteBoardLine(body[story.start], (text, props) => {
          if (name === null) {
            delete props.release;
          } else {
            props.release = name;
          }
          return text;
        });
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
      const lines = out.splice(part.start, part.end - part.start);
      const at = up ? other.start : other.end - lines.length;
      out.splice(at, 0, ...lines);
      return { body: out, id: done(at)?.id };
    }
    case 'set': {
      const { key, value } = edit;
      const text = value?.trim();
      if (key === 'text' && (!text || (release && map.releases.some((r) => r !== release && r.text === text)))) {
        return null;
      }
      if (key === 'release' && value && !map.releases.some((r) => r.text === value)) {
        return null;
      }
      const prefix = release ? 'release ' : siblings === map.activities ? 'activity ' : '';
      out[part.start] = rewriteBoardLine(body[part.start], (label, props) => {
        if (key === 'text') {
          return prefix + text;
        }
        if (value) {
          props[key] = value;
        } else {
          delete props[key];
        }
        return label;
      });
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
  syntax: 'storymap id "Title" {\n  release MVP\n  activity Shop\n    Browse\n      Find a product [release: MVP]\n}',
  guide:
    'declare release rows with `release Name`. Under each `activity Name`, indent steps, then indent stories under each step. Set `[release: Name]` on a story to place it in that release, or omit it for Backlog.',
  options: { cards: ['full', 'compact'] },
  help: { cards: 'full stories, or compact: titles only, no chips or details' },
  parse: (body, _props, warn) => parseStoryMap(body, warn),
  measure: (map, ctx) => (map.activities.length ? geometry(map, ctx) : { w: 0, h: 0 }),
  render: renderStoryMap,
  parts: storyMapParts,
  editPart: editStoryMap,
  adds: 'activity',
};

export const storymap: YuhwaPlugin = { name: 'storymap', panels: [storymapKind] };
