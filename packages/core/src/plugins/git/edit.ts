/** Git graph edits: the parts an editor lists and the body changes it asks for. */
import type { PanelPart, PartChange, PartEdit, Props } from '../../plugin.ts';

type PartAction = NonNullable<PanelPart['actions']>[number];
import { quote, serializeProps, splitTrailingProps, unquote } from '../../plugin.ts';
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
  parseGit,
  readProps,
  type Branch,
  type Commit,
  type Graph,
} from './parse.ts';

const withIndices = (re: RegExp) => new RegExp(re.source, `${re.flags}d`);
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

const padOf = (line: string) => line.match(/^\s*/)![0];

/** the graph `body` reads as, and how many warnings it gives */
function reread(body: string[], props: Props): { g: Graph; warnings: number } {
  let warnings = 0;
  const g = parseGit(body, props, () => warnings++);
  return { g, warnings };
}

/** the graph's shape without names, messages or styles */
const shape = (g: Graph) =>
  JSON.stringify([
    g.commits.map((c) => [c.lane, c.parents, c.merge, c.pick ?? -1]),
    g.branches.map((b) => [b.lane, b.head]),
  ]);

/** the line with match groups replaced; null when the trimmed line does not match */
function replaceGroups(line: string, re: RegExp, subs: Record<number, string>): string | null {
  const t = line.trim();
  const m = t.match(re);
  if (!m?.indices) {
    return null;
  }
  let out = t;
  const spans = Object.entries(subs)
    .map(([k, v]) => [m.indices![Number(k)], v] as const)
    .filter((x): x is readonly [[number, number], string] => !!x[0])
    .sort((a, b) => b[0][0] - a[0][0]);
  for (const [[a, b], v] of spans) {
    out = out.slice(0, a) + v + out.slice(b);
  }
  return padOf(line) + out;
}

/** a line with its trailing `[props]` changed by `fn` */
function withProps(line: string, fn: (p: Props) => void): string {
  const [rest, p] = splitTrailingProps(line);
  fn(p);
  const s = serializeProps(p);
  return s ? `${rest.trimEnd()} [${s}]` : rest.trimEnd();
}

/** what a commit's line writes: its message (not the default) and props */
function written(body: string[], c: Commit): { msg: string; props: Record<string, string> } {
  const { re, msg, props } = SHAPES[c.cmd];
  const m = (body[c.at] ?? '').trim().match(re);
  return { msg: unquote(m?.[msg] ?? ''), props: readProps(m?.[props]) };
}

/** the line with its message set, or dropped when `v` is null */
function withMessage(line: string, c: Commit, v: string | null): string | null {
  const { re, msg } = SHAPES[c.cmd];
  const t = line.trim();
  const m = t.match(re);
  if (!m?.indices) {
    return null;
  }
  const head = c.cmd === 'commit' ? 'commit'.length : m.indices[1]![1];
  const span = m.indices[msg];
  const has = span && span[1] > span[0];
  if (!has) {
    return v === null ? null : `${padOf(line)}${t.slice(0, head)} ${quote(v)}${t.slice(head)}`;
  }
  return v === null
    ? padOf(line) + t.slice(0, head) + t.slice(span[1])
    : padOf(line) + t.slice(0, span[0]) + quote(v) + t.slice(span[1]);
}

/** a commit's lines: its own and the `tag` lines right after it */
function blockOf(body: string[], c: Commit): { start: number; end: number } {
  let end = c.at + 1;
  for (let i = c.at + 1; i < body.length; i++) {
    const t = body[i].trim();
    if (!t) {
      continue;
    }
    if (!TAG_RE.test(t)) {
      break;
    }
    end = i + 1;
  }
  return { start: c.at, end };
}

/** every `from` and `cherry-pick` naming `from` renamed to `to` */
function renameRefs(body: string[], from: string, to: string): string[] {
  return body.map((line) => {
    const t = line.trim();
    if (BRANCH_D.test(t)) {
      const m = t.match(BRANCH_D)!;
      return m[2] === from ? (replaceGroups(line, BRANCH_D, { 2: to }) ?? line) : line;
    }
    if (CHECKOUT_D.test(t) || MERGE_D.test(t)) {
      return line;
    }
    const m = t.match(PICK_D);
    return m?.[1] === from ? (replaceGroups(line, PICK_D, { 1: to }) ?? line) : line;
  });
}

/** every line naming branch `from` (its own, checkouts, merges, `from`, picks) renamed to `to` */
function renameBranch(body: string[], from: string, to: string): string[] {
  return body.map((line) => {
    const t = line.trim();
    let m: RegExpMatchArray | null;
    if ((m = t.match(BRANCH_D))) {
      const subs: Record<number, string> = {};
      if (m[1] === from) {
        subs[1] = to;
      }
      if (m[2] === from) {
        subs[2] = to;
      }
      return replaceGroups(line, BRANCH_D, subs) ?? line;
    }
    for (const re of [CHECKOUT_D, MERGE_D, PICK_D]) {
      if ((m = t.match(re))) {
        return m[1] === from ? (replaceGroups(line, re, { 1: to }) ?? line) : line;
      }
    }
    return line;
  });
}

/** the change when `next` reads back without new warnings (and keeps the graph's shape when `same`) */
function checked(
  body: string[],
  next: string[],
  g: Graph,
  props: Props,
  same: boolean,
  id: (g: Graph) => string | undefined,
): PartChange | null {
  const before = reread(body, props);
  const after = reread(next, props);
  if (after.warnings > before.warnings || (same && shape(after.g) !== shape(g))) {
    return null;
  }
  return { body: next, id: id(after.g) };
}

const NEW_COMMIT = `commit ${quote('New commit')}`;

function editCommit(body: string[], edit: PartEdit, g: Graph, props: Props, k: number): PartChange | null {
  const c = g.commits[k];
  const line = body[c.at];
  if (line === undefined) {
    return null;
  }
  const idAt = (i: number) => (h: Graph) => commitParts(h)[i];
  const block = blockOf(body, c);
  if (edit.op === 'remove') {
    return checked(body, [...body.slice(0, block.start), ...body.slice(block.end)], g, props, false, () => undefined);
  }
  if (edit.op === 'up' || edit.op === 'down') {
    // only past a neighbour on the same branch, with nothing but blanks between
    const j = edit.op === 'up' ? k - 1 : k + 1;
    const o = g.commits[j];
    if (!o || o.lane !== c.lane || o.pick === k || c.pick === j) {
      return null;
    }
    const other = blockOf(body, o);
    const [x, y] = j < k ? [other, block] : [block, other];
    if (body.slice(x.end, y.start).some((l) => l.trim())) {
      return null;
    }
    const next = [
      ...body.slice(0, x.start),
      ...body.slice(y.start, y.end),
      ...body.slice(x.end, y.start),
      ...body.slice(x.start, x.end),
      ...body.slice(y.end),
    ];
    return checked(body, next, g, props, false, idAt(j));
  }
  if (edit.op !== 'set') {
    return null;
  }
  const v = edit.value?.trim() || null;
  let out: string | null = null;
  let next: string[] | null = null;
  switch (edit.key) {
    case 'text':
      out = withMessage(line, c, v);
      break;
    case 'color':
      out = withProps(line, (p) => (v ? (p.color = v) : delete p.color));
      break;
    case 'type':
      if (v !== null && !(TYPES as string[]).includes(v)) {
        return null;
      }
      out = withProps(line, (p) => {
        for (const t of [...TYPES, 'type']) {
          delete p[t];
        }
        if (v && v !== 'normal') {
          p[v] = 'true';
        }
      });
      break;
    case 'id':
    case 'tag': {
      if (v !== null && !TOKEN_RE.test(v)) {
        return null;
      }
      const old = written(body, c).props[edit.key];
      out = withProps(line, (p) => (v ? (p[edit.key] = v) : delete p[edit.key]));
      next = body.map((l, i) => (i === c.at ? out! : l));
      // a ref to the old name follows it, unless a branch has that name
      if (old && v && !g.branches.some((b) => b.name === old)) {
        next = renameRefs(next, old, v);
      }
      break;
    }
    default:
      return null;
  }
  if (out === null || out === line) {
    return null;
  }
  return checked(body, next ?? body.map((l, i) => (i === c.at ? out! : l)), g, props, true, idAt(k));
}

function editBranch(body: string[], edit: PartEdit, g: Graph, props: Props, b: Branch): PartChange | null {
  const at = b.at!;
  const line = body[at];
  if (line === undefined) {
    return null;
  }
  const own = g.commits.filter((c) => c.lane === b.lane);
  if (edit.op === 'remove') {
    // only a branch nothing was committed on
    return own.length
      ? null
      : checked(
          body,
          body.filter((_, i) => i !== at),
          g,
          props,
          false,
          () => undefined,
        );
  }
  if (edit.op === 'add') {
    // a commit at the branch tip, after its last commit and that commit's tags
    const last = own[own.length - 1];
    const i = last ? blockOf(body, last).end : at + 1;
    const next = [...body.slice(0, i), padOf(body[last?.at ?? at]) + NEW_COMMIT, ...body.slice(i)];
    return checked(body, next, g, props, false, (h) => {
      const k = h.commits.findIndex((c) => c.at === i);
      return k >= 0 && h.commits[k].lane === b.lane ? commitParts(h)[k] : undefined;
    });
  }
  if (edit.op !== 'set') {
    return null;
  }
  const v = edit.value?.trim() || null;
  const keep = (out: string) =>
    out === line
      ? null
      : checked(
          body,
          body.map((l, i) => (i === at ? out : l)),
          g,
          props,
          true,
          () => b.name,
        );
  switch (edit.key) {
    case 'text': {
      const taken = g.branches.some((x) => x.name === v) || g.commits.some((c) => c.id === v || c.tags.includes(v!));
      if (!v || !NAME_RE.test(v) || taken) {
        return null;
      }
      return checked(body, renameBranch(body, b.name, v), g, props, true, () => v);
    }
    case 'label':
    case 'color':
      return keep(withProps(line, (p) => (v ? (p[edit.key] = v) : delete p[edit.key])));
    case 'order':
      if (v !== null && !Number.isFinite(Number(v))) {
        return null;
      }
      return keep(withProps(line, (p) => (v ? (p.order = v) : delete p.order)));
    default:
      return null;
  }
}

/**
 * One edit to the git body:
 * - a commit (`commit`, `merge` or `cherry-pick` line): its message, id, tag,
 *   type or colour (a cherry-pick or `from` naming the old id or tag follows
 *   it); up and down swap it with the commit next to it on the same branch;
 *   remove drops it with the `tag` lines after it;
 * - a branch: rename (checkouts, merges, `from` and picks follow), label,
 *   order, colour; add puts a commit at its tip; remove drops an empty one;
 * - `add` with no part: a commit at the end.
 * Edits that would make the history read differently (new warnings, or a
 * changed graph for a rename) are refused.
 */
export function editGit(body: string[], edit: PartEdit, g: Graph): PartChange | null {
  const props = g.props;
  if (edit.op === 'add' && edit.id === undefined) {
    const last = [...body].reverse().find((l) => l.trim());
    const next = [...body, padOf(last ?? '') + NEW_COMMIT];
    return checked(body, next, g, props, false, (h) => commitParts(h)[h.commits.length - 1]);
  }
  const b = g.branches.find((x) => x.name === edit.id && x.at !== undefined);
  if (b) {
    return editBranch(body, edit, g, props, b);
  }
  const k = commitParts(g).indexOf(edit.id ?? '');
  return k >= 0 ? editCommit(body, edit, g, props, k) : null;
}

/** the moves `editGit` takes for a part right now */
const actionsOf = (g: Graph, id: string, ops: PartAction[]) =>
  ops.filter((op) => editGit(g.body, { op, id } as PartEdit, g) !== null);

/** branches (not the first) then commits, with the fields and moves each takes */
export function gitParts(g: Graph): PanelPart[] {
  const branches = g.branches
    .filter((b) => b.at !== undefined)
    .map((b): PanelPart => ({
      id: b.name,
      label: b.label ?? b.name,
      kind: 'branch',
      tone: b.tone,
      fields: { text: 'text', label: 'text', order: 'number' },
      values: {
        text: b.name,
        ...(b.label ? { label: b.label } : {}),
        ...(b.order !== undefined ? { order: `${b.order}` } : {}),
      },
      actions: actionsOf(g, b.name, ['add', 'remove']),
      adds: 'commit',
    }));
  const commits = commitParts(g).map((id, i): PanelPart => {
    const c = g.commits[i];
    const w = written(g.body, c);
    return {
      id,
      label: c.msg || id,
      kind: 'commit',
      tone: c.tone,
      fields: { text: 'text', id: 'text', tag: 'text', type: TYPES },
      values: {
        ...(w.msg ? { text: w.msg } : {}),
        ...(w.props.id ? { id: w.props.id } : {}),
        ...(w.props.tag ? { tag: w.props.tag } : {}),
        type: c.type ?? 'normal',
      },
      actions: actionsOf(g, id, ['up', 'down', 'remove']),
    };
  });
  return [...branches, ...commits];
}
