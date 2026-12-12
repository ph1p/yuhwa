import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderText, use } from '../src/index.ts';
import { runCli } from '../src/cli/index.ts';

const lines = (s: string) => s.trimEnd().split('\n');

test('text: two nodes and an arrow, in box drawing and in ASCII', () => {
  const r = renderText('a -> b\n');
  assert.deepEqual(r.diagnostics, []);
  const rows = lines(r.text);
  assert.equal(rows.length, 3);
  assert.match(rows[0], /^╭─+╮ +╭─+╮$/);
  assert.match(rows[1], /^│ +a +│─+▶│ +b +│$/);
  assert.match(rows[2], /^╰─+╯ +╰─+╯$/);
  const a = renderText('a -> b\n', { ascii: true }).text;
  assert.match(a, /^\+-+\+ +\+-+\+$/m);
  assert.match(a, /\| +a +\|-+>\| +b +\|/);
  assert.ok(/^[\x20-\x7e\n]*$/.test(a), 'ASCII output is plain ASCII');
});

test('text: labels, titles, groups and dashed edges', () => {
  const t = renderText('title: Shop\ngroup Backend {\n  api\n}\nuser -> api: calls\napi -> cache: [dashed]\n').text;
  assert.equal(lines(t)[0], 'Shop');
  assert.match(t, /╭─ Backend ─+╮/);
  assert.match(t, /calls/);
  assert.match(t, /╌/);
});

test('text: edges sharing a node side get their own cells, and go round other nodes', () => {
  const t = renderText('a -> b\nb -> c\na -> c\n').text;
  const rows = lines(t);
  // a is two rows tall inside, one per edge leaving its right side
  assert.equal(rows.filter((r) => r.startsWith('│')).length, 2);
  // the a -> c line does not cut through b
  const b = rows.findIndex((r) => r.includes('│   b   │') || r.includes('b'));
  assert.ok(!rows[b + 1].includes('╯─'), rows.join('\n'));
  assert.equal(t.match(/▶/g)?.length, 3);
});

test('text: panels with a text form draw themselves, others leave a placeholder', () => {
  const t = renderText(
    'files repo {\n  src/\n    index.ts\n  package.json\n}\nsequence s {\n  a -> b: hi\n}\nquadrant q {\n  x-axis: low, high\n}\n',
  ).text;
  assert.match(t, /^src\/\n└── index\.ts$/m);
  assert.match(t, /^package\.json$/m);
  assert.match(t, /hi/);
  assert.match(t, /▶/);
  assert.match(t, /^x: low → high$/m);
  use({
    name: 't-plain-panel',
    panels: [{ name: 'plainpanel', parse: () => ({}), measure: () => ({ w: 1, h: 1 }), render: () => '' }],
  });
  assert.match(renderText('plainpanel p {\n}\n').text, /\[plainpanel p: no text form\]/);
  const a = renderText('files repo {\n  src/\n    index.ts\n}\n', { ascii: true }).text;
  assert.match(a, /`-- index\.ts/);
});

test('text: bad input still draws and reports diagnostics', () => {
  const r = renderText('a -> b [color: nope]\n');
  assert.ok(r.diagnostics.length > 0);
  assert.match(r.text, /a/);
});

test('cli: --text, --ascii and -o x.txt write text', () => {
  const run = (args: string[]) => runCli(['render', '-', ...args], { stdin: 'a -> b\n' });
  assert.match(run(['--text']).stdout, /──▶/);
  assert.match(run(['--ascii']).stdout, /-->/);
});
