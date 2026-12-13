import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { saveEditorFiles } from '../src/cli/save.ts';
import { runCli } from '../src/cli/index.ts';

const CLI = join(import.meta.dirname, '../src/cli/index.ts');
/** a real process: for the exit code and stdin of the bin itself */
const spawn = (args: string[], input = '') => spawnSync(process.execPath, [CLI, ...args], { input, encoding: 'utf8' });
/** the CLI in this process, `input` standing in for stdin */
const run = (args: string[], input = '') => {
  const r = runCli(args, { stdin: input });
  return { status: r.code, stdout: r.stdout, stderr: r.stderr, bytes: r.bytes };
};

function withDir(fn: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'yuhwa-cli-'));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('cli: -o x.png and --png write a PNG at --scale times the natural size', () => {
  withDir((dir) => {
    const out = join(dir, 'x.png');
    assert.equal(run(['render', '-', '-o', out], 'a -> b\n').status, 0);
    const png = readFileSync(out);
    assert.equal(png.subarray(1, 4).toString(), 'PNG');
    const svg = run(['render', '-'], 'a -> b\n').stdout;
    const width = Number(svg.match(/ width="(\d+)"/)![1]);
    assert.equal(png.readUInt32BE(16), width * 2);
    const one = run(['render', '-', '--png', '--scale', '1'], 'a -> b\n');
    assert.equal(one.bytes.readUInt32BE(16), width);
    assert.match(run(['render', '-', '--png', '--scale', '0'], 'a -> b\n').stderr, /scale must be a number above 0/);
    // --font takes files and folders, repeated
    assert.equal(run(['render', '-', '--png', '--font', dir, '--font', dir, '-o', out], 'a -> b\n').status, 0);
    assert.equal(run(['render', '-', '--png', '--font', dir, '--no-system-fonts', '-o', out], 'a -> b\n').status, 0);
    assert.match(
      run(['render', '-', '--png', '--font', join(dir, 'nope.ttf')], 'a -> b\n').stderr,
      /no such font file/,
    );
    writeFileSync(join(dir, 'x.woff2'), '');
    assert.match(run(['render', '-', '--png', '--font', join(dir, 'x.woff2')], 'a -> b\n').stderr, /not woff/);
  });
});

test('cli: render from stdin, bare file is render', () => {
  const r = spawn(['render', '-'], 'a -> b\n');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^<svg /);
  withDir((dir) => {
    writeFileSync(join(dir, 'x.yu'), 'a -> b\n');
    assert.match(run([join(dir, 'x.yu')]).stdout, /^<svg /);
  });
});

test('cli: render, check and url take the source itself: -e, --source or a source-like argument', () => {
  assert.match(run(['render', 'a -> b']).stdout, /^<svg /);
  assert.match(run(['a -> b']).stdout, /^<svg /);
  assert.match(run(['-e', 'a -> b']).stdout, /^<svg /);
  assert.match(run(['render', '--source', 'a\nb']).stdout, /^<svg /);
  const bad = run(['check', '-e', 'a -> ']);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /^<source>:1: error:/);
  const json = JSON.parse(run(['check', '--json', '-e', 'a -> b', 'c -> d']).stdout);
  assert.deepEqual(
    json.map((r: { file: string; ok: boolean }) => [r.file, r.ok]),
    [
      ['<source>', true],
      ['<source 2>', true],
    ],
  );
  assert.equal(run(['url', 'a -> b']).stdout, run(['url', '-'], 'a -> b').stdout);
  assert.match(run(['convert', 'graph TD\nA-->B']).stdout, /A -> B/);
  // a word that is no file stays a missing file, not a diagram
  assert.match(run(['render', 'nofile.yu']).stderr, /nofile.yu: no such file/);
});

test('cli: check exits 1 on errors, 0 on warnings', () => {
  assert.equal(spawn(['check', '-'], 'a -> b\n').status, 0);
  assert.equal(spawn(['check', '-'], 'a [color: bleu]\n').status, 0);
  assert.equal(spawn(['check', '-'], 'Web Server -> db\n').status, 1);
});

test('cli: check takes several files; --json prints an array', () => {
  withDir((dir) => {
    writeFileSync(join(dir, 'a.yu'), 'a -> b\n');
    writeFileSync(join(dir, 'b.yu'), 'a [color: bleu]\n');
    const r = run(['check', join(dir, 'a.yu'), join(dir, 'b.yu'), '--json']);
    const reports = JSON.parse(r.stdout);
    assert.equal(reports.length, 2);
    assert.equal(reports[0].diagnostics.length, 0);
    assert.match(reports[1].diagnostics[0].message, /did you mean "blue"/);
  });
});

test('cli: check --strict fails on warnings; --json counts panels', () => {
  assert.equal(run(['check', '-', '--strict'], 'a -> b\n').status, 0);
  const warned = run(['check', '-', '--strict', '--json'], 'a [color: bleu]\n');
  assert.equal(warned.status, 1);
  assert.equal(JSON.parse(warned.stdout).ok, false);
  const seq = JSON.parse(run(['check', '-', '--json'], 'sequence s {\n  a -> b: hi\n}\n').stdout);
  assert.equal(seq.panels, 1);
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
    writeFileSync(join(dir, 'shared.yu'), 'export db "Before"');
    // a page `yuhwa md` rendered: the fence keeps its image after it
    writeFileSync(file, ['~~~yuhwa example', source, '~~~'].join('\n'));
    assert.equal(run(['md', file, '--keep-fences', '--no-dark']).status, 0);
    for (const label of ['First edit', 'Second edit']) {
      saveEditorFiles(file, mainName, 0, new Set(['shared.yu']), {
        files: { [mainName]: source, 'shared.yu': `export db "${label}"` },
      });
      assert.ok(readFileSync(join(dir, 'diagrams/example.svg'), 'utf8').includes(label));
    }
    const page = readFileSync(file, 'utf8');
    assert.match(page, /^~~~yuhwa example$/m);
    assert.doesNotMatch(page, /<picture>|\.dark\.svg/);
  });
});

test('editor saves to a plain Markdown page change only the block, which stays a fence', () => {
  withDir((dir) => {
    const file = join(dir, 'README.md');
    const page = ['# Readme', '', '```yuhwa', 'a -> b  // a comment', '```', '', '```yuhwa', 'c -> d', '```', ''].join(
      '\n',
    );
    writeFileSync(file, page);
    saveEditorFiles(file, 'README.md #0', 0, new Set(), { source: 'a "A!" -> b  // a comment' });
    assert.equal(readFileSync(file, 'utf8'), page.replace('a -> b', 'a "A!" -> b'));
    assert.equal(existsSync(join(dir, 'diagrams')), false);
  });
});

test('editor saves re-render an unnamed block under the page name yuhwa md gave it', () => {
  withDir((dir) => {
    const file = join(dir, 'Guide.md');
    writeFileSync(file, ['```yuhwa', 'a -> b', '```', ''].join('\n'));
    assert.equal(run(['md', file, '--keep-fences', '--no-dark']).status, 0);
    const image = join(dir, 'diagrams/guide-1.svg');
    assert.ok(existsSync(image));
    saveEditorFiles(file, 'Guide.md #0', 0, new Set(), { source: 'a -> b "Edited"' });
    assert.ok(readFileSync(image, 'utf8').includes('Edited'));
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

test('cli: guide <kind> prints one panel kind; an unknown kind is a usage error', () => {
  const page = run(['guide', 'kanban']);
  assert.equal(page.status, 0);
  assert.match(page.stdout, /^# yuhwa `kanban` panel/);
  assert.match(page.stdout, /```yuhwa\nkanban /);
  const unknown = run(['guide', 'nope']);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /unknown panel kind "nope"/);
});

test('cli: check --fit adds layout warnings, which fail only with --strict', () => {
  const source = 'b "A very very long label that is long" [width: 40]\n';
  assert.equal(run(['check', '-', '--json'], source).stdout.includes('overflow'), false);
  const fit = run(['check', '-', '--fit', '--json'], source);
  assert.equal(fit.status, 0);
  assert.equal(JSON.parse(fit.stdout).diagnostics[0].code, 'overflow');
  assert.equal(run(['check', '-', '--fit', '--strict'], source).status, 1);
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
      'a [color: bleu]',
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

test('cli: lint checks the formatting of Markdown blocks, --fix formats them in place', () => {
  withDir((dir) => {
    const f = join(dir, 'page.md');
    writeFileSync(f, '# Doc\n\n```yuhwa\na -> b\n```\n\n```yu\ngroup g {\na -> b\n}\n```\n');
    const r = run(['lint', f, '--json']);
    assert.equal(r.status, 1);
    const diags = JSON.parse(r.stdout).diagnostics.filter((d: { message: string }) => /Not formatted/.test(d.message));
    assert.equal(diags.length, 1);
    assert.equal(diags[0].line, 7);
    assert.equal(run(['lint', f, '--fix']).status, 0);
    assert.equal(readFileSync(f, 'utf8'), '# Doc\n\n```yuhwa\na -> b\n```\n\n```yu\ngroup g {\n  a -> b\n}\n```\n');
  });
});

test('cli: convert turns Mermaid and JSON into yuhwa; a missing file exits 1', () => {
  const mmd = run(['convert', '-'], 'graph TD\nA-->B\n');
  assert.equal(mmd.status, 0);
  assert.match(mmd.stdout, /^A -> B$/m);
  const json = run(['convert', '-'], '{"nodes":[{"id":"a"},{"id":"b"}],"edges":[{"from":"a","to":"b"}]}');
  assert.equal(json.status, 0);
  assert.match(json.stdout, /^a -> b$/m);
  withDir((dir) => {
    const out = join(dir, 'x.yu');
    assert.equal(run(['convert', '-', '-o', out], 'graph LR\nX-->Y\n').status, 0);
    assert.match(readFileSync(out, 'utf8'), /X -> Y/);
    const miss = run(['convert', join(dir, 'nope.mmd')]);
    assert.equal(miss.status, 1);
    assert.match(miss.stderr, /nope.mmd: no such file/);
  });
});

test('cli: md writes the SVGs, keeps the source in a comment and is stable on a second run', () => {
  withDir((dir) => {
    const page = join(dir, 'p.md');
    writeFileSync(page, '# T\n\n```yuhwa\na -> b\n```\n');
    assert.equal(run(['md', page, '--out-dir', 'diagrams']).status, 0);
    const once = readFileSync(page, 'utf8');
    assert.match(once, /<!--yuhwa p-1\na -> b\n-->/);
    assert.match(once, /<picture>[^]*srcset="diagrams\/p-1\.dark\.svg"[^]*src="diagrams\/p-1\.svg"/);
    assert.match(readFileSync(join(dir, 'diagrams/p-1.svg'), 'utf8'), /^<svg/);
    assert.match(readFileSync(join(dir, 'diagrams/p-1.dark.svg'), 'utf8'), /^<svg/);
    assert.equal(run(['md', page, '--out-dir', 'diagrams']).status, 0);
    assert.equal(readFileSync(page, 'utf8'), once);
    // --no-dark: one plain image per block
    assert.equal(run(['md', page, '--out-dir', 'diagrams', '--no-dark']).status, 0);
    assert.match(readFileSync(page, 'utf8'), /\n!\[p-1\]\(diagrams\/p-1\.svg\)\n/);
  });
});

test('cli: themes lists every built-in theme, one per line', () => {
  const r = run(['themes']);
  assert.equal(r.status, 0);
  const names = r.stdout.trim().split('\n');
  assert.ok(names.includes('paper') && names.includes('midnight'));
  assert.equal(new Set(names).size, names.length);
});

test('cli: help lists the commands, help <command> and <command> --help print one', () => {
  const overview = run(['--help']);
  assert.equal(overview.status, 0);
  assert.match(overview.stdout, /Commands\n {2}render/);
  assert.match(overview.stdout, /Exit status: 0 success, 1 .*, 2 usage error/);
  assert.equal(run([]).stdout, overview.stdout);
  const edit = run(['help', 'edit']).stdout;
  assert.match(edit, /^yuhwa edit/);
  assert.match(edit, /--port <n>/);
  assert.equal(run(['edit', '--help']).stdout, edit);
  // an alias shows its command
  assert.match(run(['llms', '--help']).stdout, /^yuhwa guide/);
  assert.match(run(['help', 'all']).stdout, /yuhwa serve/);
  const typo = run(['help', 'edt']);
  assert.equal(typo.status, 2);
  assert.match(typo.stderr, /no command "edt" \(did you mean "edit"\?\)/);
});

test('cli: help --json describes every command and option as data', () => {
  const all = JSON.parse(run(['help', '--json']).stdout);
  assert.ok(all.exitCodes['2']);
  const render = all.commands.find((c: { name: string }) => c.name === 'render');
  assert.ok(render.options.some((o: { flag: string; short?: string }) => o.flag === '--out' && o.short === '-o'));
  // the shared diagram options are listed with the commands that take them
  assert.ok(render.options.some((o: { flag: string }) => o.flag === '--kit'));
  const edit = JSON.parse(run(['edit', '--help', '--json']).stdout);
  assert.equal(edit.name, 'edit');
  assert.deepEqual(JSON.parse(run(['help', 'edit', '--json']).stdout), edit);
});

test('cli: usage errors exit 2 with a hint and the usage line', () => {
  const command = run(['rendr', 'x']);
  assert.equal(command.status, 2);
  assert.match(command.stderr, /unknown command "rendr" \(did you mean "render"\?\)/);
  const flag = run(['render', '-', '--thme', 'ocean'], 'a -> b\n');
  assert.equal(flag.status, 2);
  assert.match(flag.stderr, /unknown option --thme \(did you mean --theme\?\)/);
  assert.match(flag.stderr, /usage: yuhwa render/);
  assert.match(run(['check', '-x']).stderr, /unknown option -x/);
  assert.match(run(['edit', 'x.yu', '--port']).stderr, /--port needs a value/);
  assert.match(run(['render', 'a -> b', '--block', 'x']).stderr, /--block takes a whole number, not "x"/);
  assert.match(run(['edit']).stderr, /missing file to edit/);
  // a missing file is not a usage error
  assert.equal(run(['check', 'nofile.yu']).status, 1);
});

test('cli: with --json a failure is a JSON error on stdout', () => {
  const missing = run(['check', 'nofile.yu', '--json']);
  assert.equal(missing.status, 1);
  assert.deepEqual(JSON.parse(missing.stdout), {
    ok: false,
    error: { message: 'nofile.yu: no such file', kind: 'error', command: 'check' },
  });
  const usage = JSON.parse(run(['check', '--json']).stdout);
  assert.equal(usage.error.kind, 'usage');
  assert.equal(usage.error.command, 'check');
});

test('cli: edit adds .yu to a bare name and checks the block number', () => {
  withDir((dir) => {
    const page = join(dir, 'page.md');
    writeFileSync(page, '```yuhwa\na -> b\n```\n');
    assert.match(run(['edit', page, '--block', '3']).stderr, /has no yuhwa block #3 \(it has 1: --block 0\)/);
    assert.equal(run(['edit', page, '--block', '3']).status, 2);
    assert.match(run(['edit', join(dir, 'a.yu'), join(dir, 'b.yu')]).stderr, /edit opens one file, not 2/);
  });
});
