/** Journey body: section lines and the scored tasks under them. */
import type { Props } from '../../plugin.ts';
import { onlyColor, splitTrailingProps, unquote, words, wordsWithout } from '../../plugin.ts';
import { LEGENDS, type LegendPlace } from '../chart/common.ts';
import { colorOf, isComment, pick, sectionParts, splitList } from '../shared.ts';

export interface JSection {
  id: string;
  name: string;
  tone?: string;
  line: number;
}

export interface JTask {
  id: string;
  label: string;
  /** the label as written, quotes included */
  head: string;
  /** 1 to 5 */
  score: number;
  actors: string[];
  tone?: string;
  /** the section it sits in, -1 above the first section line */
  section: number;
  line: number;
}

export const FACES = ['show', 'hide'] as const;

export interface Journey {
  sections: JSection[];
  tasks: JTask[];
  /** every actor, in order of first appearance */
  actors: string[];
  legend: LegendPlace;
  faces: boolean;
}

export const MIN_SCORE = 1;
export const MAX_SCORE = 5;

/** a score kept inside 1 to 5 */
export const clampScore = (score: number): number => Math.min(MAX_SCORE, Math.max(MIN_SCORE, score));

const LABEL = String.raw`"(?:[^"\\]|\\.)*"|${wordsWithout(':"')}`;
/** a task line: label, an optional `[props]` group, then `: score` and `by actors` */
export const TASK_RE: RegExp = new RegExp(
  String.raw`^(${LABEL})(?:\s*\[([^\]]*)\])?\s*:\s*((?:${words()})??)(?:\s+by\s+((?:${words()})??))?\s*$`,
);

export function parseJourney(body: string[], props: Props, warn: (line: number, msg: string) => void): Journey {
  const sections: JSection[] = [];
  const tasks: JTask[] = [];
  const actors: string[] = [];
  const seen = new Set<string>();
  body.forEach((raw, lineIndex) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return;
    }
    const section = sectionParts(line)?.name;
    if (section !== undefined) {
      const [name, tail] = splitTrailingProps(section, onlyColor);
      if (!name) {
        return warn(lineIndex, 'journey: a section needs a name, as in `--- Go to work ---`');
      }
      sections.push({ id: `s${sections.length + 1}`, name: unquote(name), tone: tail.color, line: lineIndex });
      return;
    }
    if (/^(title|acc(Title|Descr))\b/i.test(line) && !line.includes(':')) {
      return warn(lineIndex, 'journey: write the title in the panel header');
    }
    const [core, tail] = splitTrailingProps(line, onlyColor);
    const match = core.match(TASK_RE);
    if (!match) {
      return warn(
        lineIndex,
        `journey: cannot read "${line}" (expected "task: score by actor, actor" or "--- Section ---")`,
      );
    }
    const label = unquote(match[1].trim());
    let score = match[3] === '' ? NaN : Number(match[3]);
    if (!Number.isFinite(score)) {
      return warn(lineIndex, `journey: "${label}" needs a score from ${MIN_SCORE} to ${MAX_SCORE}`);
    }
    if (score < MIN_SCORE || score > MAX_SCORE) {
      warn(lineIndex, `journey: score ${match[3]} is outside ${MIN_SCORE}–${MAX_SCORE}`);
      score = clampScore(score);
    }
    const who = splitList(match[4] ?? '');
    for (const actor of who) {
      if (!seen.has(actor)) {
        seen.add(actor);
        actors.push(actor);
      }
    }
    tasks.push({
      id: `t${tasks.length + 1}`,
      label,
      head: match[1].trim(),
      score,
      actors: who,
      tone: tail.color ?? (match[2] === undefined ? undefined : colorOf(match[2])),
      section: sections.length - 1,
      line: lineIndex,
    });
  });
  return {
    sections,
    tasks,
    actors,
    legend: pick(props.legend, LEGENDS, 'bottom'),
    faces: pick(props.faces, FACES) === 'show',
  };
}
