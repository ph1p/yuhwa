import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, parse, render, setPartTone, writePanelDrag } from '../src/index.ts';
import { use } from '../src/core/plugin.ts';
import { timingEditing, timing, timingKind } from '../src/plugins/timing.ts';
import { panelHandles } from '../src/core/edit/editing.ts';

use(timing);

const data = (src: string) => parse(src).panels[0].data as any;
const warnings = (src: string) => parse(src).diagnostics.map((d) => d.message);

const SRC = `timing spi "SPI write" {
  step: 1
  clk: p.......
  cs [red]: 10.....1
  mosi: x.==.=x. | A0, A1, CRC
  miso: z.......
  ---
  ready: 0...1...
  marker 3: start
}
`;

test('timing: reads lanes, separators and markers', () => {
  const t = data(SRC);
  assert.deepEqual(
    t.lanes.map((l: any) => [l.id, l.name, l.tone, l.wave.length]),
    [
      ['clk', 'clk', undefined, 8],
      ['cs', 'cs', 'red', 8],
      ['mosi', 'mosi', undefined, 8],
      ['miso', 'miso', undefined, 8],
      ['ready', 'ready', undefined, 8],
    ],
  );
  assert.deepEqual([t.lanes.map((l: any) => l.seps), t.seps], [[0, 0, 0, 0, 1], 0]);
  assert.deepEqual(t.markers, [{ id: 'm1', at: 3, label: 'start', tone: undefined, line: 6 }]);
  assert.equal(t.steps, 8);
  assert.equal(t.step, 1);
  assert.equal(t.ticks, true);
  assert.deepEqual(warnings(SRC), []);
});

test('timing: waves become pieces', () => {
  const t = data(SRC);
  const shape = (id: string) =>
    t.lanes.find((l: any) => l.id === id).pieces.map((p: any) => `${p.kind}:${p.from}-${p.to}`);
  // a clock is two half-step pieces per period
  assert.deepEqual(shape('clk').slice(0, 4), ['hi:0-0.5', 'lo:0.5-1', 'hi:1-1.5', 'lo:1.5-2']);
  assert.equal(shape('clk').length, 16);
  assert.deepEqual(shape('cs'), ['hi:0-1', 'lo:1-7', 'hi:7-8']);
  assert.deepEqual(shape('mosi'), ['x:0-2', 'data:2-3', 'data:3-5', 'data:5-6', 'x:6-8']);
  assert.deepEqual(shape('miso'), ['z:0-8']);
  assert.deepEqual(shape('ready'), ['lo:0-4', 'hi:4-8']);
});

test('timing: data labels go to bus segments in order, digits pick tones', () => {
  const t = data(`timing t {
  bus: =.3.4| | A, "B, C", D
}
`);
  const bus = t.lanes[0];
  assert.deepEqual(
    bus.pieces.map((p: any) => [p.label, p.tone]),
    [
      ['A', undefined],
      ['B, C', 'amber'],
      ['D', 'green'],
    ],
  );
  assert.deepEqual(bus.gaps, [5]);
  assert.equal(bus.pieces[2].to, 6);
});

test('timing: arrows, sharp edges and leading dots', () => {
  const t = data(`timing t {
  clk: P..
  sig: ..h.l
}
`);
  assert.deepEqual(
    t.lanes[0].pieces.filter((p: any) => p.arrow).map((p: any) => p.from),
    [0, 1, 2],
  );
  const sig = t.lanes[1].pieces;
  assert.equal(sig[0].kind, 'x');
  assert.equal(sig[1].sharp, true);
  assert.equal(sig[2].kind, 'lo');
});

test('timing: warnings', () => {
  const w = warnings(`timing t {
  step: -2
  a: 01q?.
  b: =.=. | one, two, three
  marker 20: late
  what is this
}
`);
  assert.ok(w.some((m) => /unknown wave characters "q", "\?" in a/.test(m)));
  assert.ok(w.some((m) => /3 labels for 2 data segments in b/.test(m)));
  assert.ok(w.some((m) => /marker 20 is past the last step \(5\)/.test(m)));
  assert.ok(w.some((m) => /cannot read "what is this"/.test(m)));
  assert.ok(w.some((m) => /"step: -2" must be a number/.test(m)));
});

test('timing: renders waves, hatching, gaps, labels and markers', () => {
  const svg = render(`timing t {
  clk: P...
  bus: x=.|2 | A0, B1
  z: z...
  ---
  marker 2: go
}
`).svg;
  assert.match(svg, /<pattern id="[^"]*-timing-hatch"/);
  assert.match(svg, /fill="url\(#[^"]*-timing-hatch\)"/);
  assert.match(svg, />A0<\/text>/);
  assert.match(svg, />B1<\/text>/);
  assert.match(svg, />go<\/text>/);
  assert.match(svg, /stroke-dasharray="4 3"/);
  assert.match(svg, />clk<\/text>/);
  // tick numbers 0-4
  assert.match(svg, />4<\/text>/);
  const hidden = render(`timing t {
  ticks: hide
  a: 01
}
`).svg;
  assert.doesNotMatch(hidden, />2<\/text>/);
});

test('timing: the size handle widens the steps', () => {
  const src = `timing t {
  a: 0101
}
`;
  const w = (s: string) => Number(render(s).svg.match(/viewBox="[\d.-]+ [\d.-]+ ([\d.]+)/)![1]);
  const grown = `${src}layout {
  t size by 80 40
}
`;
  assert.ok(w(grown) >= w(src) + 79);
});

test('timing: parts list lanes and markers', () => {
  const parts = timingEditing.parts!(data(SRC));
  assert.deepEqual(
    parts.map((p) => [p.id, p.kind]),
    [
      ['clk', 'lane'],
      ['cs', 'lane'],
      ['mosi', 'lane'],
      ['miso', 'lane'],
      ['ready', 'lane'],
      ['m1', 'marker'],
    ],
  );
  const mosi = parts.find((p) => p.id === 'mosi')!;
  assert.deepEqual(mosi.values, { text: 'mosi', wave: 'x.==.=x.', data: 'A0, A1, CRC' });
  assert.deepEqual(mosi.actions, ['up', 'down', 'remove']);
  assert.deepEqual(parts[0].actions, ['down', 'remove']);
  assert.deepEqual(parts[4].actions, ['up', 'remove']);
  assert.equal(parts.find((p) => p.id === 'cs')!.tone, 'red');
});

test('timing: editPart sets fields with read-back', () => {
  const set = (id: string, key: string, value: string | null) => editPart(SRC, 'spi', { op: 'set', id, key, value });
  let r = set('mosi', 'wave', 'x.===.x.');
  assert.match(r.source, /mosi: x\.===\.x\. \| A0, A1, CRC/);
  r = set('mosi', 'data', 'D0, D1');
  assert.match(r.source, /mosi: x\.==\.=x\. \| D0, D1\n/);
  r = set('cs', 'text', 'chip select');
  assert.match(r.source, /chip select \[red\]: 10\.\.\.\.\.1/);
  assert.equal(r.id, 'chip-select');
  r = set('cs', 'text', 'a: b');
  assert.match(r.source, /"a: b" \[red\]: 10/);
  // refused: a wave with unknown characters, or with blanks
  assert.equal(set('clk', 'wave', 'p?p').source, SRC);
  assert.equal(set('clk', 'wave', 'p p').source, SRC);
  assert.equal(set('clk', 'nope', 'x').source, SRC);
  r = set('m1', 'text', 'go');
  assert.match(r.source, /marker 3: go/);
  r = set('m1', 'at', '5');
  assert.match(r.source, /marker 5: start/);
  assert.equal(set('m1', 'at', 'soon').source, SRC);
  assert.match(setPartTone(SRC, 'spi', 'clk', 'teal'), /clk \[teal\]: p\.{7}/);
  assert.match(setPartTone(SRC, 'spi', 'cs', null), /\n {2}cs: 10/);
});

test('timing: editPart moves, removes and adds lanes', () => {
  let r = editPart(SRC, 'spi', { op: 'down', id: 'clk' });
  assert.match(r.source, /cs \[red\]: 10\.\.\.\.\.1\n {2}clk: p/);
  assert.equal(r.id, 'clk');
  r = editPart(SRC, 'spi', { op: 'up', id: 'clk' });
  assert.equal(r.source, SRC);
  r = editPart(SRC, 'spi', { op: 'remove', id: 'miso' });
  assert.doesNotMatch(r.source, /miso/);
  r = editPart(SRC, 'spi', { op: 'remove', id: 'm1' });
  assert.doesNotMatch(r.source, /marker/);
  r = editPart(SRC, 'spi', { op: 'add' });
  assert.match(r.source, /ready: 0\.\.\.1\.\.\.\n {2}lane: 0\.{7}\n/);
  assert.equal(r.id, 'lane');
  r = editPart(r.source, 'spi', { op: 'add' });
  assert.match(r.source, /\n {2}lane 2: 0\.{7}\n/);
});

test('timing: a marker drags sideways to another step', () => {
  const d = parse(SRC);
  const panel = render(SRC).layout.panels[0];
  const h = panelHandles(panel).find((x) => x.part === 'm1')!;
  assert.equal(h.axis, 'x');
  const size = panelHandles(panel).find((x) => x.part === 'size')!;
  const stepW = (size.x - h.x) / 5;
  const body = d.panels[0].body;
  assert.equal(h.editPosition!(body, { x: stepW * 2.2, y: 0 })![6], 'marker 5: start');
  assert.equal(h.editPosition!(body, { x: -stepW * 9, y: 0 })![6], 'marker 0: start');
  assert.equal(h.editPosition!(body, { x: stepW * 30, y: 0 })![6], 'marker 8: start');
  assert.equal(h.editPosition!(body, { x: stepW * 0.3, y: 0 }), null);
  // the preview draws the marker at the snapped step
  const moved = render(SRC + 'layout {\n  spi m1 by ' + stepW * 2 + '\n}\n');
  assert.notEqual(moved.svg, render(SRC).svg);
  const out = writePanelDrag(
    SRC + 'layout {\n  spi m1 by ' + stepW * 2 + '\n}\n',
    parse(SRC + 'layout {\n  spi m1 by ' + stepW * 2 + '\n}\n'),
    'spi',
    h,
  );
  assert.equal(out, SRC.replace('marker 3', 'marker 5'));
});

test('timing: a lane drags up or down past the others, gaps stay', () => {
  const d = parse(SRC);
  const panel = render(SRC).layout.panels[0];
  const clk = panelHandles(panel).find((x) => x.part === 'clk')!;
  const cs = panelHandles(panel).find((x) => x.part === 'cs')!;
  assert.equal(clk.axis, 'y');
  const pitch = cs.y - clk.y;
  const body = d.panels[0].body;
  const names = (b: string[] | null) => b!.map((l) => l.split(/[\s:[]/)[0]);
  assert.deepEqual(names(clk.editPosition!(body, { x: pitch * 2.1, y: 0 })), [
    'cs',
    'mosi',
    'clk',
    'miso',
    '---',
    'ready',
    'marker',
  ]);
  assert.deepEqual(names(clk.editPosition!(body, { x: pitch * 20, y: 0 })), [
    'cs',
    'mosi',
    'miso',
    'ready',
    '---',
    'clk',
    'marker',
  ]);
  assert.equal(clk.editPosition!(body, { x: pitch * 0.3, y: 0 }), null);
});

test('timing: text output lists the waves', () => {
  const lines = timingKind.text!(data(SRC), { ascii: true });
  assert.deepEqual(lines, [
    'clk    p.......',
    'cs     10.....1',
    'mosi   x.==.=x.  A0, A1, CRC',
    'miso   z.......',
    '---',
    'ready  0...1...',
    '          ^ start',
  ]);
});
