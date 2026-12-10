import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const CLI = join(import.meta.dirname, '../src/cli/index.ts');
const run = (args: string[], input = '', cwd?: string) =>
  spawnSync(process.execPath, [CLI, ...args], { input, encoding: 'utf8', cwd });

/** git without the user's own config, so the test repo is the same everywhere */
const ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@t',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@t',
};

function withRepo(fn: (dir: string, git: (...args: string[]) => string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'yuhwa-from-'));
  const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], { env: ENV, encoding: 'utf8' });
  try {
    git('init', '-q', '-b', 'main');
    fn(dir, git);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('cli: from git draws the history of a repository', () => {
  withRepo((dir, git) => {
    git('commit', '-q', '--allow-empty', '-m', 'init');
    git('tag', 'v1');
    git('checkout', '-q', '-b', 'feature');
    git('commit', '-q', '--allow-empty', '-m', 'work');
    git('checkout', '-q', 'main');
    git('commit', '-q', '--allow-empty', '-m', 'fix');
    git('merge', '-q', '--no-ff', '-m', "Merge branch 'feature'", 'feature');
    const result = run(['from', 'git', dir, '--title', 'demo']);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^git history "demo" \{\n {2}direction: up\n/);
    assert.match(result.stdout, /commit init \[id: [0-9a-f]+, tag: v1\]/);
    assert.match(result.stdout, /branch feature from [0-9a-f]+/);
    assert.match(result.stdout, /merge feature Merge branch 'feature'/);
    assert.equal(run(['check', '-'], result.stdout).status, 0);
    // --max cuts the history; -o .svg renders instead of printing source
    assert.equal((run(['from', 'git', dir, '--max', '2']).stdout.match(/\[id:/g) ?? []).length, 2);
    const out = join(dir, 'h.svg');
    assert.equal(run(['from', 'git', dir, '-o', out]).status, 0);
    assert.match(readFileSync(out, 'utf8'), /^<svg/);
    // without a folder the first argument is a revision of the current repository
    const range = run(['from', 'git', 'v1..main'], '', dir);
    assert.equal(range.status, 0, range.stderr);
    assert.doesNotMatch(range.stdout, /"init"/);
    assert.match(
      run(['from', 'git', '--direction', 'left'], '', dir).stdout,
      /^git history "[^"]+" \{\n {2}direction: left\n/m,
    );
    assert.match(range.stdout, /commit fix \[/);
  });
});

test('cli: from tree lists the files with their git status', () => {
  withRepo((dir, git) => {
    mkdirSync(join(dir, 'src'));
    writeFileSync(join(dir, 'src/a.ts'), 'a');
    writeFileSync(join(dir, 'gone.md'), 'x');
    writeFileSync(join(dir, '.gitignore'), 'secret.txt\n');
    git('add', '.');
    git('commit', '-q', '-m', 'init');
    writeFileSync(join(dir, 'src/a.ts'), 'changed');
    writeFileSync(join(dir, 'new.ts'), 'n');
    writeFileSync(join(dir, 'secret.txt'), 's');
    rmSync(join(dir, 'gone.md'));
    const result = run(['from', 'tree', dir, '--title', 'repo', '--sizes']);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^treeview files "repo" \{\n {2}sort: folders\n/);
    assert.match(result.stdout, /a\.ts \[modified, size: "7 B"\]/);
    assert.match(result.stdout, /new\.ts \[added, size: "1 B"\]/);
    assert.match(result.stdout, /gone\.md \[deleted\]/);
    assert.doesNotMatch(result.stdout, /secret/);
    // a subfolder lists its own files, with the status read relative to it
    const sub = run(['from', 'tree', join(dir, 'src')]);
    assert.match(sub.stdout, /^ {2}a\.ts \[modified\]$/m);
    assert.doesNotMatch(sub.stdout, /new\.ts/);
    // --no-git walks the folder and sees ignored files too
    assert.match(run(['from', 'tree', dir, '--no-git']).stdout, /secret\.txt/);
  });
});

test('cli: from sql reads a schema file or stdin; convert detects SQL and git logs', () => {
  const schema =
    'CREATE TABLE users (id int PRIMARY KEY);\nCREATE TABLE posts (id int PRIMARY KEY, user_id int REFERENCES users(id));\n';
  const result = run(['from', 'sql', '-'], schema);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /posts -- users/);
  assert.match(run(['convert', '-'], schema).stdout, /posts -- users/);
  const log = 'bbbb\taaaa\tHEAD -> main\tsecond\naaaa\t\t\tfirst\n';
  assert.match(run(['convert', '-'], log).stdout, /^git history/);
  assert.match(run(['from', 'sql']).stderr, /missing schema file/);
});

test('cli: from without a known kind exits 1', () => {
  assert.match(run(['from']).stderr, /from: missing kind/);
  const result = run(['from', 'nope']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /from: unknown kind "nope"/);
  assert.match(run(['from', 'git', tmpdir()]).stderr, /is not a git repository/);
});

test('cli: from data reads a table from a file or stdin; --as and --col steer it', () => {
  const csv = 'Status,Title,Owner\nTo Do,Login,Ana\nDone,Search,Ben\n';
  const result = run(['from', 'data', '-'], csv);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^kanban data/m);
  assert.match(result.stdout, /\n {4}Login \[owner: Ana\]/);
  const chart = run(['from', 'data', '-', '--as', 'chart', '--col', 'label=Owner', '--type', 'pie'], csv);
  assert.match(chart.stdout, /chart data "Data" \{\n {2}type: pie\n\n {2}Ana: 1\n {2}Ben: 1\n\}/);
  assert.match(run(['from', 'data', '-', '--col', 'nope=x'], csv).stderr, /--col takes role=Column/);
  assert.match(run(['from', 'data', '-', '--col', 'label=Missing'], csv).stderr, /no column "Missing"/);
  assert.match(run(['from', 'data']).stderr, /missing file/);
});

test('cli: from passes diagram options with --set and --direction', () => {
  const csv = 'Status,Title\nTo Do,Login\nDone,Search\n';
  // a key the panel takes goes into its header, a setting onto its own line
  const set = run(['from', 'data', '-', '--set', 'theme=paper', '--set', 'color=green'], csv);
  assert.equal(set.status, 0, set.stderr);
  assert.match(set.stdout, /^theme: paper$/m);
  assert.match(set.stdout, /^kanban data "Data" \{\n {2}color: green\n/m);
  const schema = 'CREATE TABLE users (id int PRIMARY KEY);\n';
  assert.match(run(['from', 'sql', '-', '--direction', 'left'], schema).stdout, /^direction: left$/m);
  assert.match(run(['from', 'data', '-', '--set', 'nope=1'], csv).stderr, /--set nope is not a setting/);
  assert.match(run(['from', 'data', '-', '--set', 'theme'], csv).stderr, /--set takes key=value/);
});

test('cli: from git --activity counts commits per day', () => {
  withRepo((dir) => {
    const commitEnv = (date: string) => ({
      ...ENV,
      GIT_AUTHOR_DATE: `${date}T12:00:00`,
      GIT_COMMITTER_DATE: `${date}T12:00:00`,
    });
    for (const date of ['2026-03-02', '2026-03-02', '2026-03-05']) {
      execFileSync('git', ['-C', dir, 'commit', '-q', '--allow-empty', '-m', 'x'], { env: commitEnv(date) });
    }
    const result = run(['from', 'git', dir, '--activity', '--since', '2026-01-01', '--title', 'team']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      result.stdout,
      'calendar commits "team" {\n  type: heatmap\n  unit: commits\n  from: 2026-03-02\n  to: 2026-03-05\n\n  2026-03-02: 2\n  2026-03-05: 1\n}\n',
    );
  });
});

test('cli: from deps draws the packages of a workspace', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yuhwa-deps-'));
  try {
    const pkg = (path: string, json: object) => {
      mkdirSync(join(dir, path), { recursive: true });
      writeFileSync(join(dir, path, 'package.json'), JSON.stringify(json));
    };
    pkg('.', { name: 'root', private: true });
    writeFileSync(join(dir, 'pnpm-workspace.yaml'), "packages:\n  - 'packages/*'\n  - apps/web # the site\n");
    pkg('packages/core', { name: '@acme/core', version: '1.0.0', dependencies: { lodash: '^4' } });
    pkg('packages/ui', { name: '@acme/ui', dependencies: { '@acme/core': 'workspace:*' } });
    pkg('apps/web', { name: 'web', devDependencies: { '@acme/ui': 'workspace:*' } });
    const result = run(['from', 'deps', dir]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^title: root$/m);
    assert.match(result.stdout, /^acme_ui -> acme_core$/m);
    assert.match(result.stdout, /^web --> acme_ui$/m);
    assert.doesNotMatch(result.stdout, /lodash/);
    assert.match(run(['from', 'deps', dir, '--external']).stdout, /^acme_core -> lodash: "\^4"$/m);
    assert.doesNotMatch(run(['from', 'deps', dir, '--production']).stdout, /web -->/);
    assert.match(run(['from', 'deps', tmpdir()]).stderr, /no package.json/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
