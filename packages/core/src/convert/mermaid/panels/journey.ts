/**
 * Mermaid journey to a yuhwa `journey` panel: `section Name` becomes
 * `--- Name ---`, `task: score: actors` becomes `task: score by actors`, and
 * scores outside 1–5 are clamped.
 */
import { labelToken, taskLine } from '../../../plugins/journey/edit.ts';
import { clampScore } from '../../../plugins/journey/parse.ts';
import { type Converter, oneLine, panel, panelId } from '../util.ts';
import { readStatements, SECTION_RE, type TitleState } from './common.ts';

const TASK_RE = /^(.+?)\s*:\s*(-?\d+(?:\.\d+)?)\s*(?::\s*(.*))?$/;

export const journey: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const body: string[] = [];
  readStatements(lines, ctx, state, (statement) => {
    const section = statement.text.match(SECTION_RE);
    if (section) {
      const name = oneLine(section[1]);
      if (name) {
        body.push(`--- ${name} ---`);
      }
      return true;
    }
    const match = statement.text.match(TASK_RE);
    if (!match) {
      return false;
    }
    const [, task, raw, who] = match;
    const score = clampScore(Number(raw));
    if (score !== Number(raw)) {
      ctx.warn(statement.line, `score ${raw} of "${oneLine(task)}" was clamped to ${score}`);
    }
    const actors = (who ?? '')
      .split(',')
      .map((actor) => oneLine(actor))
      .filter(Boolean);
    body.push(taskLine('', labelToken(oneLine(task)), undefined, score, actors));
    return true;
  });
  return panel('journey', panelId(state.title, 'journey'), state.title, [], body);
};
