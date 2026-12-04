/**
 * Mermaid journey to a yuhwa `journey` panel. The panel reads the same
 * sections and `task: score: actors` lines, so the body carries over; tasks
 * are indented under their section, and scores outside 1–5 are clamped.
 */
import { type Converter, oneLine, panel, panelId, q } from '../util.ts';
import { readStatements, SECTION_RE, type TitleState } from './common.ts';

const TASK_RE = /^(.+?)\s*:\s*(-?\d+(?:\.\d+)?)\s*(?::\s*(.*))?$/;

/** a label or actor, quoted when it would not read back as written */
const token = (s: string, more: RegExp): string => (/[[\]:"]/.test(s) || more.test(s) ? q(s) : s);

export const journey: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const body: string[] = [];
  let indent = '';
  readStatements(lines, ctx, state, (l) => {
    const section = l.text.match(SECTION_RE);
    if (section) {
      const name = oneLine(section[1]);
      if (name) {
        body.push(`section ${name}`);
        indent = '  ';
      }
      return true;
    }
    const m = l.text.match(TASK_RE);
    if (!m) {
      return false;
    }
    const [, task, raw, who] = m;
    let score = Number(raw);
    if (score < 1 || score > 5) {
      score = Math.min(5, Math.max(1, score));
      ctx.warn(l.line, `score ${raw} of "${oneLine(task)}" was clamped to ${score}`);
    }
    const actors = (who ?? '')
      .split(',')
      .map((a) => oneLine(a))
      .filter(Boolean)
      .map((a) => token(a, /,/));
    const label = token(oneLine(task), /^section\b/i);
    body.push(`${indent}${label}: ${score}${actors.length ? `: ${actors.join(', ')}` : ''}`);
    return true;
  });
  return panel('journey', panelId(state.title, 'journey'), state.title, [], body);
};
