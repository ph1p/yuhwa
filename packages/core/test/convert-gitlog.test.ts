import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromGitLog, isGitLog } from '../src/convert/gitlog.ts';
import { parse, render, toSource } from '../src/index.ts';
import type { Graph } from '../src/plugins/git/parse.ts';

/** `git log --branches --tags --format=%h%x09%p%x09%D%x09%s` of a small repo, newest first */
const LOG = [
  '3bfef02\tffc97af\twip\twip work',
  'ffc97af\tf54a8c5\tHEAD -> main, origin/main\tafter',
  "f54a8c5\tc24f701 ab6d00b\ttag: v0.2.0, tag: latest\tMerge branch 'feature/login'",
  'ab6d00b\t5f6700d\tfeature/login\tmore login',
  "5f6700d\tab9bd4c c24f701\t\tMerge branch 'main' into feature/login",
  "c24f701\t159e4f1 499317d\ttag: v0.1.1\tMerge branch 'fix/cache'",
  '499317d\t159e4f1\t\tcache headers',
  '159e4f1\tdac7aa7\t\tfix typo',
  'ab9bd4c\ta204d55\t\toauth',
  'a204d55\tdac7aa7\t\tlogin form',
  'dac7aa7\t\ttag: v0.1.0\tinit',
].join('\n');

/** converts, checks the result parses without diagnostics, and returns the graph */
function convertLog(log: string, opts = {}) {
  const result = fromGitLog(log, opts);
  const diagram = parse(result.source);
  assert.deepEqual(diagram.diagnostics, [], result.source);
  return { ...result, graph: diagram.panels[0].data as Graph };
}

/** each commit's id with its parents' ids, as in the log */
const parents = (graph: Graph) =>
  Object.fromEntries(
    graph.commits.map((commit) => [
      commit.id,
      commit.parents.map((parentIndex) => graph.commits[parentIndex].id).join(' '),
    ]),
  );

test('gitlog: rebuilds branches, merges and tags from the parent links', () => {
  const { source, graph, warnings } = convertLog(LOG);
  assert.deepEqual(warnings, []);
  assert.deepEqual(
    graph.branches.map((branch) => branch.name),
    ['main', 'feature/login', 'fix/cache', 'wip'],
  );
  // every commit keeps exactly the parents git recorded
  assert.deepEqual(parents(graph), {
    dac7aa7: '',
    a204d55: 'dac7aa7',
    ab9bd4c: 'a204d55',
    '159e4f1': 'dac7aa7',
    '499317d': '159e4f1',
    c24f701: '159e4f1 499317d',
    '5f6700d': 'ab9bd4c c24f701',
    ab6d00b: '5f6700d',
    f54a8c5: 'c24f701 ab6d00b',
    ffc97af: 'f54a8c5',
    '3bfef02': 'ffc97af',
  });
  const lane = (id: string) =>
    graph.branches.find((branch) => branch.lane === graph.commits.find((commit) => commit.id === id)!.lane)!.name;
  assert.equal(lane('499317d'), 'fix/cache', 'a deleted branch is named after its merge');
  assert.equal(lane('ab6d00b'), 'feature/login');
  assert.deepEqual(graph.commits.find((commit) => commit.id === 'f54a8c5')!.tags, ['v0.2.0', 'latest']);
  assert.match(source, /^git history "git log" \[direction: down\] \{/);
  assert.match(source, /merge fix\/cache "Merge branch 'fix\/cache'" \[id: c24f701, tag: v0\.1\.1\]/);
});

test('gitlog: the same history given oldest first comes out the same', () => {
  const reversed = LOG.split('\n').reverse().join('\n');
  assert.equal(fromGitLog(reversed).source, fromGitLog(LOG).source);
});

test('gitlog: merges by commit id when the merged branch has moved on', () => {
  const log = [
    // feature moves on (eee5) before main merges its older commit bbb2
    'ddd4\tccc3 bbb2\tHEAD -> main\tMerge early feature',
    'ccc3\taaa1\t\ton main',
    'eee5\tbbb2\tfeature\tlater on feature',
    'bbb2\taaa1\t\tfeature work',
    'aaa1\t\t\tinit',
  ].join('\n');
  const { source, graph } = convertLog(log);
  assert.match(source, /merge bbb2 "Merge early feature"/);
  assert.equal(parents(graph).ddd4, 'ccc3 bbb2');
  assert.equal(parents(graph).eee5, 'bbb2');
});

test('gitlog: a cut history drops the missing parents', () => {
  const log = ['ccc3\tbbb2\tHEAD -> main\tthird', 'bbb2\taaa1\t\tsecond'].join('\n');
  const { graph } = convertLog(log);
  assert.deepEqual(parents(graph), { bbb2: '', ccc3: 'bbb2' });
});

test('gitlog: trunk, unsafe branch names and quoting', () => {
  const log = [
    'ccc3\tbbb2\tweird+name\t"quoted" subject',
    'bbb2\taaa1\tHEAD -> master\tsecond',
    'aaa1\t\ttag: release 1\tfirst',
  ].join('\n');
  const { source, graph } = convertLog(log, { title: 'repo' });
  assert.match(source, /\[direction: down, main: master\]/);
  assert.match(source, /branch weird-name from bbb2 \[label: "weird\+name"\]/);
  assert.match(source, /tag: "release 1"/);
  assert.equal(graph.commits[2].msg, '"quoted" subject');
});

test('gitlog: detection and conversion through toSource', () => {
  assert.equal(isGitLog(LOG), true);
  assert.equal(isGitLog('a -> b'), false);
  assert.equal(isGitLog('commit abc\nAuthor: x'), false);
  const result = toSource(LOG);
  assert.equal(result.format, 'git');
  assert.deepEqual(result.diagnostics, []);
  assert.equal(render(LOG).diagnostics.length, 0);
});

test('git panel: merge takes a commit id or tag', () => {
  const diagram = parse(`git g {
  commit "a" [id: a]
  branch f
  commit "b" [id: b, tag: t]
  commit "c" [id: c]
  checkout main
  merge b
  merge t "again"
  merge nope
}`);
  const graph = diagram.panels[0].data as Graph;
  assert.deepEqual(
    graph.commits.slice(3).map((commit) => [commit.msg, commit.parents]),
    [
      ['Merge b', [0, 1]],
      ['again', [3, 1]],
    ],
  );
  assert.deepEqual(
    diagram.diagnostics.map((diagnostic) => diagnostic.message),
    ['git: unknown branch, commit or tag "nope"'],
  );
});
