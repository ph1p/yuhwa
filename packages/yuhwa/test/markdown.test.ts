import { test } from 'node:test';
import assert from 'node:assert/strict';
import { processMarkdown, findBlocks, replaceBlockSource } from '../src/index.ts';

const MD = '# Doc\n\n```yuhwa checkout\na -> b\n```\n\ntext\n';

test('fences become comments with an image', () => {
  const r = processMarkdown(MD);
  assert.equal(r.files.length, 1);
  assert.equal(r.files[0].path, 'diagrams/checkout.svg');
  assert.match(r.markdown, /<!--yuhwa checkout\na -> b\n-->\n!\[checkout\]\(diagrams\/checkout\.svg\)/);
  assert.doesNotMatch(r.markdown, /```/);
});

test('processing is idempotent', () => {
  const once = processMarkdown(MD).markdown;
  assert.equal(processMarkdown(once).markdown, once);
});

test('dark variant uses <picture>', () => {
  const r = processMarkdown(MD, { dark: true });
  assert.equal(r.files.length, 2);
  assert.match(
    r.markdown,
    /<picture><source media="\(prefers-color-scheme: dark\)" srcset="diagrams\/checkout\.dark\.svg">/,
  );
});

test('unnamed blocks get numbered names', () => {
  const r = processMarkdown('```yuhwa\nx\n```\n\n```yuhwa\ny\n```\n', { baseName: 'guide' });
  assert.deepEqual(
    r.files.map((f) => f.path),
    ['diagrams/guide-1.svg', 'diagrams/guide-2.svg'],
  );
});

test('keepFences leaves fences in place', () => {
  const r = processMarkdown(MD, { keepFences: true });
  assert.match(r.markdown, /```yuhwa checkout/);
  assert.match(r.markdown, /!\[checkout\]/);
});

test('replaceBlockSource swaps one block', () => {
  const md = processMarkdown(MD).markdown;
  const next = replaceBlockSource(md, 0, 'a -> c');
  assert.equal(findBlocks(next)[0].source, 'a -> c');
  assert.match(next, /!\[checkout\]/);
});
