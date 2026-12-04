/**
 * User journey maps as a panel, in the Mermaid journey syntax:
 *
 *   journey day "My working day" {
 *     section Go to work
 *       Make tea: 5: Me
 *       Go upstairs: 3: Me, Cat
 *     section Go home [green]
 *       Sit down: 5: Me
 *   }
 *
 * `section Name [color]` opens a section; each task is `label [color]: score:
 * actor, actor`, with a score from 1 to 5 and the actors optional. Tasks run
 * left to right under coloured section bands; each score is a face on a 1–5
 * scale, joined by a line, with the task's actors as dots under its label.
 *
 * Draggable parts (`layout { day:size 80 40 }`): `size DX DY` makes the panel
 * larger, and a task (`t1`, `t2`, …) drags up and down to set its score.
 */
import type { PanelHandle, PanelKind, YuhwaPlugin } from '../plugin.ts';
import { editJourney, journeyParts, setScore } from './journey/edit.ts';
import { LEGENDS } from './chart/common.ts';
import { FACES, type Journey, parseJourney } from './journey/parse.ts';
import { dragScore, geometry, journeyText, renderJourney, scoreY, taskX } from './journey/render.ts';

export const journeyKind: PanelKind<Journey> = {
  name: 'journey',
  guide:
    'A user journey in the Mermaid journey syntax. `section Name [color]` opens a section; each task under it is `label [color]: score: actor, actor`, a score from 1 (unhappy) to 5 (happy) and optional actors. Tasks run left to right under coloured section bands, each score a face on a 1–5 scale joined by a line, with one dot per actor under the label and an actor legend.',
  layoutParts: '`size DX DY` grows the panel; a task id (`t1`, `t2`, …) with `DY` previews a new score',
  syntax: 'journey id "Title" { section Go to work; Make tea: 5: Me; Go upstairs: 3: Me, Cat }',
  // the default, bottom, listed first
  options: { legend: ['bottom', ...LEGENDS.filter((l) => l !== 'bottom')], faces: [...FACES] },
  help: {
    legend: 'where the actor legend goes: bottom, right or none',
    faces: 'a face per score, or a plain dot',
  },
  parse: parseJourney,
  measure(j, ctx) {
    if (!j.tasks.length) {
      return { w: 0, h: 0 };
    }
    const g = geometry(j, ctx);
    return { w: g.w, h: g.h };
  },
  render: renderJourney,
  text: journeyText,
  parts: journeyParts,
  editPart: editJourney,
  adds: 'section',
  handles(j, box, ctx) {
    if (!j.tasks.length) {
      return [];
    }
    const g = geometry(j, ctx);
    return [
      ...j.tasks.map((t, k): PanelHandle => ({
        part: t.id,
        x: box.x + taskX(g, k),
        y: box.y + scoreY(g, g.scores[k]),
        axis: 'y',
        title: `score ${t.label}`,
        // a one-axis offset keeps its distance in x
        editPosition: (body, offset) => setScore(body, t, dragScore(t.score, offset.x, g.step)),
      })),
      { part: 'size', x: box.x + g.gutter + g.colW * j.tasks.length, y: box.y + g.plotBottom, title: 'resize' },
    ];
  },
};

export const journey: YuhwaPlugin = {
  name: 'journey',
  panels: [journeyKind],
};
