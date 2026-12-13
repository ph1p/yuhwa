import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, parse, render, setPartTone, writePanelDrag } from '../src/index.ts';
import { use } from '../src/core/plugin.ts';
import { calendar } from '../src/plugins/calendar.ts';
import { heatLevel } from '../src/plugins/shared.ts';
import { dayCells } from '../src/plugins/calendar/parse.ts';
import { renderText } from '../src/index.ts';
import { panelHandles } from '../src/core/edit/editing.ts';

use(calendar);

const data = (src: string) => parse(src).panels[0].data as any;
const cells = (src: string) => dayCells(data(src).entries) as Map<number, any>;
const warnings = (src: string) => parse(src).diagnostics.map((d) => d.message);
const day = (s: string) => Date.parse(`${s}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

const SRC = `calendar commits "Commits" {
  type: heatmap
  from: 2026-01-01
  to: 2026-06-30
  unit: commits
  2026-01-03: 4
  2026-01-04 [red]: 7
  2026-02-10..2026-02-14: 2
}
`;

test('calendar: reads days, ranges, colors and header props', () => {
  const cal = data(SRC);
  assert.deepEqual(
    cal.entries.map((e: any) => [e.id, e.value, e.tone]),
    [
      ['2026-01-03', 4, undefined],
      ['2026-01-04', 7, 'red'],
      ['2026-02-10..2026-02-14', 2, undefined],
    ],
  );
  const days = cells(SRC);
  assert.equal(days.size, 7);
  assert.equal(days.get(day('2026-02-12')).value, 2);
  assert.equal(days.get(day('2026-01-04')).tone, 'red');
  assert.equal(iso(cal.start), '2026-01-01');
  assert.equal(iso(cal.end), '2026-06-30');
  assert.equal(cal.unit, 'commits');
  assert.equal(cal.type, 'heatmap');
  assert.equal(cal.weekStart, 1);
  assert.equal(cal.legend, true);
  assert.deepEqual(warnings(SRC), []);
});

test('calendar: repeated days add up, a trailing color works too', () => {
  const src = `calendar c {
  type: heatmap
  2026-01-05: 2
  2026-01-05: 3 [teal]
  2026-01-04..2026-01-06: 1
}
`;
  const cal = data(src);
  const days = cells(src);
  assert.equal(days.get(day('2026-01-05')).value, 6);
  assert.equal(days.get(day('2026-01-05')).tone, 'teal');
  assert.equal(days.get(day('2026-01-06')).value, 1);
  assert.deepEqual(
    cal.entries.map((e: any) => e.id),
    ['2026-01-05', '2026-01-05#2', '2026-01-04..2026-01-06'],
  );
});

test('calendar: the default range', () => {
  // the data out to whole weeks, Monday first
  const cal = data('calendar c {\n  type: heatmap\n  2026-01-07: 1\n  2026-01-20: 2\n}\n');
  assert.equal(iso(cal.start), '2026-01-05');
  assert.equal(iso(cal.end), '2026-01-25');
  // Sunday first
  const sun = data('calendar c {\n  type: heatmap\n  week: sunday\n  2026-01-07: 1\n  2026-01-20: 2\n}\n');
  assert.equal(sun.weekStart, 0);
  assert.equal(iso(sun.start), '2026-01-04');
  assert.equal(iso(sun.end), '2026-01-24');
  // one day alone shows its month
  const one = data('calendar c {\n  type: heatmap\n  2026-02-14: 1\n}\n');
  assert.equal(iso(one.start), '2026-02-01');
  assert.equal(iso(one.end), '2026-02-28');
  // a month or quarter as `to` means its last day
  const q = data('calendar c {\n  type: heatmap\n  from: 2026-Q1\n  to: 2026-Q2\n  2026-02-14: 1\n}\n');
  assert.equal(iso(q.start), '2026-01-01');
  assert.equal(iso(q.end), '2026-06-30');
});

test('calendar: warns instead of throwing', () => {
  const w = warnings(`calendar c {
  type: heatmap
  2026-02-30: 1
  2026-01-03: lots
  2026-01-10..2026-01-02: 1
  nonsense
  2026-01-03: -2
  2026-01-03: 4
}
`);
  assert.ok(w.includes('calendar: "2026-02-30" is not a date (write YYYY-MM-DD)'), w.join('\n'));
  assert.ok(w.includes('calendar: "lots" is not a number'));
  assert.ok(w.includes('calendar: the range 2026-01-10..2026-01-02 ends before it starts'));
  assert.ok(w.some((m) => m.startsWith('calendar: write "YYYY-MM-DD: value"')));
  assert.ok(w.includes('calendar: -2 is below 0'));
  // a range over three years is cut
  const long = parse('calendar c {\n  type: heatmap\n  2020-01-06: 1\n  2026-01-01: 1\n}\n');
  assert.ok(long.diagnostics.some((d) => d.message.startsWith('calendar: showing 3 years from 2020-01-06')));
  const cal = long.panels[0].data as any;
  assert.equal(iso(cal.end), '2023-01-05');
  assert.ok(
    warnings('calendar c {\n  type: heatmap\n  2026-01-01..2030-01-01: 1\n}\n').includes(
      'calendar: a range covers at most 3 years',
    ),
  );
  assert.ok(
    warnings('calendar c {\n  type: heatmap\n  from: 2026-03-01\n  to: 2026-03-31\n  2026-01-01: 1\n}\n').some((m) =>
      m.includes('no day falls between'),
    ),
  );
});

test('calendar: shading levels', () => {
  assert.equal(heatLevel(0, 10), 0);
  assert.equal(heatLevel(1, 10), 1);
  assert.equal(heatLevel(2, 10), 1);
  assert.equal(heatLevel(3, 10), 2);
  assert.equal(heatLevel(6, 10), 3);
  assert.equal(heatLevel(8, 10), 4);
  assert.equal(heatLevel(10, 10), 5);
  assert.equal(heatLevel(50, 10), 5);
  assert.equal(heatLevel(3, 0), 0);
  // `max` pins the top
  const cal = data('calendar c {\n  type: heatmap\n  max: 4\n  2026-01-05: 1\n  2026-01-06: 20\n}\n');
  assert.equal(cal.max, 4);
  const svg = render('calendar c {\n  type: heatmap\n  max: 4\n  2026-01-05: 1\n  2026-01-06: 20\n}\n').svg;
  assert.match(svg, /fill-opacity="0.45"[^>]*><title>2026-01-05: 1<\/title>/);
});

test('calendar: renders end to end', () => {
  const r = render(SRC);
  assert.equal(r.diagnostics.filter((x) => x.severity === 'error').length, 0);
  for (const s of ['Commits', 'Jan', 'Jun', 'Mon', 'Wed', 'Fri', 'Less', 'More', '21 commits']) {
    assert.ok(r.svg.includes(s), s);
  }
  assert.ok(r.svg.includes('<title>2026-01-04: 7 commits</title>'));
  assert.ok(r.svg.includes('data-part="2026-02-10..2026-02-14"'));
  // 181 days from January to June
  assert.equal(r.svg.match(/<title>2026-/g)!.length, 181);
  const hidden = render('calendar c {\n  type: heatmap\n  legend: hide\n  2026-01-05: 1\n}\n');
  assert.ok(!hidden.svg.includes('More'));
  assert.ok(render('calendar c {\n  type: heatmap\n}\n').svg.includes('No days yet'));
});

test('calendar: a range over a year breaks into rows per year', () => {
  const svg = render('calendar c {\n  type: heatmap\n  2024-03-01: 1\n  2025-06-01: 2\n}\n').svg;
  assert.ok(svg.includes('>2024<'));
  assert.ok(svg.includes('>2025<'));
  const short = render('calendar c {\n  type: heatmap\n  2025-11-01: 1\n  2026-02-01: 2\n}\n').svg;
  assert.ok(!short.includes('>2025<'));
});

test('calendar: the size handle grows the cells', () => {
  const plain = render(SRC);
  const big = render(SRC + 'layout {\n  commits size by 80 40\n}\n');
  const w = (s: string) => Number(s.match(/width="([\d.]+)"/)![1]);
  assert.ok(w(big.svg) > w(plain.svg));
});

test('calendar: parts and editPart', () => {
  const src = 'calendar c {\n  type: heatmap\n  2026-01-03: 4\n  2026-01-04 [red]: 7\n}\n';
  const ed = (edit: Parameters<typeof editPart>[2]) => editPart(src, 'c', edit);
  assert.deepEqual(ed({ op: 'set', id: '2026-01-03', key: 'value', value: '9' }), {
    source: src.replace('2026-01-03: 4', '2026-01-03: 9'),
    id: '2026-01-03',
  });
  assert.deepEqual(ed({ op: 'set', id: '2026-01-03', key: 'date', value: '2026-01-01 .. 2026-01-02' }), {
    source: src.replace('2026-01-03: 4', '2026-01-01..2026-01-02: 4'),
    id: '2026-01-01..2026-01-02',
  });
  // read back: a bad date or number is refused
  assert.equal(ed({ op: 'set', id: '2026-01-03', key: 'date', value: '2026-02-30' }).source, src);
  assert.equal(ed({ op: 'set', id: '2026-01-03', key: 'value', value: 'many' }).source, src);
  assert.equal(ed({ op: 'set', id: '2026-01-03', key: 'value', value: '-1' }).source, src);
  assert.equal(setPartTone(src, 'c', '2026-01-03', 'teal'), src.replace('2026-01-03: 4', '2026-01-03 [teal]: 4'));
  assert.equal(setPartTone(src, 'c', '2026-01-04', null), src.replace(' [red]', ''));
  assert.equal(
    ed({ op: 'down', id: '2026-01-03' }).source,
    'calendar c {\n  type: heatmap\n  2026-01-04 [red]: 7\n  2026-01-03: 4\n}\n',
  );
  assert.equal(ed({ op: 'up', id: '2026-01-03' }).source, src);
  assert.equal(ed({ op: 'remove', id: '2026-01-04' }).source, 'calendar c {\n  type: heatmap\n  2026-01-03: 4\n}\n');
  assert.deepEqual(ed({ op: 'add' }), {
    source: src.replace('}\n', '  2026-01-05: 1\n}\n'),
    id: '2026-01-05',
  });
});

const MONTH = `calendar team "Team" {
  2026-03-02: Sprint review
  2026-03-09..2026-03-13 [green]: Offsite
  2026-03-20 [red]:
  2026-04-01: Release
}
`;

test('calendar: the month view is the default', () => {
  const cal = data(MONTH);
  assert.equal(cal.type, 'month');
  assert.deepEqual(
    cal.entries.map((e: any) => [e.id, e.text, e.tone ?? null]),
    [
      ['2026-03-02', 'Sprint review', null],
      ['2026-03-09..2026-03-13', 'Offsite', 'green'],
      ['2026-03-20', '', 'red'],
      ['2026-04-01', 'Release', null],
    ],
  );
  // whole months, from the first event's to the last one's
  assert.equal(iso(cal.start), '2026-03-01');
  assert.equal(iso(cal.end), '2026-04-30');
  assert.deepEqual(warnings(MONTH), []);
  // text is not read as a number, and a heatmap-only prop warns
  assert.deepEqual(warnings('calendar c {\n  2026-03-02: lots\n}\n'), []);
  assert.ok(warnings('calendar c {\n  unit: x\n  2026-03-02: a\n}\n').some((m) => m.includes('type: heatmap')));
  // at most 12 months
  const long = warnings('calendar c {\n  2026-01-02: a\n  2027-06-01: b\n}\n');
  assert.ok(
    long.some((m) => m.startsWith('calendar: showing 12 months from 2026-01-01')),
    long.join('\n'),
  );
  assert.ok(warnings('calendar c {\n  type: weekly\n}\n').some((m) => m.includes('unknown type')));
});

test('calendar: renders months, events and marked days', () => {
  const r = render(MONTH);
  assert.equal(r.diagnostics.length, 0);
  for (const s of ['March 2026', 'April 2026', '>Mon<', '>Sun<', '>Sprint review<', '>Offsite<', '>Release<']) {
    assert.ok(r.svg.includes(s), s);
  }
  // 31 + 30 days, the marked day carries its part. Day cells have no class or
  // data hook, so count them against a March-only calendar instead of exactly
  const cells = (svg: string) => (svg.match(/<rect [^>]*stroke-opacity="0.35"/g) ?? []).length;
  const march = cells(render('calendar m {\n  2026-03-02: a\n}\n').svg);
  assert.ok(march >= 31, `${march} cells for March`);
  assert.equal(cells(r.svg) - march, 30);
  assert.match(r.svg, /data-part="2026-03-20"><title>2026-03-20<\/title>/);
  assert.ok(r.svg.includes('data-part="2026-03-09..2026-03-13"'));
  assert.ok(render('calendar c {\n}\n').svg.includes('No events yet'));
  // events past the rows a day has room for become +N
  const busy = render(
    'calendar c {\n' + [1, 2, 3, 4, 5, 6].map((k) => `  2026-03-02: Event ${k}\n`).join('') + '}\n',
  ).svg;
  assert.ok(busy.includes('>+2<'), busy);
  // columns: one month per row stacks them
  const w = (s: string) => Number(s.match(/width="([\d.]+)"/)![1]);
  assert.ok(w(render(MONTH.replace('"Team" {', '"Team" {\n  columns: 1')).svg) < w(r.svg));
});

function dragTo(src: string, part: string, target: string) {
  const { diagram, layout } = render(src);
  const panel = layout.panels[0];
  const h = panelHandles(panel).find((x) => x.part === part)!;
  const t = panelHandles(panel).find((x) => x.part === target)!;
  (((diagram.layout.panels ??= {})[panel.decl.id] ??= {}).parts ??= {})[part] = { x: t.x - h.x, y: t.y - h.y };
  return writePanelDrag(src, diagram, panel.decl.id, h);
}

test('calendar: dragging an event moves its days', () => {
  const { layout } = render(MONTH);
  assert.deepEqual(
    panelHandles(layout.panels[0]).map((h) => h.part),
    ['move-1', 'end-1', 'move-2', 'end-2', 'move-3', 'move-4', 'end-4', 'size'],
  );
  // the review onto the release day
  assert.equal(dragTo(MONTH, 'move-1', 'move-4'), MONTH.replace('2026-03-02: Sprint', '2026-04-01: Sprint'));
  // the offsite keeps its five days
  assert.equal(
    dragTo(MONTH, 'move-2', 'move-1'),
    MONTH.replace('2026-03-09..2026-03-13 [green]', '2026-03-02..2026-03-06 [green]'),
  );
  // its end onto the marked day
  assert.equal(
    dragTo(MONTH, 'end-2', 'move-3'),
    MONTH.replace('2026-03-09..2026-03-13 [green]', '2026-03-09..2026-03-20 [green]'),
  );
  // an end dragged before the start leaves one day
  assert.equal(dragTo(MONTH, 'end-2', 'move-1'), MONTH.replace('2026-03-09..2026-03-13 [green]', '2026-03-09 [green]'));
  // a heatmap day moves the same way
  const heat = 'calendar c {\n  type: heatmap\n  2026-01-05: 1\n  2026-01-20: 4\n}\n';
  assert.equal(dragTo(heat, 'move-1', 'move-2'), heat.replace('2026-01-05: 1', '2026-01-20: 1'));
});

test('calendar: a drag in progress previews the move', () => {
  const plain = render(MONTH);
  const handles = panelHandles(plain.layout.panels[0]);
  const [a, b] = [handles.find((h) => h.part === 'move-1')!, handles.find((h) => h.part === 'move-4')!];
  const svg = render(MONTH + `layout {\n  team move-1 by ${b.x - a.x} ${b.y - a.y}\n}\n`).svg;
  assert.notEqual(svg, plain.svg);
  assert.equal(svg.match(/>Sprint review</g)!.length, 1);
});

test('calendar: month parts and edits', () => {
  const ed = (edit: Parameters<typeof editPart>[2]) => editPart(MONTH, 'team', edit);
  const parts = parse(MONTH).panels[0];
  assert.ok(parts);
  assert.equal(
    ed({ op: 'set', id: '2026-03-02', key: 'text', value: 'Demo day' }).source,
    MONTH.replace('Sprint review', 'Demo day'),
  );
  // no text: a marked day
  assert.equal(
    ed({ op: 'set', id: '2026-03-02', key: 'text', value: '' }).source,
    MONTH.replace(': Sprint review', ':'),
  );
  assert.equal(
    ed({ op: 'set', id: '2026-03-20', key: 'text', value: 'Holiday' }).source,
    MONTH.replace('[red]:', '[red]: Holiday'),
  );
  assert.deepEqual(ed({ op: 'add' }), {
    source: MONTH.replace('Release\n', 'Release\n  2026-04-02: New event\n'),
    id: '2026-04-02',
  });
});

test('calendar: an event is grabbed where it is drawn, and a drop on its own day writes nothing', () => {
  const src = 'calendar team "Team" {\n  2026-03-20: [#f43f52]\n}\n';
  const { diagram, layout } = render(src);
  const panel = layout.panels[0];
  const move = panelHandles(panel).find((handle) => handle.part === 'move-1')!;
  assert.equal(move.areas?.length, 1);
  const [day] = move.areas!;
  assert.ok(day.x <= move.x && move.x <= day.x + day.w && day.y <= move.y && move.y <= day.y + day.h);
  // a small nudge stays on the day: neither the body nor a layout block changes
  diagram.layout.panels = { team: { parts: { 'move-1': { x: 2, y: 1 } } } };
  assert.equal(writePanelDrag(src, diagram, 'team', move), src);
  // one day to the right
  diagram.layout.panels = { team: { parts: { 'move-1': { x: day.w + 2, y: 0 } } } };
  assert.equal(writePanelDrag(src, diagram, 'team', move), src.replace('2026-03-20', '2026-03-21'));
});

test('calendar: a bare day with no color or colon moves too', () => {
  const src = 'calendar team "Team" {\n  2026-03-02: Review\n  2026-03-20\n}\n';
  assert.equal(dragTo(src, 'move-2', 'move-1'), src.replace('2026-03-20', '2026-03-02'));
});

test('calendar: text form groups entries by month', () => {
  const source =
    'calendar c {\n  2026-03-02: Review\n  2026-03-09..2026-03-13: **Offsite**\n  2026-03-20 [red]:\n  2026-04-06: Retro\n}';
  assert.deepEqual(renderText(source).text.trimEnd().split('\n'), [
    '2026-03',
    '  Mon 2026-03-02              Review',
    '  Mon 2026-03-09..2026-03-13  Offsite',
    '  Fri 2026-03-20              (marked)',
    '2026-04',
    '  Mon 2026-04-06              Retro',
  ]);
  assert.match(renderText(source, { ascii: true }).text, /^[\x20-\x7e\n]*$/);
});

test('calendar: text form of a heatmap lists values and the total', () => {
  const rows = renderText(
    'calendar c {\n  type: heatmap\n  unit: commits\n  2026-01-03: 4\n  2026-01-05: 2\n}',
  ).text.split('\n');
  assert.deepEqual(rows.filter(Boolean), ['Sat 2026-01-03  4 commits', 'Mon 2026-01-05  2 commits', 'total 6 commits']);
});
