/** Git graph parsing: the commands, the graph they build and the part names. */
import { parseProps, quote, unquote, words } from '../../plugin.ts';

export type CommitType = 'normal' | 'highlight' | 'reverse';
export const TYPES: CommitType[] = ['normal', 'highlight', 'reverse'];

export interface Commit {
  lane: number;
  msg: string;
  parents: number[];
  merge: boolean;
  tags: string[];
  id?: string;
  tone?: string;
  type?: CommitType;
  /** index of the commit this one was cherry-picked from */
  pick?: number;
  /** body index of its line */
  at: number;
  /** the command that made it */
  cmd: 'commit' | 'merge' | 'pick';
}

export interface Branch {
  name: string;
  lane: number;
  tone?: string;
  /** shown instead of the name */
  label?: string;
  /** lane position; lanes without one keep creation order */
  order?: number;
  /** last commit, -1 before the first */
  head: number;
  /** body index of its `branch` line; main has none */
  at?: number;
}

export interface Graph {
  branches: Branch[];
  commits: Commit[];
  /** the body and header props it was read from, for editors */
  body: string[];
  props: Record<string, string>;
}

export const NAME: string = String.raw`[\p{L}\p{N}_][\p{L}\p{N}_./-]*`;
export const PROPS: string = String.raw`(?:\s*\[([^\]]*)\])?`;
/** a message after the blanks that lead to it; empty when only props follow */
const MESSAGE = String.raw`(?:\s+(?=\S)(|${words()}))?`;
export const COMMIT_RE: RegExp = new RegExp(String.raw`^commit${MESSAGE}${PROPS}$`, 'u');
export const BRANCH_RE: RegExp = new RegExp(
  String.raw`^(?:branch|checkout\s+-b|switch\s+-c)\s+(${NAME})(?:\s+from\s+(\S+))?${PROPS}$`,
  'u',
);
export const CHECKOUT_RE: RegExp = new RegExp(String.raw`^(?:checkout|switch)\s+(${NAME})$`, 'u');
export const MERGE_RE: RegExp = new RegExp(String.raw`^merge\s+(${NAME})${MESSAGE}${PROPS}$`, 'u');
export const PICK_RE: RegExp = new RegExp(String.raw`^cherry-pick\s+(\S+?)${MESSAGE}${PROPS}$`, 'u');
export const TAG_RE: RegExp = /^tag\s+(\S+)$/;

/** a message as written after `commit` or `merge x`: plain unless quotes, brackets, a comment or edge spaces would misread it */
export function gitText(text: string): string {
  return !text || /^["']|[[\]\n]|\s\/\/|^\s|\s$/.test(text) ? quote(text) : text;
}

/** `tag: v1, red, highlight` → { tag: 'v1', color: 'red', type: 'highlight' }: the core prop reader plus commit types */
export function readProps(raw: string | undefined): Record<string, string> {
  const props = parseProps(raw ?? '');
  for (const type of TYPES) {
    if (props[type] === 'true') {
      props.type = type;
      delete props[type];
    }
  }
  return props;
}

export function parseGit(
  body: string[],
  props: Record<string, string>,
  warn: (line: number, msg: string) => void,
): Graph {
  const branches: Branch[] = [{ name: props.main || 'main', lane: 0, head: -1 }];
  const commits: Commit[] = [];
  let current = branches[0];
  const find = (name: string) => branches.find((branch) => branch.name === name);
  /** a branch name (its last commit), a commit id or a tag → commit index */
  const ref = (name: string): number | undefined => {
    const branch = find(name);
    if (branch) {
      return branch.head >= 0 ? branch.head : undefined;
    }
    const index = commits.findIndex((commit) => commit.id === name || commit.tags.includes(name));
    return index >= 0 ? index : undefined;
  };
  const add = (
    commit: Omit<Commit, 'lane' | 'tags' | 'at'>,
    commitProps: Record<string, string>,
    lineIndex: number,
  ) => {
    let type = commitProps.type as CommitType | undefined;
    if (type && !TYPES.includes(type)) {
      warn(lineIndex, `git: unknown commit type "${type}" (use ${TYPES.join(', ')})`);
      type = undefined;
    }
    if (commitProps.id && commits.some((other) => other.id === commitProps.id)) {
      warn(lineIndex, `git: commit id "${commitProps.id}" is used twice`);
    }
    commits.push({
      ...commit,
      lane: current.lane,
      tags: commitProps.tag ? [commitProps.tag] : [],
      id: commitProps.id,
      tone: commitProps.color,
      type,
      at: lineIndex,
    });
    current.head = commits.length - 1;
  };
  body.forEach((raw, lineIndex) => {
    const line = raw.trim();
    if (!line) {
      return;
    }
    let match: RegExpMatchArray | null;
    if ((match = line.match(BRANCH_RE))) {
      if (find(match[1])) {
        return warn(lineIndex, `git: branch "${match[1]}" already exists (use "checkout ${match[1]}")`);
      }
      let head = current.head;
      if (match[2]) {
        const at = find(match[2])?.head ?? ref(match[2]);
        if (at === undefined) {
          return warn(lineIndex, `git: unknown branch, commit or tag "${match[2]}"`);
        }
        head = at;
      }
      const branchProps = readProps(match[3]);
      const order = branchProps.order !== undefined ? Number(branchProps.order) : undefined;
      if (order !== undefined && !Number.isFinite(order)) {
        warn(lineIndex, `git: order must be a number, got "${branchProps.order}"`);
      }
      const branch: Branch = {
        name: match[1],
        lane: branches.length,
        head,
        tone: branchProps.color,
        label: branchProps.label,
        order: Number.isFinite(order) ? order : undefined,
        at: lineIndex,
      };
      branches.push(branch);
      current = branch;
    } else if ((match = line.match(CHECKOUT_RE))) {
      const branch = find(match[1]);
      if (branch) {
        current = branch;
      } else {
        warn(lineIndex, `git: unknown branch "${match[1]}" (create it with "branch ${match[1]}")`);
      }
    } else if ((match = line.match(MERGE_RE))) {
      const branch = find(match[1]);
      if (!branch) {
        // a commit id or tag merges that commit, for a branch that has moved on since
        const at = ref(match[1]);
        if (at === undefined) {
          return warn(lineIndex, `git: unknown branch, commit or tag "${match[1]}"`);
        }
        if (at === current.head) {
          return warn(lineIndex, `git: cannot merge "${match[1]}" into itself`);
        }
        const parents = [current.head, at].filter((parent) => parent >= 0);
        const msg = unquote(match[2] ?? '') || `Merge ${match[1]}`;
        return add({ msg, parents, merge: true, cmd: 'merge' }, readProps(match[3]), lineIndex);
      }
      if (branch === current) {
        return warn(lineIndex, `git: cannot merge "${match[1]}" into itself`);
      }
      if (branch.head < 0) {
        return warn(lineIndex, `git: "${match[1]}" has no commits to merge`);
      }
      const parents = [current.head, branch.head].filter((parent) => parent >= 0);
      add(
        { msg: unquote(match[2] ?? '') || `Merge ${branch.name}`, parents, merge: true, cmd: 'merge' },
        readProps(match[3]),
        lineIndex,
      );
    } else if ((match = line.match(PICK_RE))) {
      const source = ref(match[1]);
      if (source === undefined) {
        return warn(
          lineIndex,
          `git: cherry-pick: unknown commit, tag or branch "${match[1]}" (give the commit an id: commit msg [id: abc])`,
        );
      }
      if (commits[source].lane === current.lane) {
        return warn(lineIndex, `git: cherry-pick: "${match[1]}" is already on ${current.name}`);
      }
      add(
        {
          msg: unquote(match[2] ?? '') || commits[source].msg,
          parents: current.head >= 0 ? [current.head] : [],
          merge: false,
          pick: source,
          cmd: 'pick',
        },
        readProps(match[3]),
        lineIndex,
      );
    } else if ((match = line.match(TAG_RE))) {
      if (current.head < 0) {
        warn(lineIndex, 'git: nothing to tag yet');
      } else {
        commits[current.head].tags.push(match[1]);
      }
    } else if ((match = line.match(COMMIT_RE))) {
      add(
        { msg: unquote(match[1] ?? ''), parents: current.head >= 0 ? [current.head] : [], merge: false, cmd: 'commit' },
        readProps(match[2]),
        lineIndex,
      );
    } else {
      warn(lineIndex, `git: cannot read "${line}" (expected commit, branch, checkout, merge, cherry-pick or tag)`);
    }
  });
  return { branches, commits, body, props };
}

/**
 * Names for the draggable parts, used in `layout { release:v0.2.0 24 }`:
 * a lane is its branch name; a commit is its id, else its first tag, else
 * c1, c2, … (a branch name wins over both); a lane change is `<commit>^1` (first parent) or `^2`
 * (merged parent), like git's parent notation; a cherry-pick line `<commit>^pick`.
 */
export function commitParts(graph: Graph): string[] {
  const seen = new Set(graph.branches.map((branch) => branch.name));
  // ids and tags first, so a `c<n>` fallback never takes one a commit names
  const out = graph.commits.map((commit) => {
    const name = commit.id ?? commit.tags[0];
    if (!name || seen.has(name) || /\s/.test(name)) {
      return '';
    }
    seen.add(name);
    return name;
  });
  return out.map((name, index) => {
    if (name) {
      return name;
    }
    name = `c${index + 1}`;
    for (let suffix = 2; seen.has(name); suffix++) {
      name = `c${index + 1}-${suffix}`;
    }
    seen.add(name);
    return name;
  });
}
