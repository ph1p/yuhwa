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
  assert.match(r.svg, /<pattern id="[^"]*-hatch-/);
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
  for (const bars of ['soft', 'solid', 'outline', 'thin']) {
    assert.deepEqual(errs(r(`bars: ${bars}`)), []);
  }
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

test('gantt: an end past the Date range warns instead of hanging', () => {
  for (const len of ['99999999w', `${'9'.repeat(320)}d`]) {
    const r = render(`gantt p [scale: day, weekends: show] {\n  a: 2025-01-01, ${len}\n}\n`);
    assert.ok(r.diagnostics.some((d) => d.message.includes('ends past the last date')));
    assert.match(r.svg, /<svg/);
  }
});

test('gantt: a long after-chain resolves without overflowing the stack', () => {
  const lines = ['gantt p {'];
  for (let i = 0; i < 5000; i++) {
    lines.push(`  t${i}: after t${i + 1}, 1d`);
  }
  lines.push('  t5000: 2025-01-01, 1d', '}');
  const d = parse(lines.join('\n'));
  assert.deepEqual(d.diagnostics, []);
  const g = d.panels[0].data as any;
  assert.equal(g.tasks[0].end - g.tasks[5000].start, 5001 * 86400000);
  // cycles still warn
  const c = parse('gantt p {\n  a: after b, 1d\n  b: after a, 1d\n}\n').diagnostics.map((x) => x.message);
  assert.ok(c.some((m) => m.includes('depends on itself')));
});

test('gantt: years 0-99 stay in the first century', () => {
  assert.equal(new Date(parseDate('0050-01-01')).getUTCFullYear(), 50);
  assert.equal(new Date(parseDate('0000-03-01 10:30')).toISOString(), '0000-03-01T10:30:00.000Z');
  assert.ok(Number.isNaN(parseDate('0050-02-30')));
});

test('gantt: weekend shading is skipped over very long spans', () => {
  const src = (end: string) => `gantt p [weekends: show, scale: day] {\n  a: 2025-01-01, ${end}\n}\n`;
  const weekends = (s: string) => (render(s).svg.match(/opacity="0\.14"/g) ?? []).length;
  assert.ok(weekends(src('2025-01-31')) >= 8);
  assert.equal(weekends(src('9999-12-01')), 0);
  assert.ok(render(src('9999-12-01')).svg.length < 2_000_000);
});

test('gantt: hatch ids take the panel id prefix', () => {
  const box = { x: 0, y: 0, w: 400, h: 200 };
  const g = data('gantt p {\n  a [active]: 2025-01-01, 5d\n}\n');
  const r = render('gantt p {\n  a [active]: 2025-01-01, 5d\n}\n');
  const id = r.svg.match(/<pattern id="([^"]+)"/)?.[1] ?? '';
  assert.match(id, /-hatch-/);
  const panel = r.layout.panels[0] as any;
  const svg = ganttKind.render(g, box, { ...panel.ctx, idPrefix: 'd7-p' });
  assert.match(svg, /<pattern id="d7-p-hatch-/);
});

test('dates far apart keep the chart a sane width', () => {
  for (const body of ['a: 2020-01-01, 3d\n  b: 9999-01-01, 1d', 'a: 2020-01-01, 99999d']) {
    const svg = render(`gantt g [scale: day] {\n  ${body}\n}\n`).svg;
    const w = Number(svg.match(/viewBox="\S+ \S+ (\S+)/)![1]);
    assert.ok(w < 20000, `width ${w}`);
  }
});
