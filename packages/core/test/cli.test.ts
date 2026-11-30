import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { saveEditorFiles } from '../src/cli/save.ts';

const CLI = join(import.meta.dirname, '../src/cli/index.ts');
const run = (args: string[], input = '') => spawnSync(process.execPath, [CLI, ...args], { input, encoding: 'utf8' });

function withDir(fn: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'yuhwa-cli-'));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('cli: render from stdin, bare file is render', () => {
  const r = run(['render', '-'], 'a -> b\n');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^<svg /);
  withDir((dir) => {
    writeFileSync(join(dir, 'x.yu'), 'a -> b\n');
    assert.match(run([join(dir, 'x.yu')]).stdout, /^<svg /);
  });
});

test('cli: check exits 1 on errors, 0 on warnings', () => {
  assert.equal(run(['check', '-'], 'a -> b\n').status, 0);
  assert.equal(run(['check', '-'], 'a [tone: bleu]\n').status, 0);
  assert.equal(run(['check', '-'], 'Web Server -> db\n').status, 1);
});

test('cli: check takes several files; --json prints an array', () => {
  withDir((dir) => {
    writeFileSync(join(dir, 'a.yu'), 'a -> b\n');
    writeFileSync(join(dir, 'b.yu'), 'a [tone: bleu]\n');
    const r = run(['check', join(dir, 'a.yu'), join(dir, 'b.yu'), '--json']);
    const reports = JSON.parse(r.stdout);
    assert.equal(reports.length, 2);
    assert.equal(reports[0].diagnostics.length, 0);
    assert.match(reports[1].diagnostics[0].message, /did you mean "blue"/);
  });
});

test('cli: imports read only .yu files', () => {
  withDir((dir) => {
    writeFileSync(join(dir, 'shared.yu'), 'export db "DB"\n');
    writeFileSync(join(dir, 'secret.txt'), 'token "abc"\n');
    writeFileSync(join(dir, 'ok.yu'), 'import "./shared.yu"\na -> db\n');
    writeFileSync(join(dir, 'bad.yu'), 'import "./secret.txt"\n');
    assert.equal(run(['check', join(dir, 'ok.yu')]).status, 0);
    const r = run(['check', join(dir, 'bad.yu')]);
    assert.equal(r.status, 1);
    assert.doesNotMatch(r.stdout + r.stderr, /abc/);
  });
});

test('editor saves render Markdown with the updated imports even when only the import changes', () => {
  withDir((dir) => {
    const file = join(dir, 'guide.md');
    const mainName = 'guide.md #0';
    const source = 'import "./shared.yu"\na -> db';
    writeFileSync(file, ['~~~yuhwa example', source, '~~~'].join('\n'));
    writeFileSync(join(dir, 'shared.yu'), 'export db "Before"');
    for (const label of ['First edit', 'Second edit']) {
      saveEditorFiles(file, mainName, 0, new Set(['shared.yu']), {
        files: { [mainName]: source, 'shared.yu': `export db "${label}"` },
      });
      assert.ok(readFileSync(join(dir, 'diagrams/example.svg'), 'utf8').includes(label));
    }
  });
});

test('cli: render -o writes the file; guide and version print', () => {
  withDir((dir) => {
    const out = join(dir, 'x.svg');
    assert.equal(run(['render', '-', '-o', out], 'a -> b\n').status, 0);
    assert.match(readFileSync(out, 'utf8'), /<desc /);
  });
  assert.match(run(['guide']).stdout, /Common mistakes/);
  assert.match(run(['-v']).stdout, /^\d+\.\d+\.\d+/);
});

test('cli: render -o x.html writes a viewer page; url --view prints a viewer link', () => {
  withDir((dir) => {
    const out = join(dir, 'x.html');
    assert.equal(run(['render', '-', '-o', out], 'title: Map\na -> b\n').status, 0);
    const html = readFileSync(out, 'utf8');
    assert.match(html, /^<!doctype html>/);
    assert.match(html, /<title>Map<\/title>[^]*<svg[^]*<script>/);
  });
  assert.match(run(['render', '-', '--html'], 'a -> b\n').stdout, /^<!doctype html>/);
  assert.match(
    run(['url', '-', '--view'], 'a -> b\n').stdout,
    /^https:\/\/ph1p\.github\.io\/yuhwa\/view\/#z=[\w-]+\n$/,
  );
  assert.match(
    run(['url', '-', '--view', '--base', 'http://h:1'], 'a -> b\n').stdout,
    /^http:\/\/h:1\/yuhwa\/view\/[\w-]+\n$/,
  );
});

test('cli: check reads the yuhwa and yu fences of a Markdown page', () => {
  withDir((dir) => {
    const page = [
      '# Page', // 1
      '',
      '```yuhwa ok', // 3
      'a -> b',
      '```',
      '',
      '````markdown', // 7: other languages are skipped whole
      '```yuhwa',
      'Web Server -> db',
      '```',
      '````',
      '',
      '```yu', // 13
      'a [tone: bleu]',
      'Web Server -> db', // 15
      '```',
      '',
      '```yuhwa no-render',
      'not checked',
      '```',
      '',
      '<!--yuhwa saved', // 22
      'x -> y',
      '-->',
    ].join('\n');
    const file = join(dir, 'page.md');
    writeFileSync(file, page);
    const r = run(['check', file]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /page\.md:14: warning: Unknown color "bleu"/);
    assert.match(r.stderr, /page\.md:15: error: "Web Server"/);
    assert.match(r.stderr, /errors \(markdown, 3 block\(s\), 2 diagnostic\(s\)\)/);
    const j = JSON.parse(run(['check', file, '--json']).stdout);
    assert.equal(j.ok, false);
    assert.equal(j.format, 'markdown');
    assert.deepEqual(
      j.blocks.map((b: { index: number; lang: string; line: number; ok: boolean }) => [b.index, b.lang, b.line, b.ok]),
      [
        [0, 'yuhwa', 3, true],
        [1, 'yu', 13, false],
        [2, 'comment', 22, true],
      ],
    );
    assert.deepEqual(
      j.diagnostics.map((d: { line: number; block: number }) => [d.line, d.block]),
      [
        [14, 1],
        [15, 1],
      ],
    );
    // --lang picks the fence languages
    assert.equal(run(['check', file, '--lang', 'yuhwa']).status, 0);
  });
});

test('cli: a Markdown page without blocks is ok; render takes --block', () => {
  withDir((dir) => {
    writeFileSync(join(dir, 'empty.md'), '# Nothing here\n');
    const r = run(['check', join(dir, 'empty.md')]);
    assert.equal(r.status, 0);
    assert.match(r.stderr, /no yuhwa blocks found/);
    const j = JSON.parse(run(['check', join(dir, 'empty.md'), '--json']).stdout);
    assert.equal(j.ok, true);
    assert.deepEqual(j.blocks, []);
    assert.equal(j.note, 'no yuhwa blocks found');

    writeFileSync(join(dir, 'two.mdx'), '```yuhwa\na -> b\n```\n\n```yu\nzed "Zed"\n```\n');
    assert.match(run(['render', join(dir, 'two.mdx'), '--block', '1']).stdout, /Zed/);
    const missing = run(['render', join(dir, 'two.mdx'), '--block', '2']);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /has no yuhwa block #2 \(it has 2\)/);
  });
});

test('cli: lint reports hygiene and formatting, fails on warnings, --fix formats', () => {
  assert.equal(run(['lint', '-'], 'a -> b\n').status, 0);
  const r = run(['lint', '-', '--json'], '.dead [red]\napi "API"\napi -> dbb\ndb "DB"\n');
  assert.equal(r.status, 1);
  const msgs = JSON.parse(r.stdout)
    .diagnostics.map((d: { message: string }) => d.message)
    .join('\n');
  assert.match(msgs, /Class \.dead is never used/);
  assert.match(msgs, /did you mean "db"/);
  withDir((dir) => {
    const f = join(dir, 'x.yu');
    writeFileSync(f, 'group g {\na -> b\n}');
    assert.match(run(['lint', f]).stderr, /Not formatted/);
    assert.equal(run(['lint', f, '--fix']).status, 0);
    assert.equal(readFileSync(f, 'utf8'), 'group g {\n  a -> b\n}\n');
  });
});
