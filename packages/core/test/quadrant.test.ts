import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, render, renderText, setPartTone, writePanelDrag } from '../src/index.ts';
import { editPart } from '../src/core/edit.ts';
import { use } from '../src/core/plugin.ts';
import { quadrantEditing, quadrant, quadrantKind } from '../src/plugins/quadrant.ts';
import { panelHandles } from '../src/core/edit/editing.ts';

use(quadrant);

const SRC = `quadrant prio "Priorities" {
  x-axis: Low effort, High effort
  y-axis: Low value, High value
  q1: Quick wins
  q2 [green]: Big bets
  q3: Fill-ins
  q4: Money pit
  Search [green] at 0.25 0.8
  Billing at 0.7 0.65
  Search at 0.1 0.1
}
`;

const data = (src: string) => parse(src).panels[0].data as any;

test('quadrant: parses axes, quadrants and points', () => {
  const d = parse(SRC);
  assert.deepEqual(d.diagnostics, []);
  const q = d.panels[0].data as any;
  assert.deepEqual(q.x, ['Low effort', 'High effort']);
  assert.deepEqual(q.y, ['Low value', 'High value']);
  assert.equal(q.q[1].text, 'Big bets');
  assert.equal(q.q[1].tone, 'green');
  assert.deepEqual(
    q.points.map((p: any) => [p.id, p.x, p.y]),
    [
      ['search', 0.25, 0.8],
      ['billing', 0.7, 0.65],
      ['p3', 0.1, 0.1],
    ],
  );
});

test('quadrant: percent scale and out-of-range warning', () => {
  const q = data('quadrant q {\n  A at 25 80\n  B at 70 65\n}\n');
  assert.deepEqual(
    q.points.map((p: any) => [p.x, p.y]),
    [
      [0.25, 0.8],
      [0.7, 0.65],
    ],
  );
  const d = parse('quadrant q {\n  A at 50 140\n  B at 20 30\n}\n');
  assert.ok(d.diagnostics.length > 0);
});

test('quadrant: parts and restyle', () => {
  const parts = quadrantEditing.parts!(data(SRC));
  assert.deepEqual(
    parts.map((p) => p.id),
    ['axes', 'q1', 'q2', 'q3', 'q4', 'search', 'billing', 'p3'],
  );
  let out = setPartTone(SRC, 'prio', 'billing', '#ff0000');
  assert.match(out, /Billing \[#ff0000\] at 0\.7 0\.65/);
  out = setPartTone(out, 'prio', 'q3', 'amber');
  assert.match(out, /q3 \[amber\]: Fill-ins/);
  out = setPartTone(out, 'prio', 'search', null);
  assert.match(out, /^ {2}Search at 0\.25 0\.8$/m);
  const noQ = 'quadrant q {\n  A at 0.2 0.2\n}\n';
  assert.match(setPartTone(noQ, 'q', 'q1', 'red'), /q1 \[red\]:/);
});

test('quadrant: renders end to end and drags points', () => {
  const r = render(SRC + 'layout {\n  prio search by 12 -8\n  prio size by 40 40\n}\n');
  assert.equal(r.diagnostics.filter((x) => x.severity === 'error').length, 0);
  assert.match(r.svg, /Quick wins/);
  assert.match(r.svg, /Billing/);
});

function dragPart(src: string, part: string, x: number, y: number): string {
  const { diagram, layout } = render(src);
  const panel = layout.panels[0];
  const handle = panelHandles(panel).find((h) => h.part === part)!;
  const parts = (((diagram.layout.panels ??= {})[panel.decl.id] ??= {}).parts ??= {});
  parts[part] = { x, y };
  return writePanelDrag(src, diagram, panel.decl.id, handle);
}

test('drag updates the existing point and removes only its old layout override', () => {
  const src =
    SRC.replace('  x-axis', '  // axes\n\n  x-axis').replace('0.1 0.1', '0.1 0.1 [red] // duplicate name') +
    'layout {\n  prio p3 by 12 -8\n  prio size by 40 40\n}\n';
  const edited = dragPart(src, 'p3', 10000, -10000);
  assert.equal(edited, src.replace('0.1 0.1', '1 1').replace('  prio p3 by 12 -8\n', ''));
});

test('point drags preserve the percent scale, and size drags still use layout', () => {
  const src = 'quadrant q {\n  A [red] at 20% 60%\n  B at 40 30\n}\n';
  assert.equal(dragPart(src, 'a', -10000, -10000), src.replace('20% 60%', '0% 100%'));
  assert.match(dragPart(src, 'size', 20, 20), /q size by 20 20/);
});

test('dropping the last large percentage at zero preserves other points', () => {
  const src = 'quadrant q {\n  A at 20 60\n  B at 0.5 1\n}\n';
  const after = data(dragPart(src, 'a', -10000, 10000));
  assert.deepEqual(
    after.points.map((p: { x: number; y: number }) => [p.x, p.y]),
    [
      [0, 0],
      [0.005, 0.01],
    ],
  );
});

test('moving a point on a resized plot reproduces the preview after reloading', () => {
  const preview = SRC + 'layout {\n  prio search by 32 -18\n  prio size by 90 30\n}\n';
  const position = (src: string) => panelHandles(render(src).layout.panels[0]).find((h) => h.part === 'search')!;
  const edited = dragPart(preview, 'search', 32, -18);
  const before = position(preview);
  const after = position(edited);
  assert.ok(Math.abs(before.x - after.x) < 0.01 && Math.abs(before.y - after.y) < 0.01);
  assert.doesNotMatch(edited, /prio:search/);
});

test('quadrant: recoloring finds the point line even after a "#" point', () => {
  const src = 'quadrant q {\n  #1 bug at 0.2 0.3\n  other at 0.5 0.5\n}\n';
  assert.equal(data(src).points.length, 2);
  assert.equal(
    setPartTone(src, 'q', 'other', 'red'),
    'quadrant q {\n  #1 bug at 0.2 0.3\n  other [red] at 0.5 0.5\n}\n',
  );
  assert.match(setPartTone(src, 'q', '1-bug', 'red'), /#1 bug \[red\] at 0\.2 0\.3\n {2}other at 0\.5/);
});

test('quadrant: label placement scales to thousands of points', () => {
  // the default plot size, so the labels pile up on each other
  const pts = Array.from(
    { length: 8000 },
    (_, i) => `P${i} at ${((i * 37) % 1000) / 1000} ${((i * 91) % 1000) / 1000}`,
  );
  const src = `quadrant q {\n${pts.join('\n')}\n}\n`;
  assert.deepEqual(render(src).diagnostics, []);
  // about 1.4s when every candidate checked every nearby label, about 150ms now;
  // the fastest of three runs keeps a busy machine (pnpm check) from failing it
  const ms = Math.min(
    ...[0, 1, 2].map(() => {
      const t = performance.now();
      render(src);
      return performance.now() - t;
    }),
  );
  assert.ok(ms < 700, `${Math.round(ms)}ms`);
});

const ed = (edit: Parameters<typeof editPart>[2], src = SRC) => editPart(src, 'prio', edit);
const set = (id: string, key: string, value: string | null, src = SRC) => ed({ op: 'set', id, key, value }, src).source;
const clean = (src: string) => assert.deepEqual(parse(src).diagnostics, []);

test('quadrant: parts carry fields, values and actions', () => {
  const parts = quadrantEditing.parts!(data(SRC));
  assert.deepEqual(parts[0].values, {
    'x-left': 'Low effort',
    'x-right': 'High effort',
    'y-bottom': 'Low value',
    'y-top': 'High value',
  });
  assert.deepEqual(parts[2].values, { text: 'Big bets' });
  const search = parts.find((p) => p.id === 'search')!;
  assert.deepEqual(search.values, { text: 'Search', x: '0.25', y: '0.8' });
  assert.deepEqual(search.actions, ['down', 'remove']);
  assert.deepEqual(parts.find((p) => p.id === 'p3')!.actions, ['up', 'remove']);
  assert.equal(quadrantEditing.adds, 'point');
  assert.ok(Object.keys(quadrantKind.options!).every((k) => quadrantKind.help![k]));
});

test('quadrant: edits the axis ends, adding and dropping the lines', () => {
  assert.match(set('axes', 'x-left', 'Easy'), /^ {2}x-axis: Easy, High effort$/m);
  assert.match(set('axes', 'y-top', null), /^ {2}y-axis: Low value$/m);
  const bare = 'quadrant prio {\n  A at 0.2 0.2\n}\n';
  const y = set('axes', 'y-top', 'Up', bare);
  assert.match(y, /^ {2}y-axis: , Up\n {2}A /m);
  clean(y);
  assert.deepEqual(data(y).y, ['', 'Up']);
  const x = set('axes', 'x-left', 'Left', y);
  assert.match(x, /^ {2}x-axis: Left\n {2}y-axis: , Up\n/m);
  assert.equal(set('axes', 'x-left', null, x), y);
  assert.equal(set('axes', 'x-left', 'a, b'), SRC, 'a comma is refused');
});

test('quadrant: edits quadrant labels', () => {
  assert.match(set('q2', 'text', 'Bets'), /q2 \[green\]: Bets\n/);
  assert.match(set('q2', 'text', null), /q2 \[green\]:\n/);
  assert.doesNotMatch(set('q1', 'text', ''), /q1/);
  const bare = 'quadrant prio {\n  x-axis: L, R\n  A at 0.2 0.2\n}\n';
  const out = set('q3', 'text', 'Later', bare);
  assert.match(out, /x-axis: L, R\n {2}q3: Later\n {2}A /);
  assert.equal(data(out).q[2].text, 'Later');
});

test('quadrant: renames, moves and places points', () => {
  const r = ed({ op: 'set', id: 'billing', key: 'text', value: 'Invoices' });
  assert.match(r.source, /^ {2}Invoices at 0\.7 0\.65$/m);
  assert.equal(r.id, 'invoices');
  assert.match(set('search', 'text', 'q1'), /^ {2}"q1" \[green\] at 0\.25 0\.8$/m);
  assert.equal(set('search', 'text', 'a [b]'), SRC);
  const risks = 'quadrant prio {\n  "Data loss" [red] at 0.2 0.9\n}\n';
  assert.match(set('data-loss', 'text', 'Loss', risks), /"Loss" \[red\] at 0\.2 0\.9/);
  assert.match(set('billing', 'x', '0.1'), /Billing at 0\.1 0\.65/);
  assert.match(set('billing', 'y', '1'), /Billing at 0\.7 1/);
  assert.equal(set('billing', 'y', '1.5'), SRC);
  const pct = 'quadrant prio {\n  A at 20 60\n  B at 40% 30%\n}\n';
  assert.match(set('b', 'x', '0.5', pct), /B at 50% 30%/);
});

test('quadrant: points move up and down, go and come', () => {
  const down = ed({ op: 'down', id: 'search' });
  assert.match(down.source, /Billing at 0\.7 0\.65\n {2}Search \[green\] at 0\.25 0\.8\n/);
  assert.equal(down.id, 'search');
  assert.equal(ed({ op: 'up', id: 'search' }).source, SRC);
  const gone = ed({ op: 'remove', id: 'billing' }).source;
  assert.doesNotMatch(gone, /Billing/);
  clean(gone);
  const add = ed({ op: 'add' });
  assert.match(add.source, /Search at 0\.1 0\.1\n {2}New point at 0\.5 0\.5\n\}/);
  assert.equal(add.id, 'new-point');
  assert.match(ed({ op: 'add' }, add.source).source, /New point 2 at 0\.5 0\.5/);
  assert.match(ed({ op: 'add' }, 'quadrant prio {\n  A at 20 60\n}\n').source, /New point at 50 50/);
  assert.match(set('q1', 'color', 'red'), /q1 \[red\]: Quick wins/);
});

test('quadrant: labels: hide keeps the names as tooltips', () => {
  const svg = render(SRC.replace('"Priorities" {', '"Priorities" {\n  labels: hide')).svg;
  assert.match(svg, /<title>Billing<\/title>/);
  assert.doesNotMatch(svg, /<text[^>]*>[^<]*Billing/);
  assert.deepEqual(render(SRC.replace('"Priorities" {', '"Priorities" {\n  labels: hide')).diagnostics, []);
});

test('quadrant: a third axis label warns instead of vanishing', () => {
  const diagram = parse('quadrant q {\n  x-axis: Low -> Mid -> High\n  y-axis: Low, High\n  A at 0.2 0.3\n}\n');
  const warnings = diagram.diagnostics.map((diagnostic) => diagnostic.message);
  assert.equal(warnings.length, 1, warnings.join('\n'));
  assert.match(warnings[0], /x-axis takes two labels.*"High" is ignored/);
});

test('quadrant: text form lists each quadrant with a name or points', () => {
  const source =
    'quadrant q {\n  x-axis: Low, High\n  y-axis: Cheap, Dear\n  q1: Win\n  q2: Bet\n  Search at 0.25 0.8\n  Billing at 0.7 0.65\n}';
  assert.deepEqual(renderText(source).text.trimEnd().split('\n'), [
    'x: Low → High',
    'y: Cheap → Dear',
    'q2 top left — Bet',
    '  Search (0.25, 0.8)',
    'q1 top right — Win',
    '  Billing (0.7, 0.65)',
  ]);
  assert.match(renderText(source, { ascii: true }).text, /^[\x20-\x7e\n]*$/);
});
