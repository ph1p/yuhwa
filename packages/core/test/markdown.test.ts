import { test } from 'node:test';
import assert from 'node:assert/strict';
import { processMarkdown, findBlocks, replaceBlockSource, render, type MdOptions } from '../src/index.ts';

const MD = '# Doc\n\n```yuhwa checkout\na -> b\n```\n\ntext\n';
/** one image per block, without the dark side and the <picture> */
const plain = (md: string, opts: MdOptions = {}) => processMarkdown(md, { darkTheme: false, ...opts });

test('fences become comments with an image', () => {
  const r = plain(MD);
  assert.equal(r.files.length, 1);
  assert.equal(r.files[0].path, 'diagrams/checkout.svg');
  assert.match(r.markdown, /<!--yuhwa checkout\na -> b\n-->\n!\[checkout\]\(diagrams\/checkout\.svg\)/);
  assert.doesNotMatch(r.markdown, /```/);
});

test('```yu fences and <!--yu comments work like the yuhwa ones', () => {
  const r = plain('```yu checkout\na -> b\n```\n');
  assert.match(r.markdown, /^<!--yuhwa checkout\na -> b\n-->\n!\[checkout\]/);
  const short = '<!--yu saved\nx -> y\n-->\n';
  const out = plain(short);
  assert.equal(out.files[0].path, 'diagrams/saved.svg');
  assert.ok(out.markdown.startsWith(short));
});

test('processing is idempotent', () => {
  const once = plain(MD).markdown;
  assert.equal(plain(once).markdown, once);
});

test('processing leaves adjacent author images and pictures intact', () => {
  for (const image of [
    '![Logo](logo.svg)',
    '![checkout](icons/logo.svg)',
    '![checkout](icons/checkout.svg)',
    '<picture><img src="logo.png"></picture>',
  ]) {
    const md = MD.replace('text', image);
    const result = plain(md).markdown;
    assert.ok(result.endsWith('\n\n' + image + '\n'));
    assert.equal(plain(result).markdown, result);
  }
});

test('generated references in custom directories can switch dark mode', () => {
  const dark = processMarkdown(MD, { darkTheme: true, outDir: 'assets', keepFences: true }).markdown;
  assert.equal(processMarkdown(dark, { darkTheme: true, outDir: 'assets', keepFences: true }).markdown, dark);
  assert.equal(plain(dark, { outDir: 'assets' }).markdown, plain(MD, { outDir: 'assets' }).markdown);
});

test('dark variant uses <picture>', () => {
  const r = processMarkdown(MD);
  assert.equal(r.files.length, 2);
  assert.match(
    r.markdown,
    /<picture><source media="\(prefers-color-scheme: dark\)" srcset="diagrams\/checkout\.dark\.svg">/,
  );
});

test('a theme overrides every block, and darkTheme: false draws one image', () => {
  const r = processMarkdown(MD, { theme: 'ocean', darkTheme: false });
  assert.equal(r.files.length, 1);
  assert.equal(r.files[0].svg, render('a -> b', { theme: 'ocean' }).svg + '\n');
});

test('unnamed blocks get numbered names', () => {
  const r = plain('```yuhwa\nx\n```\n\n```yuhwa\ny\n```\n', { baseName: 'guide' });
  assert.deepEqual(
    r.files.map((f) => f.path),
    ['diagrams/guide-1.svg', 'diagrams/guide-2.svg'],
  );
});

test('a file= fence draws that file and stays a fence', () => {
  const files: Record<string, string> = {
    'docs/diagrams/arch.yu': 'import "./db.yu"\napi -> db',
    'docs/diagrams/db.yu': 'db "Main DB"',
  };
  const opts = { file: 'docs/page.md', resolve: (path: string) => files[path], baseName: 'page' };
  const md = '# Doc\n\n```yuhwa arch file="diagrams/arch.yu"\n```\n';
  const r = plain(md, opts);
  assert.deepEqual(r.diagnostics, []);
  assert.equal(r.files[0].path, 'diagrams/arch.svg');
  assert.match(r.files[0].svg, /Main DB/);
  assert.equal(r.markdown, '# Doc\n\n```yuhwa arch file="diagrams/arch.yu"\n```\n![arch](diagrams/arch.svg)\n');
  assert.equal(plain(r.markdown, opts).markdown, r.markdown);
});

test('a file= fence that cannot be read is left alone with an error', () => {
  const md = '```yuhwa file="missing.yu"\n```\n\n```yuhwa file="notes.txt"\n```\n';
  const r = plain(md, { file: 'page.md', resolve: () => undefined });
  assert.equal(r.markdown, md);
  assert.deepEqual(r.files, []);
  assert.deepEqual(
    r.diagnostics.map((d) => [d.severity, d.message]),
    [
      ['error', 'file="notes.txt" must be a .yu or .yuhwa file'],
      ['error', 'file="missing.yu" not found (missing.yu)'],
    ],
  );
  assert.match(plain('```yuhwa file="a.yu"\n```\n').diagnostics[0].message, /needs a resolve option/);
});

test('keepFences leaves fences in place', () => {
  const r = plain(MD, { keepFences: true });
  assert.match(r.markdown, /```yuhwa checkout/);
  assert.match(r.markdown, /!\[checkout\]/);
});

test('replaceBlockSource swaps one block', () => {
  const md = plain(MD).markdown;
  const next = replaceBlockSource(md, 0, 'a -> c');
  assert.equal(findBlocks(next)[0].source, 'a -> c');
  assert.match(next, /!\[checkout\]/);
});

test('view links each image to the viewer, stays idempotent and can be removed', () => {
  const view = (src: string) => `https://v/#${encodeURIComponent(src)}`;
  const linked = plain(MD, { view }).markdown;
  assert.match(linked, /\n\[!\[checkout\]\(diagrams\/checkout\.svg\)\]\(https:\/\/v\/#a%20-%3E%20b(%0A)?\)/);
  assert.equal(plain(linked, { view }).markdown, linked);
  // without the option the link goes again, and nothing doubles up
  assert.equal(plain(linked).markdown, plain(MD).markdown);

  const dark = processMarkdown(MD, { view, darkTheme: true }).markdown;
  assert.match(dark, /<a href="https:\/\/v\/#[^"]+"><picture>[^]*<\/picture><\/a>/);
  assert.equal(processMarkdown(dark, { view, darkTheme: true }).markdown, dark);
});

test('view leaves blocks with imports unlinked', () => {
  const md = '```yuhwa\nimport "./shared.yu"\na -> b\n```\n';
  const out = plain(md, { view: () => 'https://v/', resolve: () => 'x "X"' }).markdown;
  assert.doesNotMatch(out, /https:\/\/v\//);
});

test('findBlocks skips no-render fences and fences inside other code blocks', () => {
  const md = [
    '```yuhwa no-render',
    'a',
    '```',
    '````markdown',
    '```yuhwa',
    'b',
    '```',
    '````',
    '```yuhwa checkout zoom',
    'c',
    '```',
  ].join('\n');
  const blocks = findBlocks(md);
  assert.deepEqual(
    blocks.map((b) => [b.name, b.source]),
    [['checkout', 'c']],
  );
});

test('a CRLF page keeps only CRLF endings after processMarkdown', () => {
  const result = plain(MD.replace(/\n/g, '\r\n'));
  assert.doesNotMatch(result.markdown, /(?<!\r)\n/);
  assert.match(result.markdown, /<!--yuhwa checkout\r\na -> b\r\n-->\r\n!\[checkout\]/);
  assert.equal(result.files.length, 1);
  assert.equal(result.blocks[0].source, 'a -> b');
  assert.equal(result.diagnostics.length, 0);
});

test('replaceBlockSource keeps CRLF endings', () => {
  const next = replaceBlockSource(MD.replace(/\n/g, '\r\n'), 0, 'a -> c\nc -> d');
  assert.equal(next, '# Doc\r\n\r\n```yuhwa checkout\r\na -> c\r\nc -> d\r\n```\r\n\r\ntext\r\n');
});

test('replaceBlockSource replaces a fence indented inside a list item', () => {
  const md = '- item\n\n   ```yuhwa x\n   a -> b\n   ```\n';
  assert.equal(findBlocks(md).length, 1);
  assert.equal(replaceBlockSource(md, 0, '   a -> c'), '- item\n\n   ```yuhwa x\n   a -> c\n   ```\n');
});
