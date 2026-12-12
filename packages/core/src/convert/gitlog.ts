/**
 * Real git history → a yuhwa `git` panel.
 *
 * Reads `git log --format=%h%x09%p%x09%D%x09%s` (any order, any subset of the
 * history) and rebuilds the branch lanes from the parent links: each branch ref
 * claims its first-parent chain, trunk first, and commits no ref reaches are
 * named after the merge that brought them in ("Merge branch 'x'"). The result
 * replays the history as `commit`, `branch … from`, `checkout` and `merge` lines.
 */
import type { ConvertResult } from './mermaid.ts';
import { propLines, quote } from './mermaid/util.ts';
import { gitText } from '../plugins/git/parse.ts';

/** the `--format` the importer reads: short hash, parents, refs, subject */
export const GIT_LOG_FORMAT = '%h%x09%p%x09%D%x09%s';

export interface GitLogOptions {
  /** panel title, default "git log" */
  title?: string;
  /** the trunk branch; default main, master, trunk or develop, whichever is there */
  main?: string;
  /** `up` (default: newest on top, like `git log --graph`), `down`, `right` or `left` */
  direction?: string;
}

interface Commit {
  hash: string;
  parents: string[];
  branches: string[];
  tags: string[];
  subject: string;
  line: number;
}

const LINE_RE = /^([0-9a-f]{4,40})\t([0-9a-f ]*)\t([^\t]*)\t(.*)$/;
const TRUNKS = ['main', 'master', 'trunk', 'develop'];
/** branch names the git panel reads; anything else is replaced and shown as a label */
const NAME_RE = /^[\p{L}\p{N}_][\p{L}\p{N}_./-]*$/u;
const PLAIN_RE = /^[\p{L}\p{N}_./-]+$/u;

/** true when every non-empty line is a `GIT_LOG_FORMAT` record */
export function isGitLog(input: string): boolean {
  const lines = input.split('\n').filter((line) => line.trim());
  return lines.length > 0 && lines.every((line) => LINE_RE.test(line.replace(/\r$/, '')));
}

/** `HEAD -> main, origin/main, tag: v1` → its branches and tags */
function readRefs(refText: string): { branches: string[]; tags: string[]; head?: string } {
  const branches: string[] = [];
  const tags: string[] = [];
  let head: string | undefined;
  for (const raw of refText.split(',')) {
    const ref = raw.trim();
    if (!ref || ref === 'HEAD') {
      continue;
    }
    if (ref.startsWith('tag: ')) {
      tags.push(ref.slice(5).trim());
    } else if (ref.startsWith('HEAD -> ')) {
      head = ref.slice(8).trim();
      branches.push(head);
    } else if (!ref.endsWith('/HEAD')) {
      branches.push(ref);
    }
  }
  return { branches, tags, head };
}

/** the branch a merge subject names: `Merge branch 'x'`, `Merge pull request #1 from user/x` */
function mergedName(subject: string) {
  let match = subject.match(/^Merge (?:remote-tracking )?branch '([^']+)'/);
  if (match) {
    return match[1].replace(/^(?:origin|upstream)\//, '');
  }
  match = subject.match(/^Merge pull request #\d+ from (\S+)/);
  if (match) {
    return match[1].includes('/') ? match[1].slice(match[1].indexOf('/') + 1) : match[1];
  }
  match = subject.match(/^Merge branch "([^"]+)"/);
  return match?.[1];
}

/** oldest first, every parent before its children, otherwise in the order given */
function topoOrder(commits: Commit[], byHash: Map<string, Commit>) {
  // git prints newest first; a log given oldest first has some parent before its child
  const at = new Map(commits.map((commit, i) => [commit.hash, i]));
  const oldestFirst = commits.some((commit, i) => commit.parents.some((parent) => (at.get(parent) ?? Infinity) < i));
  const given = oldestFirst ? commits : [...commits].reverse();
  const done = new Set<string>();
  const out: Commit[] = [];
  for (const start of given) {
    const stack: [Commit, number][] = [[start, 0]];
    while (stack.length) {
      const top = stack[stack.length - 1];
      const [commit, i] = top;
      if (done.has(commit.hash)) {
        stack.pop();
        continue;
      }
      const parent = commit.parents[i] !== undefined ? byHash.get(commit.parents[i]) : undefined;
      if (i < commit.parents.length) {
        top[1]++;
        if (parent && !done.has(parent.hash)) {
          stack.push([parent, 0]);
        }
        continue;
      }
      done.add(commit.hash);
      out.push(commit);
      stack.pop();
    }
  }
  return out;
}

const rank = (name: string) =>
  /^(?:develop|dev|next)$/.test(name) ? 1 : /^(?:release|hotfix|support)\//.test(name) ? 2 : 3;

export function fromGitLog(text: string, opts: GitLogOptions = {}): ConvertResult {
  const warnings: ConvertResult['warnings'] = [];
  const commits: Commit[] = [];
  const byHash = new Map<string, Commit>();
  let headBranch: string | undefined;
  text.split('\n').forEach((raw, i) => {
    const line = raw.replace(/\r$/, '');
    if (!line.trim()) {
      return;
    }
    const match = line.match(LINE_RE);
    if (!match) {
      warnings.push({ line: i + 1, message: `could not read "${line}" (expected git log --format=${GIT_LOG_FORMAT})` });
      return;
    }
    if (byHash.has(match[1])) {
      return;
    }
    const refs = readRefs(match[3]);
    headBranch ??= refs.head;
    const commit: Commit = {
      hash: match[1],
      parents: match[2].split(' ').filter(Boolean),
      branches: refs.branches,
      tags: refs.tags,
      subject: match[4].trim(),
      line: i + 1,
    };
    commits.push(commit);
    byHash.set(commit.hash, commit);
  });
  // parents outside the log (a --max-count cut) are left out
  for (const commit of commits) {
    commit.parents = commit.parents.filter((parent) => byHash.has(parent));
  }
  const order = topoOrder(commits, byHash);

  // a remote ref is dropped when the local branch of the same name is in the log
  const all = new Set(commits.flatMap((commit) => commit.branches));
  const keep = (branch: string) => {
    const slash = branch.indexOf('/');
    return slash < 0 || !all.has(branch.slice(slash + 1));
  };
  const heads: { name: string; commit: Commit }[] = [];
  const seen = new Set<string>();
  for (const commit of [...order].reverse()) {
    for (const branchName of commit.branches) {
      if (keep(branchName) && !seen.has(branchName)) {
        seen.add(branchName);
        heads.push({ name: branchName, commit });
      }
    }
  }
  const main = opts.main ?? TRUNKS.find((trunk) => seen.has(trunk)) ?? headBranch ?? heads[0]?.name ?? 'main';

  // each branch claims its first-parent chain, down to a commit another branch has
  const owner = new Map<string, string>();
  const names = new Set<string>();
  const claim = (name: string, from: Commit | undefined) => {
    for (let commit = from; commit && !owner.has(commit.hash); commit = byHash.get(commit.parents[0])) {
      owner.set(commit.hash, name);
      names.add(name);
    }
  };
  const pos = new Map(order.map((commit, i) => [commit.hash, i]));
  const mainHead = heads.find((entry) => entry.name === main);
  claim(main, mainHead?.commit ?? (heads.length ? undefined : order[order.length - 1]));
  heads
    .filter((entry) => entry.name !== main)
    .sort(
      (left, right) => rank(left.name) - rank(right.name) || pos.get(right.commit.hash)! - pos.get(left.commit.hash)!,
    )
    .forEach((entry) => claim(entry.name, entry.commit));
  const fresh = (name: string) => {
    let candidate = name;
    for (let i = 2; names.has(candidate) || all.has(candidate); i++) {
      candidate = `${name}-${i}`;
    }
    return candidate;
  };
  let unnamed = 0;
  for (const commit of [...order].reverse()) {
    for (const parent of commit.parents.slice(1)) {
      if (!owner.has(parent)) {
        claim(fresh(mergedName(commit.subject) ?? `branch-${++unnamed}`), byHash.get(parent));
      }
    }
  }
  for (const commit of [...order].reverse()) {
    if (!owner.has(commit.hash)) {
      claim(commit.hash === order[0]?.hash ? main : fresh(`branch-${++unnamed}`), commit);
    }
  }

  // branch names the panel cannot read get a safe name and the real one as a label
  const panelName = new Map<string, string>();
  const labels = new Map<string, string>();
  for (const name of new Set(owner.values())) {
    if (NAME_RE.test(name)) {
      panelName.set(name, name);
    } else {
      const safe = fresh(name.replace(/[^\p{L}\p{N}_./-]+/gu, '-').replace(/^[^\p{L}\p{N}_]+/u, '') || 'branch');
      names.add(safe);
      panelName.set(name, safe);
      labels.set(name, name);
    }
  }

  const prop = (value: string) => (PLAIN_RE.test(value) ? value : quote(value));
  const body: string[] = [];
  const created = new Set([main]);
  const head = new Map<string, string>();
  let current = main;
  let octopus = false;
  for (const commit of order) {
    const branch = owner.get(commit.hash)!;
    const name = panelName.get(branch)!;
    if (!created.has(branch)) {
      created.add(branch);
      const base = commit.parents[0];
      const label = labels.has(branch) ? ` [label: ${quote(labels.get(branch)!)}]` : '';
      body.push(`branch ${name}${base ? ` from ${base}` : ''}${label}`);
      current = branch;
    } else if (current !== branch) {
      body.push(`checkout ${name}`);
      current = branch;
    }
    const props = [`id: ${commit.hash}`];
    if (commit.tags.length) {
      props.push(`tag: ${prop(commit.tags[0])}`);
    }
    const msg = commit.subject ? ` ${gitText(commit.subject)}` : '';
    const from = commit.parents[1];
    if (from) {
      octopus ||= commit.parents.length > 2;
      const other = owner.get(from)!;
      // merge by branch name while its tip is the merged commit, else by commit id
      const target = other !== branch && head.get(other) === from ? panelName.get(other)! : from;
      body.push(`merge ${target}${msg} [${props.join(', ')}]`);
    } else {
      body.push(`commit${msg} [${props.join(', ')}]`);
    }
    head.set(branch, commit.hash);
    body.push(...commit.tags.slice(1).map((tag) => `tag ${tag}`));
  }
  if (octopus) {
    warnings.push({ line: 1, message: 'merges of more than two branches are drawn with their first two parents' });
  }
  const header = [`direction: ${opts.direction ?? 'up'}`];
  if (main !== 'main') {
    header.push(`main: ${prop(panelName.get(main) ?? main)}`);
  }
  const source = [
    `git history ${quote(opts.title ?? 'git log')} {`,
    ...[...propLines(header, body.length > 0), ...body].map((line) => (line ? '  ' + line : line)),
    '}',
    '',
  ].join('\n');
  return { source, warnings };
}

export interface GitActivityOptions {
  /** panel title, default "commits" */
  title?: string;
  /** first and last day drawn, YYYY-MM-DD; default the first and last commit */
  from?: string;
  to?: string;
}

/**
 * Commits per day as a calendar heatmap. Reads one date per line, as
 * `git log --format=%ad --date=short` prints them; other lines are skipped.
 */
export function fromGitActivity(log: string, opts: GitActivityOptions = {}): ConvertResult {
  const commitsPerDay = new Map<string, number>();
  for (const line of log.split('\n')) {
    const day = /^\s*(\d{4}-\d{2}-\d{2})/.exec(line)?.[1];
    if (day) {
      commitsPerDay.set(day, (commitsPerDay.get(day) ?? 0) + 1);
    }
  }
  const warnings: ConvertResult['warnings'] = [];
  if (!commitsPerDay.size) {
    warnings.push({ line: 0, message: 'git: no commits in the range' });
  }
  const sorted = [...commitsPerDay].sort(([firstDay], [secondDay]) => (firstDay < secondDay ? -1 : 1));
  const props = ['type: heatmap', 'unit: commits'];
  const from = opts.from ?? sorted[0]?.[0];
  const to = opts.to ?? sorted.at(-1)?.[0];
  if (from && to) {
    props.push(`from: ${from}`, `to: ${to}`);
  }
  const lines = [`calendar commits ${quote(opts.title ?? 'commits')} {`];
  lines.push(...propLines(props, sorted.length > 0).map((line) => (line ? '  ' + line : line)));
  for (const [day, count] of sorted) {
    lines.push(`  ${day}: ${count}`);
  }
  lines.push('}');
  return { source: lines.join('\n') + '\n', warnings };
}
