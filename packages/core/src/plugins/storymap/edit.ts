import type { PanelPart, PartChange, PartEdit } from '../../plugin.ts';
import { cardFields, childIndent, moveBlock, rewriteBoardLine, setBoardProp } from '../board.ts';
import type { Card } from '../board.ts';
import { moveActions } from '../shared.ts';
import { allStories, isRowKind, parseStoryMap, withRow } from './model.ts';
import type { Heading, RowKind, StoryMap } from './model.ts';

export function storyMapParts(map: StoryMap): PanelPart[] {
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

export function editStoryMap(body: string[], edit: PartEdit, map: StoryMap): PartChange | null {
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
