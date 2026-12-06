import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importFiles, importText } from '../src/importers.ts';

test('import: a CSV becomes a panel, by name or by its shape', () => {
  const csv = 'Status,Title\nTo Do,Login page\nDone,Dark mode\n';
  const byShape = importText(csv);
  assert.equal(byShape.what, 'a table');
  assert.match(byShape.source, /^kanban /m);
  assert.deepEqual(byShape.errors, []);
  assert.equal(importText('a\tb\n1\t2\n', 'data.tsv').what, 'a table');
});

test('import: "table as" picks the panel', () => {
  const imported = importText('Status,Title\nTo Do,Login\nDone,Dark mode\n', '', 'chart');
  assert.match(imported.source, /^chart /m);
});

test('import: JSON arrays and Markdown tables are tables, JSON objects stay diagrams', () => {
  assert.equal(importText('[{"Month":"2026-01","Revenue":3}]').what, 'a table');
  assert.equal(importText('| Name | Manager |\n| --- | --- |\n| Ana | |\n| Ben | Ana |\n').what, 'a table');
  assert.equal(importText('{"nodes":[{"id":"a"}]}').what, 'JSON');
});

test('import: SQL, git logs, Mermaid and yuhwa go through toSource', () => {
  assert.equal(importText('CREATE TABLE users (id int primary key);').what, 'a SQL schema');
  assert.equal(importText('abc1234\t\tHEAD -> main\tinit\n').what, 'a git log');
  assert.equal(importText('graph LR\n  A --> B').what, 'Mermaid');
  const yuhwa = importText('a -> b, c\nb -> c');
  assert.equal(yuhwa.what, 'yuhwa');
  assert.equal(yuhwa.source, 'a -> b, c\nb -> c');
});

test('import: package.json files become a dependency graph', () => {
  const single = importText('{"name":"app","dependencies":{"left-pad":"^1.0.0"}}');
  assert.equal(single.what, 'packages');
  assert.match(single.source, /left_pad|left-pad/);
  const workspace = importFiles([
    { name: 'packages/core/package.json', text: '{"name":"core"}' },
    { name: 'packages/ui/package.json', text: '{"name":"ui","dependencies":{"core":"workspace:*"}}' },
  ]);
  assert.deepEqual(workspace.errors, []);
  assert.match(workspace.source, /^ui -> core$/m);
});

test('import: TypeScript files become one class diagram', () => {
  const imported = importFiles([
    { name: 'a.ts', text: 'export class A { b: B; }' },
    { name: 'b.ts', text: 'export interface B { name: string }' },
  ]);
  assert.equal(imported.what, 'TypeScript classes');
  assert.deepEqual(imported.errors, []);
  assert.match(imported.source, /^\s*A -> B/m);
});

test('import: mixed files and empty text are errors', () => {
  assert.equal(
    importFiles([
      { name: 'a.ts', text: '' },
      { name: 'b.csv', text: '' },
    ]).errors.length,
    1,
  );
  assert.deepEqual(importText('  ').errors, ['nothing to import']);
});
