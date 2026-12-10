/** Journey body: section lines and the scored tasks under them. */
import type { Props } from '../../plugin.ts';
import { onlyColor, splitTrailingProps, unquote } from '../../plugin.ts';
import { LEGENDS, type LegendPlace } from '../chart/common.ts';
import { colorOf, isComment, pick, splitList } from '../shared.ts';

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
export const clampScore = (s: number): number => Math.min(MAX_SCORE, Math.max(MIN_SCORE, s));

export const SECTION_RE: RegExp = /^-{3,}\s*(.*?)\s*-{3,}$/;
const LABEL = String.raw`"(?:[^"\\]|\\.)*"|[^:"]+?`;
/** a task line: label, an optional `[props]` group, then `: score` and `by actors` */
export const TASK_RE: RegExp = new RegExp(
  String.raw`^(${LABEL})\s*(?:\[([^\]]*)\])?\s*:\s*(.*?)(?:\s+by\s+(.*?))?\s*$`,
);

export function parseJourney(body: string[], props: Props, warn: (i: number, msg: string) => void): Journey {
  const sections: JSection[] = [];
  const tasks: JTask[] = [];
  const actors: string[] = [];
  const seen = new Set<string>();
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return;
    }
    const sec = line.match(SECTION_RE);
    if (sec) {
      const [name, tail] = splitTrailingProps((sec[1] ?? '').trim(), onlyColor);
      if (!name) {
        return warn(i, 'journey: a section needs a name, as in `--- Go to work ---`');
      }
      sections.push({ id: `s${sections.length + 1}`, name: unquote(name), tone: tail.color, line: i });
      return;
    }
    if (/^(title|acc(Title|Descr))\b/i.test(line) && !line.includes(':')) {
      return warn(i, 'journey: write the title in the panel header');
    }
    const [core, tail] = splitTrailingProps(line, onlyColor);
    const m = core.match(TASK_RE);
    if (!m) {
      return warn(i, `journey: cannot read "${line}" (expected "task: score by actor, actor" or "--- Section ---")`);
    }
    const label = unquote(m[1].trim());
    let score = m[3] === '' ? NaN : Number(m[3]);
    if (!Number.isFinite(score)) {
      return warn(i, `journey: "${label}" needs a score from ${MIN_SCORE} to ${MAX_SCORE}`);
    }
    if (score < MIN_SCORE || score > MAX_SCORE) {
      warn(i, `journey: score ${m[3]} is outside ${MIN_SCORE}–${MAX_SCORE}`);
      score = clampScore(score);
    }
    const who = splitList(m[4] ?? '');
    for (const a of who) {
      if (!seen.has(a)) {
        seen.add(a);
        actors.push(a);
      }
    }
    tasks.push({
      id: `t${tasks.length + 1}`,
      label,
      head: m[1].trim(),
      score,
      actors: who,
      tone: tail.color ?? (m[2] === undefined ? undefined : colorOf(m[2])),
      section: sections.length - 1,
      line: i,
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
