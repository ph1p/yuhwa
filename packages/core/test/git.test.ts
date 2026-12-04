import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, parse, type PartEdit } from '../src/index.ts';
import { gitKind } from '../src/plugins/git.ts';

const SRC = `git flow "Release flow" {
  commit "init" [id: a1]
  tag v0
  commit
  branch feature/login
  commit "login form"
  commit "tests" [highlight]
  checkout main
  commit "fix typo" [tag: v1.0.1]
  branch empty from a1
  checkout main
  merge feature/login [tag: v1.1]
  branch hotfix from feature/login
  cherry-pick a1 "again"
}
`;

const ed = (edit: PartEdit, src = SRC) => editPart(src, 'flow', edit);
const set = (id: string, key: string, value: string | null, src = SRC) => ed({ op: 'set', id, key, value }, src).source;
const parts = (src = SRC) => gitKind.parts!(parse(src).panels[0].data as any);
const clean = (src: string) => assert.deepEqual(parse(src).diagnostics, []);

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
  assert.equal(gitKind.adds, 'commit');
  assert.ok(Object.keys(gitKind.options!).every((k) => gitKind.help?.[k]));
});

test('git: sets a commit message, type and colour in place', () => {
  assert.equal(set('c3', 'text', 'login "form"'), SRC.replace('"login form"', String.raw`"login \"form\""`));
  assert.equal(set('c2', 'text', 'wip'), SRC.replace('  commit\n', '  commit "wip"\n'));
  assert.equal(set('a1', 'text', null), SRC.replace('commit "init" [id: a1]', 'commit [id: a1]'));
  assert.equal(
    set('v1.1', 'text', 'Merge login'),
    SRC.replace('merge feature/login [', 'merge feature/login "Merge login" ['),
  );
  assert.equal(set('c7', 'text', 'pick'), SRC.replace('"again"', '"pick"'));
  assert.equal(set('c4', 'type', 'reverse'), SRC.replace('[highlight]', '[reverse]'));
  assert.equal(set('c4', 'type', 'normal'), SRC.replace(' [highlight]', ''));
  assert.equal(set('c3', 'type', 'odd'), SRC);
  assert.equal(set('c3', 'color', 'red'), SRC.replace('"login form"', '"login form" [red]'));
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

test('git: moves, removes and adds commits', () => {
  const down = ed({ op: 'down', id: 'c3' });
  assert.equal(
    down.source,
    SRC.replace(
      '  commit "login form"\n  commit "tests" [highlight]',
      '  commit "tests" [highlight]\n  commit "login form"',
    ),
  );
  assert.equal(down.id, 'c4');
  // a commit moves with the tag lines after it
  const a = ed({ op: 'down', id: 'a1' });
  assert.match(a.source, /\{\n {2}commit\n {2}commit "init" \[id: a1\]\n {2}tag v0\n {2}branch/);
  assert.equal(ed({ op: 'up', id: 'c3' }).source, SRC, 'not past a branch line');
  const gone = ed({ op: 'remove', id: 'c4' }).source;
  assert.equal(gone, SRC.replace('  commit "tests" [highlight]\n', ''));
  assert.equal(ed({ op: 'remove', id: 'a1' }).source, SRC);
  const r = ed({ op: 'add' });
  assert.match(r.source, /cherry-pick a1 "again"\n {2}commit "New commit"\n\}/);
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
  assert.match(add.source, /commit "tests" \[highlight\]\n {2}commit "New commit"\n {2}checkout main/);
  assert.equal(add.id, 'c5');
  const e = ed({ op: 'add', id: 'empty' });
  assert.match(e.source, /branch empty from a1\n {2}commit "New commit"\n {2}checkout main/);
  clean(e.source);
});
