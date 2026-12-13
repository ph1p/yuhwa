import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, parse, render, setPartTone } from '../src/index.ts';
import { use } from '../src/core/plugin.ts';
import { gantt, ganttKind, parseDate } from '../src/plugins/gantt.ts';
import { ganttEditing } from '../src/plugins/gantt/kind.ts';
import { renderText } from '../src/index.ts';

use(gantt);

const SRC = `gantt plan "Launch" {
  today: 2025-01-15
  --- Build ---
  design "Design" [done]: 5d from 2025-01-06
  api "API" [active, crit]: 2w after design
  ui "UI" [blue]: after design to 2025-01-24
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
  assert.match(msgs('gantt g {\n  a: 1d after b\n  b: 1d after a\n}\n'), /depends on itself/);
  assert.match(msgs('gantt g {\n  a: 1d from 2025-01-01\n  b: 1d after zz\n}\n'), /no task "zz"/);
  assert.match(msgs('gantt g {\n  a: 2d\n}\n'), /first task needs a start date/);
  assert.match(msgs('gantt g {\n  a: 1d from 2025-01-01\n  a: 1d from 2025-01-02\n}\n'), /a/);
});

test('gantt: parts and restyle', () => {
  const g = data(SRC);
  const parts = ganttEditing.parts!(g);
  assert.deepEqual(
    parts.map((p) => [p.id, p.kind]),
    [
      ['section 1', 'Build'],
      ['design', 'Build'],
      ['api', 'Build'],
      ['ui', 'Build'],
      ['section 2', 'Ship'],
      ['beta', 'Ship'],
      ['docs', 'Ship'],
    ],
  );
  assert.equal(parts.find((p) => p.id === 'beta')!.label, '◆ beta: Beta');
  const out = setPartTone(SRC, 'plan', 'api', 'green');
  assert.match(out, /api "API" \[green, active, crit\]: 2w after design/);
  const back = setPartTone(out, 'plan', 'ui', null);
  assert.match(back, /ui "UI": after design to 2025-01-24/);
  assert.equal(data(back).tasks.find((t: any) => t.id === 'api').tone, 'green');
});

test('gantt: renders end to end with options and a drag offset', () => {
  const r = render(SRC + 'layout {\n  plan api by 0 20\n}\n');
  assert.deepEqual(errors(SRC), []);
  assert.match(r.svg, /today/);
  assert.match(r.svg, /Design/);
  const plain = render(SRC.replace('  today: 2025-01-15', '  arrows: hide\n  weekends: show'));
  assert.doesNotMatch(plain.svg, />today</);
  assert.equal(plain.diagnostics.filter((x) => x.severity === 'error').length, 0);
});

const errs = (r: { diagnostics: { severity: string }[] }) => r.diagnostics.filter((x) => x.severity === 'error');

test('gantt: progress, owners, notes and the today tag', () => {
  const src = `gantt g {
  today: 2025-01-08
  --- Build [teal] ---
  a "API" [active, progress: 40%, owner: ana]: 1w from 2025-01-06
  b "UI": 3d after a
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
  const base = `gantt g {
  OPTS
  a "Alpha": 1w from 2025-01-06
  b "Beta": 1w after a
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
  const base = `gantt g {
  OPTS
  --- S ---
  a: 1w from 2025-01-06
  b: 1w after a
}
`;
  const r = (opts: string) => render(base.replace('OPTS', opts));
  const h = (opts: string) => r(opts).layout.panels[0].box.h;
  assert.ok(h('density: compact') < h('density: normal'));
  assert.ok(h('density: normal') < h('density: loose'));
  const ticks = (opts: string) => (r(opts).svg.match(/<path d="M[\d.]+,[\d.]+V[\d.]+"/g) ?? []).length;
  assert.ok(ticks('grid: hide') < ticks('grid: show'));
  assert.ok(r('summary: hide').svg.length < r('summary: show').svg.length);
});

test('gantt: an end past the Date range warns instead of hanging', () => {
  for (const len of ['99999999w', `${'9'.repeat(320)}d`]) {
    const r = render(`gantt p {\n  scale: day\n  weekends: show\n  a: ${len} from 2025-01-01\n}\n`);
    assert.ok(r.diagnostics.some((d) => d.message.includes('ends past the last date')));
    assert.match(r.svg, /<svg/);
  }
});

test('gantt: a long after-chain resolves without overflowing the stack', () => {
  const lines = ['gantt p {'];
  for (let i = 0; i < 5000; i++) {
    lines.push(`  t${i}: 1d after t${i + 1}`);
  }
  lines.push('  t5000: 1d from 2025-01-01', '}');
  const d = parse(lines.join('\n'));
  assert.deepEqual(d.diagnostics, []);
  const g = d.panels[0].data as any;
  assert.equal(g.tasks[0].end - g.tasks[5000].start, 5001 * 86400000);
  // cycles still warn
  const c = parse('gantt p {\n  a: 1d after b\n  b: 1d after a\n}\n').diagnostics.map((x) => x.message);
  assert.ok(c.some((m) => m.includes('depends on itself')));
});

test('gantt: years 0-99 stay in the first century', () => {
  assert.equal(new Date(parseDate('0050-01-01')).getUTCFullYear(), 50);
  assert.equal(new Date(parseDate('0000-03-01 10:30')).toISOString(), '0000-03-01T10:30:00.000Z');
  assert.ok(Number.isNaN(parseDate('0050-02-30')));
});

test('gantt: weekend shading is skipped over very long spans', () => {
  const src = (end: string, show = 'show') =>
    `gantt p {\n  weekends: ${show}\n  scale: day\n  a: 2025-01-01 to ${end}\n}\n`;
  // weekend bands have no hook: count the shading against the same chart without it
  const shaded = (end: string) => {
    const n = (s: string) => (render(s).svg.match(/opacity="0\.14"/g) ?? []).length;
    return n(src(end)) - n(src(end, 'hide'));
  };
  assert.ok(shaded('2025-01-31') >= 8);
  assert.equal(shaded('9999-12-01'), 0);
  assert.ok(render(src('9999-12-01')).svg.length < 2_000_000);
});

test('gantt: hatch ids take the panel id prefix', () => {
  const box = { x: 0, y: 0, w: 400, h: 200 };
  const g = data('gantt p {\n  a [active]: 5d from 2025-01-01\n}\n');
  const r = render('gantt p {\n  a [active]: 5d from 2025-01-01\n}\n');
  const id = r.svg.match(/<pattern id="([^"]+)"/)?.[1] ?? '';
  assert.match(id, /-hatch-/);
  const panel = r.layout.panels[0] as any;
  const svg = ganttKind.render(g, box, { ...panel.ctx, idPrefix: 'd7-p' });
  assert.match(svg, /<pattern id="d7-p-hatch-/);
});

test('dates far apart keep the chart a sane width', () => {
  for (const body of ['a: 3d from 2020-01-01\n  b: 1d from 9999-01-01', 'a: 99999d from 2020-01-01']) {
    const svg = render(`gantt g {\n  scale: day\n  ${body}\n}\n`).svg;
    const w = Number(svg.match(/viewBox="\S+ \S+ (\S+)/)![1]);
    assert.ok(w < 20000, `width ${w}`);
  }
});

test('gantt: month, quarter and year dates and lengths', () => {
  const g = data(
    'gantt r {\n  a: 1q from 2026-Q2\n  b: 2mo from 2026-03\n  c: 1y from 2026 Q4\n  d: 1mo from 2026-01-31\n}\n',
  );
  const by = Object.fromEntries(g.tasks.map((t: any) => [t.id, t]));
  assert.equal(by.a.start, Date.UTC(2026, 3, 1));
  assert.equal(by.a.end, Date.UTC(2026, 6, 1));
  assert.equal(by.a.span, '1q');
  assert.equal(by.b.start, Date.UTC(2026, 2, 1));
  assert.equal(by.b.end, Date.UTC(2026, 4, 1));
  assert.equal(by.c.end, Date.UTC(2027, 9, 1));
  assert.equal(by.d.end, Date.UTC(2026, 2, 3));
  assert.ok(Number.isNaN(parseDate('2026-13')));
  assert.ok(Number.isNaN(parseDate('2026-Q5')));
  assert.deepEqual(errors('gantt r {\n  a: 3x from 2026-Q1\n}\n'), []);
  assert.match(parse('gantt r {\n  a: 3x from 2026-Q1\n}\n').diagnostics[0].message, /3mo, 2q, 1y/);
});

test('gantt: quarter and year scales label the axis', () => {
  const src = (scale: string) => `gantt r {\n  scale: ${scale}\n  a: 2y from 2026-01-01\n}\n`;
  const q = render(src('quarter')).svg;
  assert.match(q, />Q1 2026</);
  assert.match(q, />Q2</);
  assert.doesNotMatch(q, />Feb</);
  const y = render(src('year')).svg;
  assert.match(y, />2027</);
  assert.doesNotMatch(y, />Q2</);
  const w = (s: string) => +render(src(s)).svg.match(/width="([\d.]+)"/)![1];
  assert.ok(w('year') < w('quarter'));
});

test('gantt: arrows per task and a -> b links', () => {
  const arrows = (src: string) => render(src).svg.match(/<path d="M[^"]*Q[^"]*" fill="none"/g)?.length ?? 0;
  const base = 'a: 2d from 2025-01-01\n  b: 2d after a\n  c: 2d from 2025-01-10\n';
  assert.equal(arrows(`gantt g {\n  ${base}}\n`), 1);
  assert.equal(arrows(`gantt g {\n  ${base.replace('b: 2d after', 'b [arrows: hide]: 2d after')}}\n`), 0);
  // a link draws without moving the dates
  const linked = `gantt g {\n  ${base}  a -> c\n}\n`;
  assert.equal(arrows(linked), 2);
  assert.equal(data(linked).tasks[2].start, parseDate('2025-01-10'));
  assert.deepEqual(data('gantt g {\n  a: 1d from 2025-01-01\n  b: 1d\n  c: 1d\n  a b -> c\n}\n').links, [
    { from: 'a', to: 'c', line: 3 },
    { from: 'b', to: 'c', line: 3 },
  ]);
  // header `arrows: hide` hides the `after` arrows, not the links
  assert.equal(arrows(`gantt g {\n  arrows: hide\n  ${base}  a -> c\n}\n`), 1);
  assert.equal(arrows(`gantt g {\n  ${base}  a -> b\n}\n`), 1);
  assert.match(parse(`gantt g {\n  ${base}  a -> zz\n}\n`).diagnostics[0].message, /no task "zz"/);
});

test('gantt: summary bars only over sections with two tasks unless shown', () => {
  const src = (opt: string) =>
    `gantt g {${opt}\n  --- One ---\n  a: 2d from 2025-01-01\n  --- Two ---\n  b: 2d from 2025-01-02\n  c: 2d from 2025-01-03\n}\n`;
  // summary bars have no hook: count open paths against the chart with summaries hidden
  const paths = (opt: string) => (render(src(opt)).svg.match(/<path [^>]*fill="none"/g) ?? []).length;
  const bars = (opt: string) => paths(opt) - paths('\n  summary: hide');
  assert.equal(bars(''), 1);
  assert.equal(bars('\n  summary: show'), 2);
});

test('gantt: task fields edit dates, labels and props', () => {
  const src = `gantt p {\n  a "Alpha" [blue]: 5d from 2026-01-05\n  b: 2q after a [owner: ana]\n  c: 3d\n}\n`;
  const ed = (id: string, key: string, value: string | null) =>
    editPart(src, 'p', { op: 'set', id, key, value })
      .source.split('\n')
      .find((l) => l.trim().startsWith(id))!
      .trim();
  const part = ganttEditing.parts!(data(src)).find((p) => p.id === 'a')!;
  assert.equal(part.fields!.start, 'date');
  assert.deepEqual(part.values, { text: 'Alpha', start: '2026-01-05', after: '', end: '2026-01-10', length: '5d' });
  assert.equal(ed('a', 'start', '2026-02-01'), 'a "Alpha" [blue]: 5d from 2026-02-01');
  assert.equal(ed('a', 'end', '2026-02-20'), 'a "Alpha" [blue]: 2026-01-05 to 2026-02-20');
  assert.equal(ed('b', 'end', '2026-09-01'), 'b: after a to 2026-09-01 [owner: ana]');
  // a lone date would read as the start: the computed start is written too
  assert.equal(ed('c', 'end', '2026-12-24'), 'c: 2026-07-10 to 2026-12-24');
  assert.equal(ed('c', 'start', '2026-06-01'), 'c: 3d from 2026-06-01');
  assert.equal(ed('b', 'done', 'true'), 'b: 2q after a [owner: ana, done]');
  assert.equal(ed('a', 'text', 'New "x"'), 'a "New \\"x\\"" [blue]: 5d from 2026-01-05');
  assert.equal(ed('a', 'text', null), 'a [blue]: 5d from 2026-01-05');
  assert.equal(ed('a', 'after', 'c'), 'a "Alpha" [blue]: 5d after c');
  // clearing `after` pins the task where it is now
  assert.equal(ed('b', 'after', null), 'b: 2q from 2026-01-10 [owner: ana]');
  assert.equal(ed('b', 'length', '1y'), 'b: 1y after a [owner: ana]');
  // a lone length stays a length
  assert.equal(ed('c', 'length', '1w'), 'c: 1w');
  // values that would not read back, keys the part does not offer and new lines are refused
  for (const [k, v] of [
    ['start', 'soon'],
    ['length', 'long'],
    ['after', 'a;b'],
    ['bogus', 'x'],
    ['text', 'a\nb'],
  ]) {
    assert.equal(editPart(src, 'p', { op: 'set', id: 'a', key: k, value: v }).source, src, `${k}: ${v}`);
  }
});

test('gantt: tasks move, go and come; sections rename and take tasks', () => {
  const src = `gantt p {
  a: 5d from 2026-01-05
  --- Build [green] ---
  b: 3d
  // note
  c: 2d
  a -> c
  section Ship
}
`;
  const body = (r: { source: string }) =>
    r.source
      .split('\n')
      .slice(1, -2)
      .map((l) => l.trim());
  const ed = (edit: Parameters<typeof editPart>[2]) => body(editPart(src, 'p', edit));
  const parts = ganttEditing.parts!(data(src));
  assert.deepEqual(
    parts.map((p) => [p.kind, p.id]),
    [
      ['tasks', 'a'],
      ['Build', 'section 1'],
      ['Build', 'b'],
      ['Build', 'c'],
      ['Ship', 'section 2'],
    ],
  );
  // a task steps over the section line and the comment, not past them
  assert.deepEqual(ed({ op: 'down', id: 'a' }).slice(0, 3), [
    '--- Build [green] ---',
    'a: 5d from 2026-01-05',
    'b: 3d',
  ]);
  assert.deepEqual(ed({ op: 'up', id: 'c' }).slice(1, 5), ['--- Build [green] ---', 'c: 2d', 'b: 3d', '// note']);
  assert.equal(editPart(src, 'p', { op: 'up', id: 'a' }).source, src);
  assert.ok(!ed({ op: 'remove', id: 'b' }).includes('b: 3d'));
  assert.deepEqual(ed({ op: 'remove', id: 'section 1' }).slice(0, 2), ['a: 5d from 2026-01-05', 'b: 3d']);
  assert.equal(ed({ op: 'set', id: 'section 1', key: 'text', value: 'Make' })[1], '--- Make [green] ---');
  assert.equal(ed({ op: 'set', id: 'section 1', key: 'color', value: null })[1], '--- Build ---');
  assert.equal(ed({ op: 'set', id: 'section 2', key: 'color', value: 'red' }).at(-1), 'section Ship [red]');
  // `add` on a section puts a task after its last one; without an id after the chart's last
  assert.equal(ed({ op: 'add', id: 'section 1' })[5], 'task4 "New task": 3d');
  assert.equal(editPart(src, 'p', { op: 'add', id: 'section 1' }).id, 'task4');
  assert.equal(ed({ op: 'add', id: 'section 2' }).at(-1), 'task4 "New task": 3d');
  assert.equal(ed({ op: 'add' })[5], 'task4 "New task": 3d');
});

test('gantt: today takes a date or now, and says when it falls outside the chart', () => {
  const msgs = (v: string, task = '1d from 2025-01-01') =>
    parse(`gantt g {\n  today: ${v}\n  a: ${task}\n}\n`).diagnostics.map((d) => d.message);
  assert.deepEqual(msgs('2025-01-01'), []);
  assert.deepEqual(msgs('2025-Q1'), []);
  const now = new Date().toISOString().slice(0, 10);
  assert.deepEqual(msgs('now', `1d from ${now}`), []);
  assert.match(msgs('now').join(), /today \(\d{4}-\d\d-\d\d\) is outside the chart's dates/);
  assert.match(msgs('tomorrow').join(), /today expects a date/);
});

test('gantt: edits keep the comments in the body', () => {
  const src = `gantt p {\n  // the plan\n  a: 5d from 2026-01-05 // first\n  b: 3d\n}\n`;
  assert.equal(
    editPart(src, 'p', { op: 'down', id: 'a' }).source,
    `gantt p {\n  // the plan\n  b: 3d\n  a: 5d from 2026-01-05 // first\n}\n`,
  );
  assert.equal(
    editPart(src, 'p', { op: 'set', id: 'a', key: 'length', value: '1w' }).source,
    `gantt p {\n  // the plan\n  a: 1w from 2026-01-05 // first\n  b: 3d\n}\n`,
  );
});

test('gantt: text form shows sections, dates, bars and notes', () => {
  const source = [
    'gantt g {',
    '  --- Build ---',
    '  api "Build API" [done]: 5d from 2025-01-06',
    '  ship [milestone]: after api',
    '}',
  ].join('\n');
  const rows = renderText(source).text.trimEnd().split('\n');
  assert.equal(rows[0], 'Build');
  assert.match(rows[1], /^ {2}Build API {2}2025-01-06 \.\. 2025-01-11 {2}█+ +done$/);
  assert.match(rows[2], /^ {2}ship {7}2025-01-11 {20,}◆ +after api$/);
  const ascii = renderText(source, { ascii: true }).text;
  assert.match(ascii, /^[\x20-\x7e\n]*$/);
  assert.match(ascii, /#+/);
});
