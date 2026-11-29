import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, render, setPartTone } from '../src/index.ts';
import { use } from '../src/core/plugin.ts';
import { gantt, ganttKind, parseDate } from '../src/plugins/gantt.ts';

use(gantt);

const SRC = `gantt plan "Launch" [today: 2025-01-15] {
  --- Build ---
  design "Design" [done]: 2025-01-06, 5d
  api "API" [active, crit]: after design, 2w
  ui "UI" [blue]: after design, 2025-01-24
  --- Ship ---
  beta "Beta" [milestone]: after api ui
  docs: 3d
}
`;

const errors = (src: string) => parse(src).diagnostics.filter((x) => x.severity === 'error');
const data = (src: string) => parse(src).panels[0].data as any;

test('gantt: parses tasks, sections and dependencies', () => {
  const d = parse(SRC);
  assert.deepEqual(d.diagnostics, []);
  const g = d.panels[0].data as any;
  assert.deepEqual(
    g.tasks.map((t: any) => t.id),
    ['design', 'api', 'ui', 'beta', 'docs'],
  );
  assert.deepEqual(g.sections, ['Build', 'Ship']);
  const by = Object.fromEntries(g.tasks.map((t: any) => [t.id, t]));
  const day = 86400000;
  assert.equal(by.design.start, parseDate('2025-01-06'));
  assert.equal(by.design.end - by.design.start, 5 * day);
  assert.equal(by.api.start, by.design.end);
  assert.equal(by.api.end - by.api.start, 14 * day);
  assert.equal(by.ui.end, parseDate('2025-01-24'));
  assert.equal(by.beta.start, Math.max(by.api.end, by.ui.end));
  assert.equal(by.beta.milestone, true);
  assert.equal(by.docs.start, by.beta.end);
  assert.ok(by.api.crit && by.api.active && by.design.done);
  assert.equal(by.ui.tone, 'blue');
});

test('gantt: warns on cycles, unknown deps, duplicates, missing start', () => {
  const msgs = (src: string) =>
    parse(src)
      .diagnostics.map((x) => x.message)
      .join('\n');
  assert.match(msgs('gantt g {\n  a: after b, 1d\n  b: after a, 1d\n}\n'), /depends on itself/);
  assert.match(msgs('gantt g {\n  a: 2025-01-01, 1d\n  b: after zz, 1d\n}\n'), /no task "zz"/);
  assert.match(msgs('gantt g {\n  a: 2d\n}\n'), /first task needs a start date/);
  assert.match(msgs('gantt g {\n  a: 2025-01-01, 1d\n  a: 2025-01-02, 1d\n}\n'), /a/);
});

test('gantt: parts and restyle', () => {
  const g = data(SRC);
  const parts = ganttKind.parts!(g);
  assert.deepEqual(
    parts.map((p) => [p.id, p.kind]),
    [
      ['design', 'task'],
      ['api', 'task'],
      ['ui', 'task'],
      ['beta', 'milestone'],
      ['docs', 'task'],
    ],
  );
  const out = setPartTone(SRC, 'plan', 'api', 'green');
  assert.match(out, /api "API" \[green, active, crit\]: after design, 2w/);
  const back = setPartTone(out, 'plan', 'ui', null);
  assert.match(back, /ui "UI": after design, 2025-01-24/);
  assert.equal(data(back).tasks.find((t: any) => t.id === 'api').tone, 'green');
});

test('gantt: renders end to end with options and a drag offset', () => {
  const r = render(SRC + 'layout {\n  plan:api 0 20\n}\n');
  assert.deepEqual(errors(SRC), []);
  assert.match(r.svg, /^<svg/);
  assert.match(r.svg, /today/);
  assert.match(r.svg, /Design/);
  const plain = render(SRC.replace('[today: 2025-01-15]', '[arrows: hide, weekends: show]'));
  assert.doesNotMatch(plain.svg, />today</);
  assert.equal(plain.diagnostics.filter((x) => x.severity === 'error').length, 0);
});

const errs = (r: { diagnostics: { severity: string }[] }) => r.diagnostics.filter((x) => x.severity === 'error');

test('gantt: progress, owners, notes and the today tag', () => {
  const src = `gantt g [today: 2025-01-08] {
  --- Build [teal] ---
  a "API" [active, progress: 40%, owner: ana]: 2025-01-06, 1w
  b "UI": after a, 3d
}
`;
  const r = render(src);
  assert.deepEqual(errs(r), []);
  assert.match(r.svg, />ana</);
  assert.match(r.svg, /7d · 40%/);
  assert.match(r.svg, /today · Jan 8/);
  // the open part of an active bar is hatched
  assert.match(r.svg, /<pattern id="mg-hatch-/);
  assert.match(render(src.replace('today: 2025-01-08', 'notes: dates')).svg, /Jan 6 – Jan 13/);
  assert.doesNotMatch(render(src.replace('today: 2025-01-08', 'notes: none')).svg, /7d · /);
});

test('gantt: bar styles, bar labels and arrow routing', () => {
  const base = `gantt g [OPTS] {
  a "Alpha": 2025-01-06, 1w
  b "Beta": after a, 1w
}
`;
  const r = (opts: string) => render(base.replace('OPTS', opts));
  for (const bars of ['soft', 'solid', 'outline', 'thin']) assert.deepEqual(errs(r(`bars: ${bars}`)), []);
  // labels: bar drops the left label column
  assert.ok(r('labels: bar').layout.panels[0].box.w < r('labels: left').layout.panels[0].box.w);
  // elbows: straight runs with rounded corners; curved: one bezier; hide: none
  const arrows = (opts: string) => r(opts).svg.match(/<path d="M[^"]*[QC][^"]*" fill="none"/g) ?? [];
  assert.equal(arrows('arrows: elbow').length, 1);
  assert.match(arrows('arrows: elbow')[0] ?? '', /L.*Q/);
  assert.match(arrows('arrows: curved')[0] ?? '', /C/);
  assert.equal(arrows('arrows: hide').length, 0);
  // the line stops at the head, which is its own solid triangle
  const svg = r('arrows: elbow').svg;
  const end = arrows('arrows: elbow')[0]!.match(/([\d.]+),[\d.]+" fill/)![1];
  // the shared arrow head starts at its tip, past where the line ends
  const tip = svg.match(/<path d="M([\d.]+),[\d.]+L[^"]*Z" fill="[^"]+" stroke=/)!;
  assert.ok(Number(tip[1]) > Number(end));
  assert.ok(!arrows('arrows: elbow')[0]!.includes('opacity'));
});

test('gantt: grid, summary and density options', () => {
  const base = `gantt g [OPTS] {
  --- S ---
  a: 2025-01-06, 1w
  b: after a, 1w
}
`;
  const r = (opts: string) => render(base.replace('OPTS', opts));
  const h = (opts: string) => r(opts).layout.panels[0].box.h;
  assert.ok(h('density: compact') < h('density: normal'));
  assert.ok(h('density: normal') < h('density: loose'));
  const ticks = (opts: string) => (r(opts).svg.match(/<path d="M[\d.]+,[\d.]+V[\d.]+"/g) ?? []).length;
  assert.ok(ticks('grid: none') < ticks('grid: show'));
  assert.ok(r('summary: hide').svg.length < r('summary: show').svg.length);
});
