/**
 * User journey maps as a panel:
 *
 *   journey day "My working day" {
 *     --- Go to work ---
 *     Make tea: 5 by Me
 *     Go upstairs: 3 by Me, Cat
 *     --- Go home [green] ---
 *     Sit down: 5 by Me
 *   }
 *
 * `--- Name [color] ---` opens a section; each task is `label [color]: score
 * by actor, actor`, with a score from 1 to 5 and the actors optional. Tasks run
 * left to right under colored section bands; each score is a face on a 1–5
 * scale, joined by a line, with the task's actors as dots under its label.
 *
 * Draggable parts (`layout { day size by 80 40 }`): `size DX DY` makes the panel
 * larger, and a task (`t1`, `t2`, …) drags up and down to set its score.
 */
import type { PanelHandle, PanelEditing, PanelKind, YuhwaPlugin } from '../plugin.ts';
import { editJourney, journeyParts, setScore } from './journey/edit.ts';
import { LEGENDS } from './chart/common.ts';
import { FACES, type Journey, parseJourney } from './journey/parse.ts';
import { dragScore, geometry, journeyText, renderJourney, scoreY, taskX } from './journey/render.ts';

const JOURNEY_EXAMPLE = `journey day "My working day" {
  --- Go to work ---
  Make tea: 5 by Me
  Go upstairs: 3 by Me
  Do work [#f43f5e]: 1 by Me, Cat
  --- Go home [#10b981] ---
  Go downstairs: 5 by Me
  Sit down: 5 by Me
}`;

export const journeyKind: PanelKind<Journey> = {
  name: 'journey',
  title: 'User journey',
  description: 'Tasks scored from unhappy to happy, by actor, in sections.',
  keywords: [],
  guide:
    'A user journey. `--- Name [color] ---` opens a section; each task under it is `label [color]: score by actor, actor`, a score from 1 (unhappy) to 5 (happy) and optional actors. Tasks run left to right under colored section bands, each score a face on a 1–5 scale joined by a line, with one dot per actor under the label and an actor legend.',
  layoutParts: '`size DX DY` grows the panel; a task id (`t1`, `t2`, …) with `DY` previews a new score',
  syntax: 'journey id "Title" { --- Go to work ---; Make tea: 5 by Me; Go upstairs: 3 by Me, Cat }',
  // the default, bottom, listed first
  options: { legend: ['bottom', ...LEGENDS.filter((place) => place !== 'bottom')], faces: [...FACES] },
  help: {
    legend: 'where the actor legend goes: bottom, right or none',
    faces: 'a face per score, or a plain dot',
  },
  parse: parseJourney,
  example: JOURNEY_EXAMPLE,
  measure(journey, ctx) {
    if (!journey.tasks.length) {
      return { w: 0, h: 0 };
    }
    const geo = geometry(journey, ctx);
    return { w: geo.w, h: geo.h };
  },
  render: renderJourney,
  text: journeyText,
};

/** The editor's half of {@link journeyKind}: drag handles and part edits. */
export const journeyEditing: PanelEditing<Journey> = {
  parts: journeyParts,
  editPart: editJourney,
  adds: 'section',
  handles(journey, box, ctx) {
    if (!journey.tasks.length) {
      return [];
    }
    const geo = geometry(journey, ctx);
    return [
      ...journey.tasks.map((task, index): PanelHandle => ({
        part: task.id,
        x: box.x + taskX(geo, index),
        y: box.y + scoreY(geo, geo.scores[index]),
        axis: 'y',
        title: `score ${task.label}`,
        // a one-axis offset keeps its distance in x
        editPosition: (body, offset) => setScore(body, task, dragScore(task.score, offset.x, geo.step)),
      })),
      {
        part: 'size',
        x: box.x + geo.gutter + geo.colW * journey.tasks.length,
        y: box.y + geo.plotBottom,
        title: 'resize',
      },
    ];
  },
};

export const journey: YuhwaPlugin = {
  name: 'journey',
  description: 'Adds the user journey panel.',
  panels: [journeyKind],
};
