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
import type { PanelEditing, PanelKind, YuhwaPlugin } from '../plugin.ts';
import { editStoryMap, storyMapParts } from './storymap/edit.ts';
import { geometry } from './storymap/geometry.ts';
import { storyMapHandles } from './storymap/handles.ts';
import { parseStoryMap, STATEMENTS } from './storymap/model.ts';
import type { StoryMap } from './storymap/model.ts';
import { renderStoryMap } from './storymap/render.ts';
import { storyMapText } from './storymap/text.ts';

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
};

/** The editor's half of {@link storymapKind}: drag handles and part edits. */
export const storymapEditing: PanelEditing<StoryMap> = {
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
