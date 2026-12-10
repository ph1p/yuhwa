import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, setLineProp, setPartTone } from '../src/index.ts';
import { use } from '../src/core/plugin.ts';
import { chart } from '../src/plugins/chart.ts';
import { gantt } from '../src/plugins/gantt.ts';
import { quadrant } from '../src/plugins/quadrant.ts';
import { timeline } from '../src/plugins/timeline.ts';
import { sequence } from '../src/plugins/sequence.ts';

use(chart, gantt, quadrant, timeline, sequence);

const data = (src: string) => {
  const d = parse(src);
  assert.deepEqual(d.diagnostics, []);
  return d.panels[0].data as any;
};

test('panel lines take [props] before the colon or at the end', () => {
  assert.equal(data('chart c {\n  EU: 46 [green]\n}\n').items[0].tone, 'green');
  assert.equal(data('timeline t {\n  2025: Launch [green]\n}\n')[0].tone, 'green');
  const g = data('gantt g {\n  a "A": 3d from 2025-01-06 [blue, done]\n}\n').tasks[0];
  assert.deepEqual([g.tone, g.done, g.label], ['blue', true, 'A']);
  const q = data('quadrant q {\n  q1: Wins [red]\n  S at 0.2 0.3 [teal]\n}\n');
  assert.deepEqual([q.q[0].text, q.q[0].tone, q.points[0].tone], ['Wins', 'red', 'teal']);
});

test('a bracket that is not only a colour stays text where text is allowed', () => {
  const t = data('timeline t {\n  2025: Launch [beta]\n}\n')[0];
  assert.deepEqual([t.title, t.tone], ['Launch [beta]', undefined]);
  assert.equal(data('quadrant q {\n  q2: Later [maybe]\n}\n').q[1].text, 'Later [maybe]');
});

test('recolouring keeps the bracket where it was written', () => {
  const chartSrc = 'chart c {\n  EU: 46 [green]\n  US [red]: 30\n  X: 1\n}\n';
  assert.match(setPartTone(chartSrc, 'c', 'i1', 'blue'), /EU: 46 \[blue\]/);
  assert.match(setPartTone(chartSrc, 'c', 'i1', null), /\n {2}EU: 46\n/);
  assert.match(setPartTone(chartSrc, 'c', 'i2', null), /\n {2}US: 30\n/);
  assert.match(setPartTone(chartSrc, 'c', 'i3', 'teal'), /X \[teal\]: 1/);
  const ganttSrc = 'gantt g {\n  a "A": 3d from 2025-01-06 [blue, done]\n  b [crit]: 2d after a\n}\n';
  assert.match(setPartTone(ganttSrc, 'g', 'a', 'red'), /a "A": 3d from 2025-01-06 \[red, done\]/);
  assert.match(setPartTone(ganttSrc, 'g', 'b', 'red'), /b \[red, crit\]: 2d after a/);
  assert.match(
    setPartTone('timeline t {\n  2025: Launch [beta]\n}\n', 't', '2025', 'red'),
    /2025 \[red\]: Launch \[beta\]/,
  );
  // a colour on both sides: the end one wins and both go on removal
  assert.equal(setLineProp('  x [red]: 1 [blue]', /^(\s*.+?)(?:\s*\[([^\]]*)\])?(\s*:.*)$/, 'color', null), '  x: 1');
});

test('hints for props in the wrong place and other tools’ diagram names', () => {
  const msg = (src: string) =>
    parse(src)
      .diagnostics.map((x) => x.message)
      .join('\n');
  assert.match(msg('sequence s {\n  a -> b [red]: hi\n}\n'), /props go at the end of a message: "a -> b: hi \[red\]"/);
  assert.match(msg('pie p {\n  a: 1\n}\n'), /write "chart p \{" with "type: pie" as its first line/);
  assert.match(msg('gitGraph g {\n}\n'), /write "git g \{"/);
});
