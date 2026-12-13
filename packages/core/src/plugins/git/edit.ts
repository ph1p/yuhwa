/** Git graph edits: the parts an editor lists and the body changes it asks for. */
import type { PanelPart, PartChange, PartEdit, Props } from '../../plugin.ts';
import { serializeProps, splitTrailingProps, unquote } from '../../plugin.ts';
import {
  BRANCH_RE,
  CHECKOUT_RE,
  COMMIT_RE,
  MERGE_RE,
  NAME,
  PICK_RE,
  TAG_RE,
  TYPES,
  commitParts,
  gitText,
  parseGit,
  readProps,
  type Branch,
  type Commit,
  type Graph,
} from './parse.ts';
import { padOf, replaceGroups, withIndices } from '../shared.ts';

type PartAction = NonNullable<PanelPart['actions']>[number];

const BRANCH_D = withIndices(BRANCH_RE);
const CHECKOUT_D = withIndices(CHECKOUT_RE);
const MERGE_D = withIndices(MERGE_RE);
const PICK_D = withIndices(PICK_RE);
const COMMIT_D = withIndices(COMMIT_RE);
const NAME_RE = new RegExp(`^${NAME}$`, 'u');
/** an id or tag: one word that reads back from `[id: …]` and from `cherry-pick …` */
const TOKEN_RE = /^[^\s,;[\]"'()]+$/;

/** how each command writes its message and props: the regex, the message group, the props group */
const SHAPES = {
  commit: { re: COMMIT_D, msg: 1, props: 2 },
  merge: { re: MERGE_D, msg: 2, props: 3 },
  pick: { re: PICK_D, msg: 2, props: 3 },
} as const;

/** the graph `body` reads as, and how many warnings it gives */
function reread(body: string[], props: Props) {
  let warnings = 0;
  const graph = parseGit(body, props, () => warnings++);
  return { graph, warnings };
}

/** the graph's shape without names, messages or styles */
const shape = (graph: Graph) =>
  JSON.stringify([
    graph.commits.map((commit) => [commit.lane, commit.parents, commit.merge, commit.pick ?? -1]),
    graph.branches.map((branch) => [branch.lane, branch.head]),
  ]);

/** a line with its trailing `[props]` changed by `fn` */
function withProps(line: string, fn: (props: Props) => void) {
  const [rest, props] = splitTrailingProps(line);
  fn(props);
  const serialized = serializeProps(props);
  return serialized ? `${rest.trimEnd()} [${serialized}]` : rest.trimEnd();
}

/** what a commit's line writes: its message (not the default) and props */
function written(body: string[], commit: Commit) {
  const { re, msg, props } = SHAPES[commit.cmd];
  const match = (body[commit.at] ?? '').trim().match(re);
  return { msg: unquote(match?.[msg] ?? ''), props: readProps(match?.[props]) };
}

/** the line with its message set, or dropped when `value` is null */
function withMessage(line: string, commit: Commit, value: string | null) {
  const { re, msg } = SHAPES[commit.cmd];
  const trimmed = line.trim();
  const match = trimmed.match(re);
  if (!match?.indices) {
    return null;
  }
  const head = commit.cmd === 'commit' ? 'commit'.length : match.indices[1]![1];
  const span = match.indices[msg];
  const has = span && span[1] > span[0];
  if (!has) {
    return value === null ? null : `${padOf(line)}${trimmed.slice(0, head)} ${gitText(value)}${trimmed.slice(head)}`;
  }
  return value === null
    ? padOf(line) + trimmed.slice(0, head) + trimmed.slice(span[1])
    : padOf(line) + trimmed.slice(0, span[0]) + gitText(value) + trimmed.slice(span[1]);
}

/** a commit's lines: its own and the `tag` lines right after it */
function blockOf(body: string[], commit: Commit) {
  let end = commit.at + 1;
  for (let lineIndex = commit.at + 1; lineIndex < body.length; lineIndex++) {
    const trimmed = body[lineIndex].trim();
    if (!trimmed) {
      continue;
    }
    if (!TAG_RE.test(trimmed)) {
      break;
    }
    end = lineIndex + 1;
  }
  return { start: commit.at, end };
}

/** every `from`, `merge` and `cherry-pick` naming `from` renamed to `to` */
function renameRefs(body: string[], from: string, to: string) {
  return body.map((line) => {
    const trimmed = line.trim();
    const branch = trimmed.match(BRANCH_D);
    if (branch) {
      return branch[2] === from ? (replaceGroups(line, BRANCH_D, { 2: to }) ?? line) : line;
    }
    for (const re of [MERGE_D, PICK_D]) {
      const match = trimmed.match(re);
      if (match) {
        return match[1] === from ? (replaceGroups(line, re, { 1: to }) ?? line) : line;
      }
    }
    return line;
  });
}

/** every line naming branch `from` (its own, checkouts, merges, `from`, picks) renamed to `to` */
function renameBranch(body: string[], from: string, to: string) {
  return body.map((line) => {
    const trimmed = line.trim();
    let match: RegExpMatchArray | null;
    if ((match = trimmed.match(BRANCH_D))) {
      const subs: Record<number, string> = {};
      if (match[1] === from) {
        subs[1] = to;
      }
      if (match[2] === from) {
        subs[2] = to;
      }
      return replaceGroups(line, BRANCH_D, subs) ?? line;
    }
    for (const re of [CHECKOUT_D, MERGE_D, PICK_D]) {
      if ((match = trimmed.match(re))) {
        return match[1] === from ? (replaceGroups(line, re, { 1: to }) ?? line) : line;
      }
    }
    return line;
  });
}

/** the change when `next` reads back without new warnings (and keeps the graph's shape when `same`) */
function checked(
  body: string[],
  next: string[],
  graph: Graph,
  props: Props,
  same: boolean,
  id: (graph: Graph) => string | undefined,
): PartChange | null {
  const before = reread(body, props);
  const after = reread(next, props);
  if (after.warnings > before.warnings || (same && shape(after.graph) !== shape(graph))) {
    return null;
  }
  return { body: next, id: id(after.graph) };
}

const NEW_COMMIT = 'commit New commit';

function editCommit(body: string[], edit: PartEdit, graph: Graph, props: Props, index: number) {
  const commit = graph.commits[index];
  const line = body[commit.at];
  if (line === undefined) {
    return null;
  }
  const idAt = (target: number) => (result: Graph) => commitParts(result)[target];
  const block = blockOf(body, commit);
  if (edit.op === 'remove') {
    return checked(
      body,
      [...body.slice(0, block.start), ...body.slice(block.end)],
      graph,
      props,
      false,
      () => undefined,
    );
  }
  if (edit.op === 'up' || edit.op === 'down') {
    // only past a neighbour on the same branch, with nothing but blanks between
    const target = edit.op === 'up' ? index - 1 : index + 1;
    const neighbour = graph.commits[target];
    if (!neighbour || neighbour.lane !== commit.lane || neighbour.pick === index || commit.pick === target) {
      return null;
    }
    const other = blockOf(body, neighbour);
    const [first, second] = target < index ? [other, block] : [block, other];
    if (body.slice(first.end, second.start).some((bodyLine) => bodyLine.trim())) {
      return null;
    }
    const next = [
      ...body.slice(0, first.start),
      ...body.slice(second.start, second.end),
      ...body.slice(first.end, second.start),
      ...body.slice(first.start, first.end),
      ...body.slice(second.end),
    ];
    return checked(body, next, graph, props, false, idAt(target));
  }
  if (edit.op !== 'set') {
    return null;
  }
  const value = edit.value?.trim() || null;
  let out: string | null = null;
  let next: string[] | null = null;
  switch (edit.key) {
    case 'text':
      out = withMessage(line, commit, value);
      break;
    case 'color':
      out = withProps(line, (lineProps) => (value ? (lineProps.color = value) : delete lineProps.color));
      break;
    case 'type':
      if (value !== null && !(TYPES as string[]).includes(value)) {
        return null;
      }
      out = withProps(line, (lineProps) => {
        for (const key of [...TYPES, 'type']) {
          delete lineProps[key];
        }
        if (value && value !== 'normal') {
          lineProps[value] = 'true';
        }
      });
      break;
    case 'id':
    case 'tag': {
      if (value !== null && !TOKEN_RE.test(value)) {
        return null;
      }
      const old = written(body, commit).props[edit.key];
      out = withProps(line, (lineProps) => (value ? (lineProps[edit.key] = value) : delete lineProps[edit.key]));
      next = body.map((bodyLine, lineIndex) => (lineIndex === commit.at ? out! : bodyLine));
      // a ref to the old name follows it, unless a branch has that name
      if (old && value && !graph.branches.some((branch) => branch.name === old)) {
        next = renameRefs(next, old, value);
      }
      break;
    }
    default:
      return null;
  }
  if (out === null || out === line) {
    return null;
  }
  return checked(
    body,
    next ?? body.map((bodyLine, lineIndex) => (lineIndex === commit.at ? out! : bodyLine)),
    graph,
    props,
    true,
    idAt(index),
  );
}

function editBranch(body: string[], edit: PartEdit, graph: Graph, props: Props, branch: Branch) {
  const at = branch.at!;
  const line = body[at];
  if (line === undefined) {
    return null;
  }
  const branchCommits = graph.commits.filter((commit) => commit.lane === branch.lane);
  if (edit.op === 'remove') {
    // only a branch nothing was committed on
    return branchCommits.length
      ? null
      : checked(
          body,
          body.filter((_line, lineIndex) => lineIndex !== at),
          graph,
          props,
          false,
          () => undefined,
        );
  }
  if (edit.op === 'add') {
    // a commit at the branch tip, after its last commit and that commit's tags
    const last = branchCommits[branchCommits.length - 1];
    const insertAt = last ? blockOf(body, last).end : at + 1;
    const next = [...body.slice(0, insertAt), padOf(body[last?.at ?? at]) + NEW_COMMIT, ...body.slice(insertAt)];
    return checked(body, next, graph, props, false, (result) => {
      const index = result.commits.findIndex((commit) => commit.at === insertAt);
      return index >= 0 && result.commits[index].lane === branch.lane ? commitParts(result)[index] : undefined;
    });
  }
  if (edit.op !== 'set') {
    return null;
  }
  const value = edit.value?.trim() || null;
  const keep = (text: string) =>
    text === line
      ? null
      : checked(
          body,
          body.map((bodyLine, lineIndex) => (lineIndex === at ? text : bodyLine)),
          graph,
          props,
          true,
          () => branch.name,
        );
  switch (edit.key) {
    case 'text': {
      const taken =
        graph.branches.some((other) => other.name === value) ||
        graph.commits.some((commit) => commit.id === value || commit.tags.includes(value!));
      if (!value || !NAME_RE.test(value) || taken) {
        return null;
      }
      return checked(body, renameBranch(body, branch.name, value), graph, props, true, () => value);
    }
    case 'label':
    case 'color':
      return keep(withProps(line, (lineProps) => (value ? (lineProps[edit.key] = value) : delete lineProps[edit.key])));
    case 'order':
      if (value !== null && !Number.isFinite(Number(value))) {
        return null;
      }
      return keep(withProps(line, (lineProps) => (value ? (lineProps.order = value) : delete lineProps.order)));
    default:
      return null;
  }
}

/**
 * One edit to the git body:
 * - a commit (`commit`, `merge` or `cherry-pick` line): its message, id, tag,
 *   type or color (a cherry-pick or `from` naming the old id or tag follows
 *   it); up and down swap it with the commit next to it on the same branch;
 *   remove drops it with the `tag` lines after it;
 * - a branch: rename (checkouts, merges, `from` and picks follow), label,
 *   order, color; add puts a commit at its tip; remove drops an empty one;
 * - `add` with no part: a commit at the end.
 * Edits that would make the history read differently (new warnings, or a
 * changed graph for a rename) are refused.
 */
export function editGit(body: string[], edit: PartEdit, graph: Graph): PartChange | null {
  const props = graph.props;
  if (edit.op === 'add' && edit.id === undefined) {
    const last = [...body].reverse().find((line) => line.trim());
    const next = [...body, padOf(last ?? '') + NEW_COMMIT];
    return checked(body, next, graph, props, false, (result) => commitParts(result)[result.commits.length - 1]);
  }
  const branch = graph.branches.find((candidate) => candidate.name === edit.id && candidate.at !== undefined);
  if (branch) {
    return editBranch(body, edit, graph, props, branch);
  }
  const index = commitParts(graph).indexOf(edit.id ?? '');
  return index >= 0 ? editCommit(body, edit, graph, props, index) : null;
}

/** the moves `editGit` takes for a part right now */
const actionsOf = (graph: Graph, id: string, ops: PartAction[]) =>
  ops.filter((op) => editGit(graph.body, { op, id } as PartEdit, graph) !== null);

/** branches (not the first) then commits, with the fields and moves each takes */
export function gitParts(graph: Graph): PanelPart[] {
  const branches = graph.branches
    .filter((branch) => branch.at !== undefined)
    .map((branch): PanelPart => ({
      id: branch.name,
      label: branch.label ?? branch.name,
      kind: 'branch',
      tone: branch.tone,
      fields: { text: 'text', label: 'text', order: 'number' },
      values: {
        text: branch.name,
        ...(branch.label ? { label: branch.label } : {}),
        ...(branch.order !== undefined ? { order: `${branch.order}` } : {}),
      },
      actions: actionsOf(graph, branch.name, ['add', 'remove']),
      adds: 'commit',
    }));
  const commits = commitParts(graph).map((id, index): PanelPart => {
    const commit = graph.commits[index];
    const own = written(graph.body, commit);
    return {
      id,
      label: commit.msg || id,
      kind: 'commit',
      tone: commit.tone,
      fields: { text: 'text', id: 'text', tag: 'text', type: TYPES },
      values: {
        ...(own.msg ? { text: own.msg } : {}),
        ...(own.props.id ? { id: own.props.id } : {}),
        ...(own.props.tag ? { tag: own.props.tag } : {}),
        type: commit.type ?? 'normal',
      },
      actions: actionsOf(graph, id, ['up', 'down', 'remove']),
    };
  });
  return [...branches, ...commits];
}
