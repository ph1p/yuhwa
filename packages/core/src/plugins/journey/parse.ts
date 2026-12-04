/** Journey body: section lines and the scored tasks under them. */
import type { Props } from '../../plugin.ts';
import { onlyColor, splitTrailingProps, unquote } from '../../plugin.ts';
import { isComment, pick } from '../shared.ts';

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

export const LEGENDS = ['bottom', 'right', 'none'] as const;
export const FACES = ['show', 'hide'] as const;

export interface Journey {
  sections: JSection[];
  tasks: JTask[];
  /** every actor, in order of first appearance */
  actors: string[];
  legend: (typeof LEGENDS)[number];
  faces: boolean;
}

export const MIN_SCORE = 1;
export const MAX_SCORE = 5;

export const SECTION_RE: RegExp = /^section(?:\s+(.*))?$/i;
const LABEL = String.raw`"(?:[^"\\]|\\.)*"|[^:"]+?`;
/** a task line: label, an optional `[props]` group, then `: score` and `: actors` */
export const TASK_RE: RegExp = new RegExp(
  String.raw`^(${LABEL})\s*(?:\[([^\]]*)\])?\s*:\s*([^:]*?)\s*(?::\s*(.*?))?\s*$`,
);

/** the colour in a `[teal]` or `[color: teal]` group */
function colorOf(s: string | undefined): string | undefined {
  return s === undefined ? undefined : splitTrailingProps(`x [${s}]`, onlyColor)[1].color;
}

/** `Me, "Cat, the", Dog` as a list */
export function splitActors(s: string | undefined): string[] {
  if (!s?.trim()) {
    return [];
  }
  return [...s.matchAll(/\s*("(?:[^"\\]|\\.)*"|[^,]+)\s*(?:,|$)/g)].map((m) => unquote(m[1].trim())).filter(Boolean);
}

export function parseJourney(body: string[], props: Props, warn: (i: number, msg: string) => void): Journey {
  const sections: JSection[] = [];
  const tasks: JTask[] = [];
  const actors: string[] = [];
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return;
    }
    const sec = line.match(SECTION_RE);
    if (sec) {
      const [name, tail] = splitTrailingProps((sec[1] ?? '').trim(), onlyColor);
      if (!name) {
        return warn(i, 'journey: a section needs a name, as in `section Go to work`');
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
      return warn(i, `journey: cannot read "${line}" (expected "task: score: actor, actor" or "section Name")`);
    }
    const label = unquote(m[1].trim());
    let score = m[3] === '' ? NaN : Number(m[3]);
    if (!Number.isFinite(score)) {
      return warn(i, `journey: "${label}" needs a score from ${MIN_SCORE} to ${MAX_SCORE}`);
    }
    if (score < MIN_SCORE || score > MAX_SCORE) {
      warn(i, `journey: score ${m[3]} is outside ${MIN_SCORE}–${MAX_SCORE}`);
      score = Math.min(MAX_SCORE, Math.max(MIN_SCORE, score));
    }
    const who = splitActors(m[4]);
    for (const a of who) {
      if (!actors.includes(a)) {
        actors.push(a);
      }
    }
    tasks.push({
      id: `t${tasks.length + 1}`,
      label,
      head: m[1].trim(),
      score,
      actors: who,
      tone: tail.color ?? colorOf(m[2]),
      section: sections.length - 1,
      line: i,
    });
  });
  return {
    sections,
    tasks,
    actors,
    legend: pick(props.legend, LEGENDS),
    faces: pick(props.faces, FACES) === 'show',
  };
}
