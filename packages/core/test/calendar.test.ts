import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, parse, render, setPartTone } from '../src/index.ts';
import { use } from '../src/core/plugin.ts';
import { calendar } from '../src/plugins/calendar.ts';
import { heatLevel } from '../src/plugins/shared.ts';

use(calendar);

const data = (src: string) => parse(src).panels[0].data as any;
const warnings = (src: string) => parse(src).diagnostics.map((d) => d.message);
const day = (s: string) => Date.parse(`${s}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

const SRC = `calendar commits "Commits" [from: 2026-01-01, to: 2026-06-30, unit: commits] {
  2026-01-03: 4
  2026-01-04 [red]: 7
  2026-02-10..2026-02-14: 2
}
`;

test('calendar: reads days, ranges, colours and header props', () => {
  const cal = data(SRC);
  assert.deepEqual(
    cal.entries.map((e: any) => [e.id, e.value, e.tone]),
    [
      ['2026-01-03', 4, undefined],
      ['2026-01-04', 7, 'red'],
      ['2026-02-10..2026-02-14', 2, undefined],
    ],
  );
  assert.equal(cal.days.size, 7);
  assert.equal(cal.days.get(day('2026-02-12')).value, 2);
  assert.equal(cal.days.get(day('2026-01-04')).tone, 'red');
  assert.equal(iso(cal.start), '2026-01-01');
  assert.equal(iso(cal.end), '2026-06-30');
  assert.equal(cal.unit, 'commits');
  assert.equal(cal.total, 21);
  assert.equal(cal.max, 7);
  assert.equal(cal.weekStart, 1);
  assert.equal(cal.legend, true);
  assert.deepEqual(warnings(SRC), []);
});

test('calendar: repeated days add up, a trailing colour works too', () => {
  const cal = data(`calendar c {
  2026-01-05: 2
  2026-01-05: 3 [teal]
  2026-01-04..2026-01-06: 1
}
`);
  assert.equal(cal.days.get(day('2026-01-05')).value, 6);
  assert.equal(cal.days.get(day('2026-01-05')).tone, 'teal');
  assert.equal(cal.days.get(day('2026-01-06')).value, 1);
  assert.deepEqual(
    cal.entries.map((e: any) => e.id),
    ['2026-01-05', '2026-01-05#2', '2026-01-04..2026-01-06'],
  );
});

test('calendar: the default range', () => {
  // the data out to whole weeks, Monday first
  const cal = data('calendar c {\n  2026-01-07: 1\n  2026-01-20: 2\n}\n');
  assert.equal(iso(cal.start), '2026-01-05');
  assert.equal(iso(cal.end), '2026-01-25');
  // Sunday first
  const sun = data('calendar c [week: sunday] {\n  2026-01-07: 1\n  2026-01-20: 2\n}\n');
  assert.equal(sun.weekStart, 0);
  assert.equal(iso(sun.start), '2026-01-04');
  assert.equal(iso(sun.end), '2026-01-24');
  // one day alone shows its month
  const one = data('calendar c {\n  2026-02-14: 1\n}\n');
  assert.equal(iso(one.start), '2026-02-01');
  assert.equal(iso(one.end), '2026-02-28');
  // a month or quarter as `to` means its last day
  const q = data('calendar c [from: 2026-Q1, to: 2026-Q2] {\n  2026-02-14: 1\n}\n');
  assert.equal(iso(q.start), '2026-01-01');
  assert.equal(iso(q.end), '2026-06-30');
});

test('calendar: warns instead of throwing', () => {
  const w = warnings(`calendar c {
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
  const long = parse('calendar c {\n  2020-01-06: 1\n  2026-01-01: 1\n}\n');
  assert.ok(long.diagnostics.some((d) => d.message.startsWith('calendar: showing 3 years from 2020-01-06')));
  const cal = long.panels[0].data as any;
  assert.equal(iso(cal.end), '2023-01-05');
  assert.ok(
    warnings('calendar c {\n  2026-01-01..2030-01-01: 1\n}\n').includes('calendar: a range covers at most 3 years'),
  );
  assert.ok(
    warnings('calendar c [from: 2026-03-01, to: 2026-03-31] {\n  2026-01-01: 1\n}\n').some((m) =>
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
  const cal = data('calendar c [max: 4] {\n  2026-01-05: 1\n  2026-01-06: 20\n}\n');
  assert.equal(cal.max, 4);
  const svg = render('calendar c [max: 4] {\n  2026-01-05: 1\n  2026-01-06: 20\n}\n').svg;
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
  const hidden = render('calendar c [legend: hide] {\n  2026-01-05: 1\n}\n');
  assert.ok(!hidden.svg.includes('More'));
  assert.match(render('theme: dark\n' + SRC).svg, /^<svg/);
  assert.ok(render('calendar c {\n}\n').svg.includes('No days yet'));
});

test('calendar: a range over a year breaks into rows per year', () => {
  const svg = render('calendar c {\n  2024-03-01: 1\n  2025-06-01: 2\n}\n').svg;
  assert.ok(svg.includes('>2024<'));
  assert.ok(svg.includes('>2025<'));
  const short = render('calendar c {\n  2025-11-01: 1\n  2026-02-01: 2\n}\n').svg;
  assert.ok(!short.includes('>2025<'));
});

test('calendar: the size handle grows the cells', () => {
  const plain = render(SRC);
  const big = render(SRC + 'layout {\n  commits:size 80 40\n}\n');
  const w = (s: string) => Number(s.match(/width="([\d.]+)"/)![1]);
  assert.ok(w(big.svg) > w(plain.svg));
});

test('calendar: parts and editPart', () => {
  const src = 'calendar c {\n  2026-01-03: 4\n  2026-01-04 [red]: 7\n}\n';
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
    'calendar c {\n  2026-01-04 [red]: 7\n  2026-01-03: 4\n}\n',
  );
  assert.equal(ed({ op: 'up', id: '2026-01-03' }).source, src);
  assert.equal(ed({ op: 'remove', id: '2026-01-04' }).source, 'calendar c {\n  2026-01-03: 4\n}\n');
  assert.deepEqual(ed({ op: 'add' }), {
    source: src.replace('}\n', '  2026-01-05: 1\n}\n'),
    id: '2026-01-05',
  });
});
