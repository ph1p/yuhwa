/** Git graph parsing: the commands, the graph they build and the part names. */
import { parseProps, quote, unquote } from '../../plugin.ts';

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
  head: number; // last commit, -1 before the first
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
export const COMMIT_RE: RegExp = new RegExp(String.raw`^commit(?:\s+(.*?))?${PROPS}$`, 'u');
export const BRANCH_RE: RegExp = new RegExp(
  String.raw`^(?:branch|checkout\s+-b|switch\s+-c)\s+(${NAME})(?:\s+from\s+(\S+))?${PROPS}$`,
  'u',
);
export const CHECKOUT_RE: RegExp = new RegExp(String.raw`^(?:checkout|switch)\s+(${NAME})$`, 'u');
export const MERGE_RE: RegExp = new RegExp(String.raw`^merge\s+(${NAME})(?:\s+(.*?))?${PROPS}$`, 'u');
export const PICK_RE: RegExp = new RegExp(String.raw`^cherry-pick\s+(\S+?)(?:\s+(.*?))?${PROPS}$`, 'u');
export const TAG_RE: RegExp = /^tag\s+(\S+)$/;

/** a message as written after `commit` or `merge x`: plain unless quotes, brackets, a comment or edge spaces would misread it */
export function gitText(text: string): string {
  return !text || /^["']|[[\]\n]|\s\/\/|^\s|\s$/.test(text) ? quote(text) : text;
}

/** `tag: v1, red, highlight` → { tag: 'v1', color: 'red', type: 'highlight' }: the core prop reader plus commit types */
export function readProps(s: string | undefined): Record<string, string> {
  const p = parseProps(s ?? '');
  for (const t of TYPES) {
    if (p[t] === 'true') {
      p.type = t;
      delete p[t];
    }
  }
  return p;
}

export function parseGit(body: string[], props: Record<string, string>, warn: (i: number, msg: string) => void): Graph {
  const branches: Branch[] = [{ name: props.main || 'main', lane: 0, head: -1 }];
  const commits: Commit[] = [];
  let cur = branches[0];
  const find = (name: string) => branches.find((b) => b.name === name);
  /** a branch name (its last commit), a commit id or a tag → commit index */
  const ref = (name: string): number | undefined => {
    const b = find(name);
    if (b) {
      return b.head >= 0 ? b.head : undefined;
    }
    const i = commits.findIndex((c) => c.id === name || c.tags.includes(name));
    return i >= 0 ? i : undefined;
  };
  const add = (c: Omit<Commit, 'lane' | 'tags' | 'at'>, p: Record<string, string>, i: number) => {
    let type = p.type as CommitType | undefined;
    if (type && !TYPES.includes(type)) {
      warn(i, `git: unknown commit type "${type}" (use ${TYPES.join(', ')})`);
      type = undefined;
    }
    if (p.id && commits.some((x) => x.id === p.id)) {
      warn(i, `git: commit id "${p.id}" is used twice`);
    }
    commits.push({ ...c, lane: cur.lane, tags: p.tag ? [p.tag] : [], id: p.id, tone: p.color, type, at: i });
    cur.head = commits.length - 1;
  };
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) {
      return;
    }
    let m: RegExpMatchArray | null;
    if ((m = line.match(BRANCH_RE))) {
      if (find(m[1])) {
        return warn(i, `git: branch "${m[1]}" already exists (use "checkout ${m[1]}")`);
      }
      let head = cur.head;
      if (m[2]) {
        const at = find(m[2])?.head ?? ref(m[2]);
        if (at === undefined) {
          return warn(i, `git: unknown branch, commit or tag "${m[2]}"`);
        }
        head = at;
      }
      const p = readProps(m[3]);
      const order = p.order !== undefined ? Number(p.order) : undefined;
      if (order !== undefined && !Number.isFinite(order)) {
        warn(i, `git: order must be a number, got "${p.order}"`);
      }
      const b: Branch = {
        name: m[1],
        lane: branches.length,
        head,
        tone: p.color,
        label: p.label,
        order: Number.isFinite(order) ? order : undefined,
        at: i,
      };
      branches.push(b);
      cur = b;
    } else if ((m = line.match(CHECKOUT_RE))) {
      const b = find(m[1]);
      if (b) {
        cur = b;
      } else {
        warn(i, `git: unknown branch "${m[1]}" (create it with "branch ${m[1]}")`);
      }
    } else if ((m = line.match(MERGE_RE))) {
      const b = find(m[1]);
      if (!b) {
        // a commit id or tag merges that commit, for a branch that has moved on since
        const at = ref(m[1]);
        if (at === undefined) {
          return warn(i, `git: unknown branch, commit or tag "${m[1]}"`);
        }
        if (at === cur.head) {
          return warn(i, `git: cannot merge "${m[1]}" into itself`);
        }
        const parents = [cur.head, at].filter((x) => x >= 0);
        const msg = unquote(m[2] ?? '') || `Merge ${m[1]}`;
        return add({ msg, parents, merge: true, cmd: 'merge' }, readProps(m[3]), i);
      }
      if (b === cur) {
        return warn(i, `git: cannot merge "${m[1]}" into itself`);
      }
      if (b.head < 0) {
        return warn(i, `git: "${m[1]}" has no commits to merge`);
      }
      const parents = [cur.head, b.head].filter((x) => x >= 0);
      add({ msg: unquote(m[2] ?? '') || `Merge ${b.name}`, parents, merge: true, cmd: 'merge' }, readProps(m[3]), i);
    } else if ((m = line.match(PICK_RE))) {
      const src = ref(m[1]);
      if (src === undefined) {
        return warn(
          i,
          `git: cherry-pick: unknown commit, tag or branch "${m[1]}" (give the commit an id: commit msg [id: abc])`,
        );
      }
      if (commits[src].lane === cur.lane) {
        return warn(i, `git: cherry-pick: "${m[1]}" is already on ${cur.name}`);
      }
      add(
        {
          msg: unquote(m[2] ?? '') || commits[src].msg,
          parents: cur.head >= 0 ? [cur.head] : [],
          merge: false,
          pick: src,
          cmd: 'pick',
        },
        readProps(m[3]),
        i,
      );
    } else if ((m = line.match(TAG_RE))) {
      if (cur.head < 0) {
        warn(i, 'git: nothing to tag yet');
      } else {
        commits[cur.head].tags.push(m[1]);
      }
    } else if ((m = line.match(COMMIT_RE))) {
      add(
        { msg: unquote(m[1] ?? ''), parents: cur.head >= 0 ? [cur.head] : [], merge: false, cmd: 'commit' },
        readProps(m[2]),
        i,
      );
    } else {
      warn(i, `git: cannot read "${line}" (expected commit, branch, checkout, merge, cherry-pick or tag)`);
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
export function commitParts(g: Graph): string[] {
  const seen = new Set(g.branches.map((b) => b.name));
  // ids and tags first, so a `c<n>` fallback never takes one a commit names
  const out = g.commits.map((c) => {
    const k = c.id ?? c.tags[0];
    if (!k || seen.has(k) || /\s/.test(k)) {
      return '';
    }
    seen.add(k);
    return k;
  });
  return out.map((k, i) => {
    if (k) {
      return k;
    }
    k = `c${i + 1}`;
    for (let n = 2; seen.has(k); n++) {
      k = `c${i + 1}-${n}`;
    }
    seen.add(k);
    return k;
  });
}
