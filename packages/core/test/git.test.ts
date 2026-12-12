import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, parse, render, setPartTone, type PartEdit } from '../src/index.ts';
import type { Diagnostic } from '../src/core/types.ts';
import { gitEditing, gitKind } from '../src/plugins/git.ts';
import { renderText } from '../src/index.ts';
import { panelHandles } from '../src/core/edit/editing.ts';

const errors = (d: { diagnostics: Diagnostic[] }) => d.diagnostics.filter((x) => x.severity === 'error');

const SRC = `git flow "Release flow" {
  commit init [id: a1]
  tag v0
  commit
  branch feature/login
  commit login form
  commit tests [highlight]
  checkout main
  commit fix typo [tag: v1.0.1]
  branch empty from a1
  checkout main
  merge feature/login [tag: v1.1]
  branch hotfix from feature/login
  cherry-pick a1 again
}
`;

const ed = (edit: PartEdit, src = SRC) => editPart(src, 'flow', edit);
const set = (id: string, key: string, value: string | null, src = SRC) => ed({ op: 'set', id, key, value }, src).source;
const parts = (src = SRC) => gitEditing.parts!(parse(src).panels[0].data as any);
const clean = (src: string) => assert.deepEqual(parse(src).diagnostics, []);

type Git = {
  branches: { name: string; label?: string }[];
  commits: { lane: number; msg: string; parents: number[]; type?: string; pick?: number; id?: string }[];
};

test('git: parts list branches and commits with fields and safe moves', () => {
  clean(SRC);
  const list = parts();
  const by = Object.fromEntries(list.map((p) => [p.id, p]));
  assert.deepEqual(
    list.map((p) => p.id),
    ['feature/login', 'empty', 'hotfix', 'a1', 'c2', 'c3', 'c4', 'v1.0.1', 'v1.1', 'c7'],
  );
  assert.deepEqual(by['feature/login'].actions, ['add']);
  assert.deepEqual(by.empty.actions, ['add', 'remove']);
  assert.equal(by.empty.adds, 'commit');
  assert.deepEqual(by.a1.values, { text: 'init', id: 'a1', type: 'normal' });
  assert.deepEqual(by.c4.values, { text: 'tests', type: 'highlight' });
  assert.deepEqual(by['v1.1'].values, { tag: 'v1.1', type: 'normal' });
  assert.deepEqual(by.c7.values, { text: 'again', type: 'normal' });
  // a1 is cherry-picked: removing it would break the pick
  assert.deepEqual(by.a1.actions, ['down']);
  assert.deepEqual(by.c3.actions, ['down', 'remove']);
  assert.deepEqual(by.c4.actions, ['up', 'remove']);
  assert.equal(gitEditing.adds, 'commit');
  assert.ok(Object.keys(gitKind.options!).every((k) => gitKind.help?.[k]));
});

test('git: sets a commit message, type and color in place', () => {
  assert.equal(set('c3', 'text', 'login "form"'), SRC.replace('login form', 'login "form"'));
  assert.equal(set('c2', 'text', 'wip'), SRC.replace('  commit\n', '  commit wip\n'));
  assert.equal(set('a1', 'text', null), SRC.replace('commit init [id: a1]', 'commit [id: a1]'));
  assert.equal(
    set('v1.1', 'text', 'Merge login'),
    SRC.replace('merge feature/login [', 'merge feature/login Merge login ['),
  );
  assert.equal(set('c7', 'text', 'pick'), SRC.replace('a1 again', 'a1 pick'));
  assert.equal(set('c4', 'type', 'reverse'), SRC.replace('[highlight]', '[reverse]'));
  assert.equal(set('c4', 'type', 'normal'), SRC.replace(' [highlight]', ''));
  assert.equal(set('c3', 'type', 'odd'), SRC);
  assert.equal(set('c3', 'color', 'red'), SRC.replace('login form', 'login form [red]'));
  assert.equal(set('a1', 'color', 'red'), SRC.replace('[id: a1]', '[id: a1, red]'));
});

test('git: renaming an id or tag follows the refs to it', () => {
  const r = ed({ op: 'set', id: 'a1', key: 'id', value: 'b2' });
  assert.equal(r.id, 'b2');
  assert.equal(r.source, SRC.replaceAll('a1', 'b2'));
  clean(r.source);
  // dropping an id a cherry-pick needs is refused
  assert.equal(set('a1', 'id', null), SRC);
  assert.equal(set('a1', 'id', 'two words'), SRC);
  const t = ed({ op: 'set', id: 'v1.0.1', key: 'tag', value: 'v1.0.2' });
  assert.equal(t.id, 'v1.0.2');
  assert.equal(t.source, SRC.replace('v1.0.1', 'v1.0.2'));
  assert.equal(ed({ op: 'set', id: 'c3', key: 'id', value: 'x9' }).id, 'x9');
});

test('git: renaming an id follows a merge that names it', () => {
  const src = `git flow {
  commit one [id: a1]
  branch f
  commit two
  checkout main
  commit three
  merge a1
}
`;
  clean(src);
  const renamed = ed({ op: 'set', id: 'a1', key: 'id', value: 'b2' }, src);
  assert.equal(renamed.source, src.replaceAll('a1', 'b2'));
  clean(renamed.source);
});

test('git: moves, removes and adds commits', () => {
  const down = ed({ op: 'down', id: 'c3' });
  assert.equal(
    down.source,
    SRC.replace('  commit login form\n  commit tests [highlight]', '  commit tests [highlight]\n  commit login form'),
  );
  assert.equal(down.id, 'c4');
  // a commit moves with the tag lines after it
  const a = ed({ op: 'down', id: 'a1' });
  assert.match(a.source, /\{\n {2}commit\n {2}commit init \[id: a1\]\n {2}tag v0\n {2}branch/);
  assert.equal(ed({ op: 'up', id: 'c3' }).source, SRC, 'not past a branch line');
  const gone = ed({ op: 'remove', id: 'c4' }).source;
  assert.equal(gone, SRC.replace('  commit tests [highlight]\n', ''));
  assert.equal(ed({ op: 'remove', id: 'a1' }).source, SRC);
  const r = ed({ op: 'add' });
  assert.match(r.source, /cherry-pick a1 again\n {2}commit New commit\n\}/);
  assert.equal(r.id, 'c8');
  clean(r.source);
});

test('git: renames, relabels, empties and grows branches', () => {
  const r = ed({ op: 'set', id: 'feature/login', key: 'text', value: 'feat/auth' });
  assert.equal(r.id, 'feat/auth');
  assert.equal(r.source, SRC.replaceAll('feature/login', 'feat/auth'));
  clean(r.source);
  assert.equal(set('feature/login', 'text', 'hotfix'), SRC, 'a name in use is refused');
  assert.equal(set('feature/login', 'text', 'a1'), SRC, 'a commit id is refused');
  assert.equal(set('feature/login', 'text', 'bad name'), SRC);
  assert.equal(
    set('hotfix', 'label', 'Hot fix'),
    SRC.replace('from feature/login', 'from feature/login [label: Hot fix]'),
  );
  assert.equal(set('hotfix', 'order', '0'), SRC.replace('from feature/login', 'from feature/login [order: 0]'));
  assert.equal(set('hotfix', 'order', 'x'), SRC);
  assert.equal(set('empty', 'color', 'teal'), SRC.replace('from a1', 'from a1 [teal]'));
  assert.equal(ed({ op: 'remove', id: 'empty' }).source, SRC.replace('  branch empty from a1\n', ''));
  assert.equal(ed({ op: 'remove', id: 'feature/login' }).source, SRC);
  const add = ed({ op: 'add', id: 'feature/login' });
  assert.match(add.source, /commit tests \[highlight\]\n {2}commit New commit\n {2}checkout main/);
  assert.equal(add.id, 'c5');
  const e = ed({ op: 'add', id: 'empty' });
  assert.match(e.source, /branch empty from a1\n {2}commit New commit\n {2}checkout main/);
  clean(e.source);
});

test('git: branches, merges, tags and warnings', () => {
  const d = parse(
    'git g {\n  main: trunk\n  commit "a" [tag: v1]\n  branch feat\n  commit b\n  checkout trunk\n  merge feat [tag: v2]\n  tag v2.1\n  checkout nope\n  merge trunk\n}\n',
  );
  const g = d.panels[0].data as {
    branches: { name: string }[];
    commits: { lane: number; msg: string; parents: number[]; merge: boolean; tags: string[] }[];
  };
  assert.deepEqual(
    g.branches.map((b) => b.name),
    ['trunk', 'feat'],
  );
  assert.deepEqual(
    g.commits.map((c) => c.msg),
    ['a', 'b', 'Merge feat'],
  );
  assert.deepEqual(g.commits[1].parents, [0]);
  assert.equal(g.commits[1].lane, 1);
  assert.deepEqual(g.commits[2].parents, [0, 1]);
  assert.deepEqual(g.commits[2].tags, ['v2', 'v2.1']);
  const w = d.diagnostics.map((x) => [x.line, x.message]);
  assert.equal(w.length, 2, JSON.stringify(w));
  assert.equal(w[0][0], 9);
  assert.match(String(w[1][1]), /into itself/);
  for (const flag of ['', '\n  direction: down']) {
    const r = render(`git g {${flag}\n  commit\n  branch x\n  commit\n  checkout main\n  merge x\n}\n`);
    assert.deepEqual(errors(r), []);
    assert.match(r.svg, /panel-git/);
  }
});

test('git: layout offsets, handles, direction: down and a pinned panel', async () => {
  const { layout } = await import('../src/core/layout.ts');
  const { formatLayout, setProp } = await import('../src/core/edit.ts');
  const src = 'git flow {\n  commit "a" [tag: v1]\n  branch feat\n  commit b\n  checkout main\n  merge feat\n}\n';
  const base = layout(parse(src)).panels[0];
  const names = panelHandles(base).map((h) => h.part);
  assert.ok(names.includes('feat') && names.includes('v1') && names.includes('c2'), names.join(' '));

  // one-axis parts take one number, kept in x; a lane is named by its branch; `offset` is optional
  const nudges = '\nlayout {\n  flow at 100 50\n  flow feat by 30\n  flow c2 by 40\n}\n';
  const moved = parse(src + nudges);
  assert.deepEqual(moved.layout.panels, {
    flow: { at: { x: 100, y: 50 }, parts: { feat: { x: 30, y: 0 }, c2: { x: 40, y: 0 } } },
  });
  assert.deepEqual(moved.layout.nodes, {});
  assert.match(formatLayout(moved.layout), /flow at 100 50\n {2}flow feat by 30\n {2}flow c2 by 40\n/);
  const L = layout(moved).panels[0];
  assert.deepEqual([L.box.x, L.box.y], [100, 50]);
  const h = (p: typeof L, part: string) => panelHandles(p).find((x) => x.part === part)!;
  // offsets are relative to the box, so compare inside it
  assert.equal(h(L, 'feat').y - L.box.y, h(base, 'feat').y - base.box.y + 30);
  assert.equal(h(L, 'c2').x - L.box.x, h(base, 'c2').x - base.box.x + 40);

  // the same nudge keeps its meaning when the graph turns: lanes now move sideways
  const turned = src.replace('git flow {', 'git flow {\n  direction: down');
  const D0 = layout(parse(turned)).panels[0];
  const D = layout(parse(turned + nudges)).panels[0];
  assert.equal(h(D, 'feat').x - D.box.x, h(D0, 'feat').x - D0.box.x + 30);
  assert.equal(h(D, 'c2').y - D.box.y, h(D0, 'c2').y - D0.box.y + 40);

  const target = { kind: 'panel' as const, id: 'flow' };
  const edited = setProp(src, target, 'direction', 'down');
  assert.match(edited, /^git flow \{\n {2}direction: down\n\n {2}commit/);
  assert.equal(setProp(edited, target, 'direction', null), src);
});

test('git: left and up mirror the time axis', async () => {
  const { layout } = await import('../src/core/layout.ts');
  const src =
    'git flow {\n  direction: DIR\n  commit "a"\n  branch feat\n  commit b\n  checkout main\n  merge feat\n}\n';
  const laid = (direction: string) => layout(parse(src.replace('DIR', direction))).panels[0];
  const commitAt = (panel: ReturnType<typeof laid>, part: string, axis: 'x' | 'y') =>
    panelHandles(panel).find((handle) => handle.part === part)![axis] - panel.box[axis];
  for (const [forward, backward, axis] of [
    ['right', 'left', 'x'],
    ['down', 'up', 'y'],
  ] as const) {
    clean(src.replace('DIR', backward));
    const ahead = laid(forward);
    const behind = laid(backward);
    // the first commit comes first going forward and last going back
    assert.ok(commitAt(ahead, 'c1', axis) < commitAt(ahead, 'c3', axis));
    assert.ok(commitAt(behind, 'c1', axis) > commitAt(behind, 'c3', axis));
    assert.equal(behind.box.w, ahead.box.w);
    assert.equal(behind.box.h, ahead.box.h);
  }
  // lane labels sit where time starts: on the right for `left`
  assert.match(render(src.replace('DIR', 'left')).svg, /text-anchor="end"[^>]*>main</);
});

test('git: part names and panel layout lines', async () => {
  const { layout } = await import('../src/core/layout.ts');
  // a branch name wins over a commit id or tag; ids with ":" keep their name
  const src =
    'git flow {\n  commit "a" [id: feat]\n  commit "b" [id: "x:1", red, highlight]\n  branch feat\n  commit c\n}\n';
  const d = parse(src);
  const parts = panelHandles(layout(d).panels[0]).map((h) => h.part);
  assert.ok(parts.includes('feat') && parts.includes('c1') && parts.includes('x:1'), parts.join(' '));
  // git reads props with the core reader: a bare tone and a commit type
  const g = d.panels[0].data as { commits: { tone?: string; type?: string }[] };
  assert.deepEqual([g.commits[1].tone, g.commits[1].type], ['red', 'highlight']);

  // a panel takes no size in layout
  const sized = parse(src + 'layout {\n  flow at 0 0 size 10 10\n  flow c1\n}\n');
  assert.equal(sized.diagnostics.filter((x) => /takes only "at x y"|Bad panel part/.test(x.message)).length, 2);
  // a panel declared below the layout block still gets its pin
  const late = parse('layout {\n  flow at 12 24\n}\n' + src);
  assert.deepEqual(late.layout.panels?.flow?.at, { x: 12, y: 24 });
  assert.equal(late.layout.nodes.flow, undefined);
});

test('git: branch from, checkout -b, cherry-pick, commit types', () => {
  const d = parse(
    'git g {\n  commit "a" [tag: v1]\n  commit "b" [id: b1]\n  checkout -b feat\n  commit "c" [highlight]\n  switch -c fix\n  commit [type: reverse]\n  branch rel from v1 [label: "1.x"]\n  cherry-pick b1\n  checkout main\n  cherry-pick b1\n}\n',
  );
  const g = d.panels[0].data as Git;
  assert.deepEqual(
    g.branches.map((b) => b.name),
    ['main', 'feat', 'fix', 'rel'],
  );
  assert.equal(g.branches[3].label, '1.x');
  assert.equal(g.commits[2].type, 'highlight');
  assert.equal(g.commits[3].type, 'reverse');
  // rel starts at v1 (commit 0), the pick copies b1 (commit 1)
  const pick = g.commits[4];
  assert.deepEqual(pick.parents, [0]);
  assert.equal(pick.pick, 1);
  assert.equal(pick.msg, 'b');
  // picking onto the branch that already has it warns
  assert.equal(d.diagnostics.length, 1, JSON.stringify(d.diagnostics));
  assert.equal(d.diagnostics[0].line, 11);
  const r = render('git g {\n  commit\n  commit [id: x]\n  commit [id: x]\n}\n');
  assert.match(r.diagnostics[0].message, /x/);
  assert.match(render('git g {\n  commit [id: a]\n  branch b\n  cherry-pick a\n}\n').svg, /panel-git/);
});

describe('git: commit part ids', () => {
  const ids = (src: string) => gitEditing.parts!(parse(src).panels[0].data as any).map((p) => p.id);

  test('a c<n> fallback never repeats an explicit id', () => {
    const src = 'git g {\n  commit "x" [id: c2]\n  commit "y"\n}';
    assert.deepEqual(ids(src), ['c2', 'c2-2']);
    assert.match(setPartTone(src, 'g', 'c2-2', 'red'), /commit "y" \[red\]/);
    assert.match(setPartTone(src, 'g', 'c2', 'red'), /commit "x" \[id: c2, red\]/);
    // an explicit id later in the list keeps its name too
    assert.deepEqual(ids('git g {\n  commit "x"\n  commit "y" [id: c1]\n}'), ['c1-2', 'c1']);
  });
});

describe('git text form', () => {
  const source = [
    'git g {',
    '  commit init [tag: v1]',
    '  branch feat',
    '  commit work',
    '  checkout main',
    '  commit fix',
    '  merge feat [tag: v2]',
    '}',
  ].join('\n');

  test('draws the history oldest first with lanes', () => {
    assert.deepEqual(renderText(source).text.trimEnd().split('\n'), [
      '●    init (tag: v1)',
      '├─╮  branch feat',
      '│ ●  work',
      '● │  fix',
      '●─╯  Merge feat (tag: v2)',
    ]);
  });

  test('ascii uses plain characters only', () => {
    const ascii = renderText(source, { ascii: true }).text;
    assert.match(ascii, /^[\x20-\x7e\n]*$/);
    assert.match(ascii, /^\*-\/ {2}Merge feat/m);
  });
});
