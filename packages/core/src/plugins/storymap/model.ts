import type { Props } from '../../plugin.ts';
import { readCard, setBoardProp, splitBoardLine } from '../board.ts';
import type { Block, Card } from '../board.ts';
import { indentOf } from '../shared.ts';

export interface Heading extends Block {
  id: string;
  text: string;
  tone?: string;
}

/** the kinds of row a story can sit in, named by the prop that puts it there */
export type RowKind = 'release' | 'lane';
export const ROW_KINDS: readonly RowKind[] = ['release', 'lane'];
export const isRowKind = (key: string): key is RowKind => (ROW_KINDS as readonly string[]).includes(key);

export interface Row extends Heading {
  kind: RowKind;
  notes: string[];
}

export interface Step extends Heading {
  indent: number;
  stories: Card[];
}

export interface Activity extends Heading {
  steps: Step[];
}

export interface StoryMap {
  persona?: string;
  goal?: string;
  rows: Row[];
  activities: Activity[];
  ideas: Card[];
}

/** the words that start a statement in a story map's body */
export const STATEMENTS: string[] = ['release', 'lane', 'activity', 'idea'];
export const STATEMENT_RE: RegExp = new RegExp(`^(${STATEMENTS.join('|')})\\s+(.+)$`);

export const allStories = (map: StoryMap): Card[] =>
  map.activities.flatMap((activity) => activity.steps.flatMap((step) => step.stories));

/** the row a story names with `[release: …]` or `[lane: …]`, if it exists */
export function rowOf(map: StoryMap, story: Card): Row | undefined {
  for (const kind of ROW_KINDS) {
    const name = story.props[kind];
    if (name) {
      return map.rows.find((row) => row.kind === kind && row.text === name);
    }
  }
  return undefined;
}

/** `line` placed in `row`: its release or lane prop set, the other one cleared */
export function withRow(line: string, row: Row | undefined): string {
  return ROW_KINDS.reduce((out, kind) => setBoardProp(out, kind, row?.kind === kind ? row.text : null), line);
}

export function parseStoryMap(body: string[], props: Props, warn: (i: number, message: string) => void): StoryMap {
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
