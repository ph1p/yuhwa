import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromTable, parseDate, parseNumber, parseTable, render } from '../src/index.ts';

/** the drawn source without the leading comment, checked to render cleanly */
function draw(input: string, opts?: Parameters<typeof fromTable>[1]): string {
  const { source } = fromTable(input, opts);
  assert.deepEqual(render(source).diagnostics, [], source);
  return source.replace(/^\/\/.*\n/, '');
}

test('table: numbers in the formats spreadsheets export', () => {
  assert.equal(parseNumber('$12,400'), 12400);
  assert.equal(parseNumber('1.234.567'), 1234567);
  assert.equal(parseNumber('1.234,5 €'), 1234.5);
  assert.equal(parseNumber('3,5'), 3.5);
  assert.equal(parseNumber('12k'), 12000);
  assert.equal(parseNumber('2.5M'), 2.5e6);
  assert.equal(parseNumber('(300)'), -300);
  assert.equal(parseNumber('45%'), 45);
  assert.equal(parseNumber('EUR 10'), 10);
  assert.equal(parseNumber('WEB-1'), undefined);
  assert.equal(parseNumber('v2'), undefined);
  assert.equal(parseNumber(''), undefined);
});

test('table: dates in ISO, German and US order', () => {
  assert.equal(parseDate('2026-03-01'), '2026-03-01');
  assert.equal(parseDate('2026-03-01T10:00:00Z'), '2026-03-01');
  assert.equal(parseDate('01.03.2026'), '2026-03-01');
  assert.equal(parseDate('03/01/2026'), '2026-03-01');
  assert.equal(parseDate('25/12/2026'), '2026-12-25');
  assert.equal(parseDate('soon'), undefined);
});

test('table: reads CSV with quotes, other separators, JSON and Markdown tables', () => {
  assert.deepEqual(parseTable('﻿a,b\n"x, y","say ""hi"""\n'), {
    columns: ['a', 'b'],
    rows: [['x, y', 'say "hi"']],
  });
  assert.deepEqual(parseTable('a;b\n1;2\n').rows, [['1', '2']]);
  assert.deepEqual(parseTable('a\tb\n1\t2\n').rows, [['1', '2']]);
  assert.deepEqual(parseTable('| a | b |\n|---|---|\n| 1 | 2 |\n'), { columns: ['a', 'b'], rows: [['1', '2']] });
  assert.deepEqual(parseTable('{"items":[{"a":1,"b":{"c":2}}]}'), { columns: ['a', 'b.c'], rows: [['1', '2']] });
});

test('table: the columns pick the panel', () => {
  const kind = (csv: string) => draw(csv).split(' ')[0];
  assert.equal(kind('Source,Target,Count\nAds,Leads,3\n'), 'sankey');
  assert.equal(kind('Name,Manager\nMia,\nLeo,Mia\n'), 'orgchart');
  assert.equal(kind('Task,Start,End\nAPI,2026-01-05,2026-01-09\n'), 'gantt');
  assert.equal(kind('Status,Title\nTo Do,Login\nDone,Search\n'), 'kanban');
  assert.equal(kind('Feature,Effort,Impact\nSSO,5,8\nExport,2,3\n'), 'quadrant');
  assert.equal(kind('Date,Event\n2026-01-10,Kickoff\n'), 'timeline');
  assert.equal(kind('Product,Sales\nA,3\nB,4\n'), 'chart');
});

test('table: a chart sums per label and turns a repeating column into series', () => {
  assert.equal(
    draw('Product,Sales\nA,"$1,000"\nB,2k\nA,500\n', { title: 'Q1' }),
    'chart data "Q1" {\n  type: column\n\n  A: 1500\n  B: 2000\n}\n',
  );
  assert.equal(
    draw('Month,Region,Revenue\n2026-01-15,North,10\n2026-01-20,South,8\n2026-02-03,North,12\n'),
    'chart data "Data" {\n  type: line\n\n  axes: 2026-01, 2026-02\n  North: 10, 12\n  South: 8, 0\n}\n',
  );
});

test('table: a kanban keeps the status order and the ticket fields', () => {
  assert.equal(
    draw('Key,Summary,Status,Assignee,Priority\nW-1,"Fix: login, [v2]",In Progress,Ana,Highest\nW-2,Docs,To Do,,Low\n'),
    'kanban data "Data" {\n  To Do\n    Docs [ticket: W-2, priority: low]\n  In Progress\n    Fix: login, v2 [owner: Ana, ticket: W-1, priority: high]\n}\n',
  );
});

test('table: a gantt marks done, active and milestones and splits sections', () => {
  assert.equal(
    draw('Task,Phase,Start,Due,Status\nAPI,Build,06.01.2026,16.01.2026,Done\nBeta,Ship,02.02.2026,02.02.2026,\n'),
    'gantt data "Data" {\n  --- Build ---\n  t1 "API" [done]: 2026-01-06 to 2026-01-16\n  --- Ship ---\n  t2 "Beta" [milestone]: 2026-02-02\n}\n',
  );
});

test('table: --as and named columns override the guess; bad input throws', () => {
  assert.match(draw('Date,Commits\n2026-01-01,3\n', { as: 'calendar' }), /\{\n {2}type: heatmap\n/);
  assert.match(draw('A,B,N\nx,y,1\n', { columns: { source: 'B', target: 'A' } }), /^ {2}y,x,1$/m);
  assert.throws(() => fromTable('a\n'), /empty/);
  assert.throws(() => fromTable('a,b\n1,2\n', { as: 'pie' as never }), /pie/);
  assert.throws(() => fromTable('a,b\n1,2\n', { columns: { label: 'c' } }), /no column "c"/);
});
