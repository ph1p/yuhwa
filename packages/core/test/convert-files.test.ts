import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatSize, fromFiles, parseGitStatus } from '../src/convert/files.ts';
import { parse } from '../src/index.ts';

const clean = (source: string) => assert.deepEqual(parse(source).diagnostics, [], source);

test('files: paths become a tree, folders first', () => {
  const result = fromFiles(['README.md', 'src/index.ts', './src/util/a.ts', 'src\\util\\b.ts', 'package.json', '']);
  clean(result.source);
  assert.equal(
    result.source,
    `treeview files "files" {
  sort: folders

  src/
    util/
      a.ts
      b.ts
    index.ts
  package.json
  README.md
}
`,
  );
});

test('files: git status marks, deleted files and sizes', () => {
  const status = parseGitStatus(
    [' M src/a.ts', '?? new.ts', 'A  added.ts', ' D src/gone.ts', 'R  old.ts -> src/moved.ts', 'MM both.ts', ''].join(
      '\n',
    ),
  );
  assert.deepEqual(status, {
    'src/a.ts': 'modified',
    'new.ts': 'added',
    'added.ts': 'added',
    'src/gone.ts': 'deleted',
    'src/moved.ts': 'renamed',
    'both.ts': 'modified',
  });
  const result = fromFiles(['src/a.ts', 'new.ts', 'src/moved.ts'], { status, sizes: { 'src/a.ts': 2048 } });
  clean(result.source);
  assert.match(result.source, /a\.ts \[modified, size: "2\.0 KB"\]/);
  assert.match(result.source, /gone\.ts \[deleted\]/);
  assert.match(result.source, /moved\.ts \[renamed\]/);
});

test('files: folders past the depth are closed with their file count', () => {
  const result = fromFiles(['a/b/c/one.ts', 'a/b/c/two.ts', 'a/b/three.ts', 'a/top.ts'], { depth: 2 });
  clean(result.source);
  assert.match(result.source, /^ {2}a\/$/m);
  assert.match(result.source, /^ {4}b\/ \[collapsed, badge: "3 files"\]$/m);
  assert.doesNotMatch(result.source, /one\.ts/);
});

test('files: names the tree view would misread are made safe', () => {
  const result = fromFiles(['notes: draft.md', 'a #b.txt']);
  clean(result.source);
  assert.match(result.source, /notes:_draft\.md/);
  assert.match(result.source, /a_#b\.txt/);
});

test('files: no files gives a warning', () => {
  assert.deepEqual(fromFiles([]).warnings, [{ line: 1, message: 'no files to draw' }]);
});

test('files: formatSize', () => {
  assert.equal(formatSize(512), '512 B');
  assert.equal(formatSize(1536), '1.5 KB');
  assert.equal(formatSize(20 * 1024 * 1024), '20 MB');
});
