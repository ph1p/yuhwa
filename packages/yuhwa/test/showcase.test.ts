import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse, render } from '../src/index.ts';
import { TEMPLATES } from '../../../apps/editor/src/templates.ts';

const src = readFileSync(new URL('../../../examples/showcase.yuhwa', import.meta.url), 'utf8');

test('the showcase example renders every panel kind without diagnostics', () => {
  const r = render(src);
  assert.deepEqual(r.diagnostics, []);
  assert.equal(r.layout.panels.length, 11);
  const kinds = new Set(parse(src).panels.map((p) => p.kind));
  for (const k of ['sequence', 'timeline', 'chart', 'git', 'mindmap', 'gantt', 'quadrant', 'kanban'])
    assert.ok(kinds.has(k), k);
});

test('the editor template is the showcase file without its header comment', () => {
  const t = TEMPLATES.find((x) => x.name.startsWith('Everything'))!;
  assert.equal(t.source, src.split('\n\n').slice(1).join('\n\n'));
});
