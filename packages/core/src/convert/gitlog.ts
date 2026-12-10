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
import { propLines, q } from './mermaid/util.ts';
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
  const lines = input.split('\n').filter((l) => l.trim());
  return lines.length > 0 && lines.every((l) => LINE_RE.test(l.replace(/\r$/, '')));
}

/** `HEAD -> main, origin/main, tag: v1` → its branches and tags */
function readRefs(s: string): { branches: string[]; tags: string[]; head?: string } {
  const branches: string[] = [];
  const tags: string[] = [];
  let head: string | undefined;
  for (const raw of s.split(',')) {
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
function mergedName(subject: string): string | undefined {
  let m = subject.match(/^Merge (?:remote-tracking )?branch '([^']+)'/);
  if (m) {
    return m[1].replace(/^(?:origin|upstream)\//, '');
  }
  m = subject.match(/^Merge pull request #\d+ from (\S+)/);
  if (m) {
    return m[1].includes('/') ? m[1].slice(m[1].indexOf('/') + 1) : m[1];
  }
  m = subject.match(/^Merge branch "([^"]+)"/);
  return m?.[1];
}

/** oldest first, every parent before its children, otherwise in the order given */
function topoOrder(commits: Commit[], byHash: Map<string, Commit>): Commit[] {
  // git prints newest first; a log given oldest first has some parent before its child
  const at = new Map(commits.map((c, i) => [c.hash, i]));
  const oldestFirst = commits.some((c, i) => c.parents.some((p) => (at.get(p) ?? Infinity) < i));
  const given = oldestFirst ? commits : [...commits].reverse();
  const done = new Set<string>();
  const out: Commit[] = [];
  for (const start of given) {
    const stack: [Commit, number][] = [[start, 0]];
    while (stack.length) {
      const top = stack[stack.length - 1];
      const [c, i] = top;
      if (done.has(c.hash)) {
        stack.pop();
        continue;
      }
      const parent = c.parents[i] !== undefined ? byHash.get(c.parents[i]) : undefined;
      if (i < c.parents.length) {
        top[1]++;
        if (parent && !done.has(parent.hash)) {
          stack.push([parent, 0]);
        }
        continue;
      }
      done.add(c.hash);
      out.push(c);
      stack.pop();
    }
  }
  return out;
}

const rank = (name: string): number =>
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
    const m = line.match(LINE_RE);
    if (!m) {
      warnings.push({ line: i + 1, message: `could not read "${line}" (expected git log --format=${GIT_LOG_FORMAT})` });
      return;
    }
    if (byHash.has(m[1])) {
      return;
    }
    const refs = readRefs(m[3]);
    headBranch ??= refs.head;
    const c: Commit = {
      hash: m[1],
      parents: m[2].split(' ').filter(Boolean),
      branches: refs.branches,
      tags: refs.tags,
      subject: m[4].trim(),
      line: i + 1,
    };
    commits.push(c);
    byHash.set(c.hash, c);
  });
  // parents outside the log (a --max-count cut) are left out
  for (const c of commits) {
    c.parents = c.parents.filter((p) => byHash.has(p));
  }
  const order = topoOrder(commits, byHash);

  // a remote ref is dropped when the local branch of the same name is in the log
  const all = new Set(commits.flatMap((c) => c.branches));
  const keep = (b: string) => {
    const slash = b.indexOf('/');
    return slash < 0 || !all.has(b.slice(slash + 1));
  };
  const heads: { name: string; commit: Commit }[] = [];
  const seen = new Set<string>();
  for (const c of [...order].reverse()) {
    for (const b of c.branches) {
      if (keep(b) && !seen.has(b)) {
        seen.add(b);
        heads.push({ name: b, commit: c });
      }
    }
  }
  const main = opts.main ?? TRUNKS.find((t) => seen.has(t)) ?? headBranch ?? heads[0]?.name ?? 'main';

  // each branch claims its first-parent chain, down to a commit another branch has
  const owner = new Map<string, string>();
  const names = new Set<string>();
  const claim = (name: string, from: Commit | undefined) => {
    for (let c = from; c && !owner.has(c.hash); c = byHash.get(c.parents[0])) {
      owner.set(c.hash, name);
      names.add(name);
    }
  };
  const pos = new Map(order.map((c, i) => [c.hash, i]));
  const mainHead = heads.find((h) => h.name === main);
  claim(main, mainHead?.commit ?? (heads.length ? undefined : order[order.length - 1]));
  heads
    .filter((h) => h.name !== main)
    .sort((a, b) => rank(a.name) - rank(b.name) || pos.get(b.commit.hash)! - pos.get(a.commit.hash)!)
    .forEach((h) => claim(h.name, h.commit));
  const fresh = (name: string) => {
    let n = name;
    for (let i = 2; names.has(n) || all.has(n); i++) {
      n = `${name}-${i}`;
    }
    return n;
  };
  let unnamed = 0;
  for (const c of [...order].reverse()) {
    for (const p of c.parents.slice(1)) {
      if (!owner.has(p)) {
        claim(fresh(mergedName(c.subject) ?? `branch-${++unnamed}`), byHash.get(p));
      }
    }
  }
  for (const c of [...order].reverse()) {
    if (!owner.has(c.hash)) {
      claim(c.hash === order[0]?.hash ? main : fresh(`branch-${++unnamed}`), c);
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

  const prop = (v: string) => (PLAIN_RE.test(v) ? v : q(v));
  const body: string[] = [];
  const created = new Set([main]);
  const head = new Map<string, string>();
  let current = main;
  let octopus = false;
  for (const c of order) {
    const branch = owner.get(c.hash)!;
    const name = panelName.get(branch)!;
    if (!created.has(branch)) {
      created.add(branch);
      const base = c.parents[0];
      const label = labels.has(branch) ? ` [label: ${q(labels.get(branch)!)}]` : '';
      body.push(`branch ${name}${base ? ` from ${base}` : ''}${label}`);
      current = branch;
    } else if (current !== branch) {
      body.push(`checkout ${name}`);
      current = branch;
    }
    const props = [`id: ${c.hash}`];
    if (c.tags.length) {
      props.push(`tag: ${prop(c.tags[0])}`);
    }
    const msg = c.subject ? ` ${gitText(c.subject)}` : '';
    const from = c.parents[1];
    if (from) {
      octopus ||= c.parents.length > 2;
      const other = owner.get(from)!;
      // merge by branch name while its tip is the merged commit, else by commit id
      const target = other !== branch && head.get(other) === from ? panelName.get(other)! : from;
      body.push(`merge ${target}${msg} [${props.join(', ')}]`);
    } else {
      body.push(`commit${msg} [${props.join(', ')}]`);
    }
    head.set(branch, c.hash);
    body.push(...c.tags.slice(1).map((t) => `tag ${t}`));
  }
  if (octopus) {
    warnings.push({ line: 1, message: 'merges of more than two branches are drawn with their first two parents' });
  }
  const header = [`direction: ${opts.direction ?? 'up'}`];
  if (main !== 'main') {
    header.push(`main: ${prop(panelName.get(main) ?? main)}`);
  }
  const source = [
    `git history ${q(opts.title ?? 'git log')} {`,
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
  const lines = [`calendar commits ${q(opts.title ?? 'commits')} {`];
  lines.push(...propLines(props, sorted.length > 0).map((line) => (line ? '  ' + line : line)));
  for (const [day, count] of sorted) {
    lines.push(`  ${day}: ${count}`);
  }
  lines.push('}');
  return { source: lines.join('\n') + '\n', warnings };
}
