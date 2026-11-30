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
    writeFileSync(join(dir, 'x.yuhwa'), 'a -> b\n');
    assert.match(run([join(dir, 'x.yuhwa')]).stdout, /^<svg /);
  });
});

test('cli: check exits 1 on errors, 0 on warnings', () => {
  assert.equal(run(['check', '-'], 'a -> b\n').status, 0);
  assert.equal(run(['check', '-'], 'a [tone: bleu]\n').status, 0);
  assert.equal(run(['check', '-'], 'Web Server -> db\n').status, 1);
});

test('cli: check takes several files; --json prints an array', () => {
  withDir((dir) => {
    writeFileSync(join(dir, 'a.yuhwa'), 'a -> b\n');
    writeFileSync(join(dir, 'b.yuhwa'), 'a [tone: bleu]\n');
    const r = run(['check', join(dir, 'a.yuhwa'), join(dir, 'b.yuhwa'), '--json']);
    const reports = JSON.parse(r.stdout);
    assert.equal(reports.length, 2);
    assert.equal(reports[0].diagnostics.length, 0);
    assert.match(reports[1].diagnostics[0].message, /did you mean "blue"/);
  });
});

test('cli: imports read only .yuhwa files', () => {
  withDir((dir) => {
    writeFileSync(join(dir, 'shared.yuhwa'), 'export db "DB"\n');
    writeFileSync(join(dir, 'secret.txt'), 'token "abc"\n');
    writeFileSync(join(dir, 'ok.yuhwa'), 'import "./shared.yuhwa"\na -> db\n');
    writeFileSync(join(dir, 'bad.yuhwa'), 'import "./secret.txt"\n');
    assert.equal(run(['check', join(dir, 'ok.yuhwa')]).status, 0);
    const r = run(['check', join(dir, 'bad.yuhwa')]);
    assert.equal(r.status, 1);
    assert.doesNotMatch(r.stdout + r.stderr, /abc/);
  });
});

test('editor saves render Markdown with the updated imports even when only the import changes', () => {
  withDir((dir) => {
    const file = join(dir, 'guide.md');
    const mainName = 'guide.md #0';
    const source = 'import "./shared.yuhwa"\na -> db';
    writeFileSync(file, ['~~~yuhwa example', source, '~~~'].join('\n'));
    writeFileSync(join(dir, 'shared.yuhwa'), 'export db "Before"');
    for (const label of ['First edit', 'Second edit']) {
      saveEditorFiles(file, mainName, 0, new Set(['shared.yuhwa']), {
        files: { [mainName]: source, 'shared.yuhwa': `export db "${label}"` },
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
