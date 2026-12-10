/** Journey parts for editors, and the edits they write back into the body. */
import type { PanelPart, PartChange, PartEdit } from '../../plugin.ts';
import { isColor, quote } from '../../plugin.ts';
import { freshText, moveBlock, type OutlineNode } from '../mindmap/outline.ts';
import { contentEnd, isComment, moveActions, padOf, splitList } from '../shared.ts';
import { type JTask, type Journey, MAX_SCORE, MIN_SCORE, parseJourney } from './parse.ts';

const noWarn = () => {};

/** the group a task's row sits under in an editor: its section, or `tasks` above the first */
const groupOf = (j: Journey, k: number) => (k < 0 ? 'tasks' : j.sections[k].name);

/** each section with its tasks under it */
export function journeyParts(j: Journey): PanelPart[] {
  const out: PanelPart[] = [];
  let sec = -1;
  // a task moves past the task or section line next to it
  const stops = [...j.tasks.map((t) => t.line), ...j.sections.map((s) => s.line)].sort((a, b) => a - b);
  const stopAt = new Map(stops.map((line, k) => [line, k]));
  const sectionPart = (k: number): PanelPart => ({
    id: j.sections[k].id,
    label: `section: ${j.sections[k].name}`,
    kind: groupOf(j, k),
    tone: j.sections[k].tone,
    fields: { text: 'text' },
    values: { text: j.sections[k].name },
    actions: [...moveActions(k, j.sections.length), 'remove', 'add'],
    adds: 'task',
  });
  for (const t of j.tasks) {
    while (sec < t.section) {
      out.push(sectionPart(++sec));
    }
    out.push({
      id: t.id,
      label: t.label,
      kind: groupOf(j, t.section),
      tone: t.tone,
      fields: { text: 'text', score: 'number', actors: 'text' },
      values: { text: t.label, score: String(t.score), actors: t.actors.join(', ') },
      actions: [...moveActions(stopAt.get(t.line)!, stops.length), 'remove'],
    });
  }
  while (sec < j.sections.length - 1) {
    out.push(sectionPart(++sec));
  }
  return out;
}

/** a label as a task line writes it: quoted when it would not read back plain */
export function labelToken(s: string): string {
  return /[:"[\]]/.test(s) || /^-{3,}/.test(s) || isComment(s) ? quote(s) : s;
}

const actorToken = (s: string) => (/[,"[\]]/.test(s) || s !== s.trim() ? quote(s) : s);

/** a task line from its parts */
export function taskLine(
  indent: string,
  head: string,
  tone: string | undefined,
  score: number,
  actors: string[],
): string {
  const who = actors.length ? ` by ${actors.map(actorToken).join(', ')}` : '';
  return `${indent}${head}${tone ? ` [${tone}]` : ''}: ${score}${who}`;
}

const sectionLine = (indent: string, name: string, tone: string | undefined) =>
  `${indent}--- ${name}${tone ? ` [${tone}]` : ''} ---`;

/** the body with task `t`'s score set; null when it would not read back */
export function setScore(body: string[], t: JTask, score: number): string[] | null {
  return setTask(body, t, { score });
}

/** a task rewritten with some of its fields changed, checked by reading it back */
function setTask(body: string[], t: JTask, change: Partial<Pick<JTask, 'label' | 'score' | 'actors' | 'tone'>>) {
  const line = body[t.line];
  if (line === undefined) {
    return null;
  }
  const next: JTask = { ...t, ...change };
  const head = change.label === undefined ? t.head : labelToken(change.label);
  const out = [...body];
  out[t.line] = taskLine(padOf(line), head, next.tone, next.score, next.actors);
  const back = parseJourney(out, {}, noWarn).tasks.find((x) => x.line === t.line);
  const same =
    back &&
    back.label === next.label &&
    back.score === next.score &&
    back.tone === next.tone &&
    back.actors.join('\n') === next.actors.join('\n');
  return same ? out : null;
}

/** an id for the task or section that sits on `line` after the edit */
function idAt(body: string[], line: number): string | undefined {
  const j = parseJourney(body, {}, noWarn);
  return (j.tasks.find((t) => t.line === line) ?? j.sections.find((s) => s.line === line))?.id;
}

/** a task label no task has yet */
const newTask = (j: Journey) =>
  freshText(
    j.tasks.map((t) => t.label),
    'New task',
  );

/**
 * One edit to the journey body:
 * - `set` on a task: its label, score (1 to 5), actors or colour; on a
 *   section: its name or colour. Every edit is read back and refused when
 *   the line would mean something else.
 * - `up` / `down` move a task past the task or section line next to it, so
 *   it can change sections, and a section with its tasks past the next one.
 * - `remove` drops a task line, or a section's header (its tasks join the
 *   section above).
 * - `add` appends a task to a section, or with no id a new section with one task.
 */
export function editJourney(body: string[], edit: PartEdit, j: Journey): PartChange | null {
  const next = [...body];
  if (edit.op === 'add' && edit.id === undefined) {
    const at = contentEnd(body);
    const indent = j.sections.length ? padOf(body[j.sections[0].line]) : '';
    const name = freshText(
      j.sections.map((s) => s.name),
      'New section',
    );
    // the new task takes the indent the tasks already have
    const taskIndent = j.tasks.length ? padOf(body[j.tasks[j.tasks.length - 1].line]) : indent;
    next.splice(at, 0, sectionLine(indent, name, undefined), `${taskIndent}${newTask(j)}: 3`);
    return { body: next, id: idAt(next, at) };
  }
  const sk = j.sections.findIndex((s) => s.id === edit.id);
  if (sk >= 0) {
    return editSection(body, edit, j, sk);
  }
  const t = j.tasks.find((x) => x.id === edit.id);
  if (!t || body[t.line] === undefined) {
    return null;
  }
  const i = t.line;
  switch (edit.op) {
    case 'remove':
      next.splice(i, 1);
      return { body: next };
    case 'up':
    case 'down': {
      const stops = [...j.tasks.map((x) => x.line), ...j.sections.map((s) => s.line)];
      const to =
        edit.op === 'up'
          ? Math.max(-1, ...stops.filter((x) => x < i))
          : Math.min(Infinity, ...stops.filter((x) => x > i));
      if (to < 0 || to === Infinity) {
        return null;
      }
      const [line] = next.splice(i, 1);
      // next to another task it takes that task's indentation
      const nearTask = j.tasks.some((x) => x.line === to);
      next.splice(to, 0, (nearTask ? padOf(body[to]) : padOf(line)) + line.trimStart());
      return { body: next, id: idAt(next, to) };
    }
    case 'set': {
      const v = edit.value?.trim() ?? '';
      let out: string[] | null;
      switch (edit.key) {
        case 'text':
          out = v ? setTask(body, t, { label: v }) : null;
          break;
        case 'score': {
          const s = Number(v);
          out = v && s >= MIN_SCORE && s <= MAX_SCORE ? setTask(body, t, { score: s }) : null;
          break;
        }
        case 'actors':
          out = setTask(body, t, { actors: splitList(v) });
          break;
        case 'color':
          out = !v || isColor(v) ? setTask(body, t, { tone: v || undefined }) : null;
          break;
        default:
          out = null;
      }
      return out && out[i] !== body[i] ? { body: out, id: t.id } : null;
    }
    default:
      return null;
  }
}

function editSection(body: string[], edit: PartEdit, j: Journey, k: number): PartChange | null {
  const s = j.sections[k];
  const i = s.line;
  const next = [...body];
  switch (edit.op) {
    case 'remove':
      next.splice(i, 1);
      return { body: next };
    case 'add': {
      const mine = j.tasks.filter((t) => t.section === k);
      const last = mine[mine.length - 1];
      const at = last ? last.line + 1 : i + 1;
      const indent = last ? padOf(body[last.line]) : `${padOf(body[i])}  `;
      next.splice(at, 0, `${indent}${newTask(j)}: 3`);
      return { body: next, id: idAt(next, at) };
    }
    case 'up':
    case 'down': {
      // a section is an outline node with its tasks under it
      const nodes = j.sections.map((x): OutlineNode => ({ line: x.line, children: [] }));
      for (const t of j.tasks) {
        nodes[t.section]?.children.push({ line: t.line, children: [] });
      }
      const moved = moveBlock(body, nodes, nodes[k], edit.op === 'up');
      return moved && { body: moved.body, id: idAt(moved.body, moved.line) };
    }
    case 'set': {
      const v = edit.value?.trim() ?? '';
      let name = s.name;
      let tone = s.tone;
      if (edit.key === 'text' && v) {
        name = v;
      } else if (edit.key === 'color' && (!v || isColor(v))) {
        tone = v || undefined;
      } else {
        return null;
      }
      next[i] = sectionLine(padOf(body[i]), name, tone);
      const back = parseJourney(next, {}, noWarn).sections.find((x) => x.line === i);
      if (!back || back.name !== name || back.tone !== tone || next[i] === body[i]) {
        return null;
      }
      return { body: next, id: s.id };
    }
    default:
      return null;
  }
}
