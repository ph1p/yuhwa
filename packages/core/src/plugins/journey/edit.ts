/** Journey parts for editors, and the edits they write back into the body. */
import type { PanelPart, PartChange, PartEdit } from '../../plugin.ts';
import { isColor, quote } from '../../plugin.ts';
import { freshText, moveBlock, type OutlineNode } from '../mindmap/outline.ts';
import { contentEnd, isComment, moveActions, padOf, splitList } from '../shared.ts';
import { type JTask, type Journey, MAX_SCORE, MIN_SCORE, parseJourney } from './parse.ts';

const noWarn = () => {};

/** the group a task's row sits under in an editor: its section, or `tasks` above the first */
const groupOf = (journey: Journey, section: number) => (section < 0 ? 'tasks' : journey.sections[section].name);

/** each section with its tasks under it */
export function journeyParts(journey: Journey): PanelPart[] {
  const out: PanelPart[] = [];
  let section = -1;
  // a task moves past the task or section line next to it
  const stops = [...journey.tasks.map((task) => task.line), ...journey.sections.map((sec) => sec.line)].sort(
    (a, b) => a - b,
  );
  const stopAt = new Map(stops.map((line, index) => [line, index]));
  const sectionPart = (index: number): PanelPart => ({
    id: journey.sections[index].id,
    label: `section: ${journey.sections[index].name}`,
    kind: groupOf(journey, index),
    tone: journey.sections[index].tone,
    fields: { text: 'text' },
    values: { text: journey.sections[index].name },
    actions: [...moveActions(index, journey.sections.length), 'remove', 'add'],
    adds: 'task',
  });
  for (const task of journey.tasks) {
    while (section < task.section) {
      out.push(sectionPart(++section));
    }
    out.push({
      id: task.id,
      label: task.label,
      kind: groupOf(journey, task.section),
      tone: task.tone,
      fields: { text: 'text', score: 'number', actors: 'text' },
      values: { text: task.label, score: String(task.score), actors: task.actors.join(', ') },
      actions: [...moveActions(stopAt.get(task.line)!, stops.length), 'remove'],
    });
  }
  while (section < journey.sections.length - 1) {
    out.push(sectionPart(++section));
  }
  return out;
}

/** a label as a task line writes it: quoted when it would not read back plain */
export function labelToken(label: string): string {
  return /[:"[\]]/.test(label) || /^-{3,}/.test(label) || isComment(label) ? quote(label) : label;
}

const actorToken = (actor: string) => (/[,"[\]]/.test(actor) || actor !== actor.trim() ? quote(actor) : actor);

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

/** the body with `task`'s score set; null when it would not read back */
export function setScore(body: string[], task: JTask, score: number): string[] | null {
  return setTask(body, task, { score });
}

/** a task rewritten with some of its fields changed, checked by reading it back */
function setTask(body: string[], task: JTask, change: Partial<Pick<JTask, 'label' | 'score' | 'actors' | 'tone'>>) {
  const line = body[task.line];
  if (line === undefined) {
    return null;
  }
  const next: JTask = { ...task, ...change };
  const head = change.label === undefined ? task.head : labelToken(change.label);
  const out = [...body];
  out[task.line] = taskLine(padOf(line), head, next.tone, next.score, next.actors);
  const back = parseJourney(out, {}, noWarn).tasks.find((other) => other.line === task.line);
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
  const journey = parseJourney(body, {}, noWarn);
  return (journey.tasks.find((task) => task.line === line) ?? journey.sections.find((sec) => sec.line === line))?.id;
}

/** a task label no task has yet */
const newTask = (journey: Journey) =>
  freshText(
    journey.tasks.map((task) => task.label),
    'New task',
  );

/**
 * One edit to the journey body:
 * - `set` on a task: its label, score (1 to 5), actors or color; on a
 *   section: its name or color. Every edit is read back and refused when
 *   the line would mean something else.
 * - `up` / `down` move a task past the task or section line next to it, so
 *   it can change sections, and a section with its tasks past the next one.
 * - `remove` drops a task line, or a section's header (its tasks join the
 *   section above).
 * - `add` appends a task to a section, or with no id a new section with one task.
 */
export function editJourney(body: string[], edit: PartEdit, journey: Journey): PartChange | null {
  const next = [...body];
  if (edit.op === 'add' && edit.id === undefined) {
    const at = contentEnd(body);
    const indent = journey.sections.length ? padOf(body[journey.sections[0].line]) : '';
    const name = freshText(
      journey.sections.map((sec) => sec.name),
      'New section',
    );
    // the new task takes the indent the tasks already have
    const taskIndent = journey.tasks.length ? padOf(body[journey.tasks[journey.tasks.length - 1].line]) : indent;
    next.splice(at, 0, sectionLine(indent, name, undefined), `${taskIndent}${newTask(journey)}: 3`);
    return { body: next, id: idAt(next, at) };
  }
  const sectionIndex = journey.sections.findIndex((sec) => sec.id === edit.id);
  if (sectionIndex >= 0) {
    return editSection(body, edit, journey, sectionIndex);
  }
  const task = journey.tasks.find((other) => other.id === edit.id);
  if (!task || body[task.line] === undefined) {
    return null;
  }
  const lineIndex = task.line;
  switch (edit.op) {
    case 'remove':
      next.splice(lineIndex, 1);
      return { body: next };
    case 'up':
    case 'down': {
      const stops = [...journey.tasks.map((other) => other.line), ...journey.sections.map((sec) => sec.line)];
      const to =
        edit.op === 'up'
          ? Math.max(-1, ...stops.filter((stop) => stop < lineIndex))
          : Math.min(Infinity, ...stops.filter((stop) => stop > lineIndex));
      if (to < 0 || to === Infinity) {
        return null;
      }
      const [line] = next.splice(lineIndex, 1);
      // next to another task it takes that task's indentation
      const nearTask = journey.tasks.some((other) => other.line === to);
      next.splice(to, 0, (nearTask ? padOf(body[to]) : padOf(line)) + line.trimStart());
      return { body: next, id: idAt(next, to) };
    }
    case 'set': {
      const value = edit.value?.trim() ?? '';
      let out: string[] | null;
      switch (edit.key) {
        case 'text':
          out = value ? setTask(body, task, { label: value }) : null;
          break;
        case 'score': {
          const score = Number(value);
          out = value && score >= MIN_SCORE && score <= MAX_SCORE ? setTask(body, task, { score }) : null;
          break;
        }
        case 'actors':
          out = setTask(body, task, { actors: splitList(value) });
          break;
        case 'color':
          out = !value || isColor(value) ? setTask(body, task, { tone: value || undefined }) : null;
          break;
        default:
          out = null;
      }
      return out && out[lineIndex] !== body[lineIndex] ? { body: out, id: task.id } : null;
    }
    default:
      return null;
  }
}

function editSection(body: string[], edit: PartEdit, journey: Journey, index: number): PartChange | null {
  const section = journey.sections[index];
  const lineIndex = section.line;
  const next = [...body];
  switch (edit.op) {
    case 'remove':
      next.splice(lineIndex, 1);
      return { body: next };
    case 'add': {
      const mine = journey.tasks.filter((task) => task.section === index);
      const last = mine[mine.length - 1];
      const at = last ? last.line + 1 : lineIndex + 1;
      const indent = last ? padOf(body[last.line]) : `${padOf(body[lineIndex])}  `;
      next.splice(at, 0, `${indent}${newTask(journey)}: 3`);
      return { body: next, id: idAt(next, at) };
    }
    case 'up':
    case 'down': {
      // a section is an outline node with its tasks under it
      const nodes = journey.sections.map((sec): OutlineNode => ({ line: sec.line, children: [] }));
      for (const task of journey.tasks) {
        nodes[task.section]?.children.push({ line: task.line, children: [] });
      }
      const moved = moveBlock(body, nodes, nodes[index], edit.op === 'up');
      return moved && { body: moved.body, id: idAt(moved.body, moved.line) };
    }
    case 'set': {
      const value = edit.value?.trim() ?? '';
      let name = section.name;
      let tone = section.tone;
      if (edit.key === 'text' && value) {
        name = value;
      } else if (edit.key === 'color' && (!value || isColor(value))) {
        tone = value || undefined;
      } else {
        return null;
      }
      next[lineIndex] = sectionLine(padOf(body[lineIndex]), name, tone);
      const back = parseJourney(next, {}, noWarn).sections.find((sec) => sec.line === lineIndex);
      if (!back || back.name !== name || back.tone !== tone || next[lineIndex] === body[lineIndex]) {
        return null;
      }
      return { body: next, id: section.id };
    }
    default:
      return null;
  }
}
