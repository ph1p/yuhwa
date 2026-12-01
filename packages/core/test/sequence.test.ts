import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, render, setPartTone } from '../src/index.ts';

const data = (src: string) => parse(src).panels[0].data as any;

test('sequence: an id never ends in "-", so a-->b without spaces is a dashed reply', () => {
  const d = parse('sequence s {\n  a-->b: hi\n  a-b->c: ok\n}\n');
  assert.deepEqual(d.diagnostics, []);
  const s = d.panels[0].data as any;
  assert.deepEqual(
    s.parts.map((p: any) => p.id),
    ['a', 'b', 'a-b', 'c'],
  );
  assert.deepEqual(
    s.steps.map((st: any) => [st.from, st.line, st.to]),
    [
      ['a', 'dashed', 'b'],
      ['a-b', 'solid', 'c'],
    ],
  );
  // a dash too many is not quietly folded into an id
  assert.match(render('sequence s {\n  a--->b\n}\n').diagnostics[0]?.message ?? '', /cannot read/);
});

test('sequence: long notes are measured on the left too and never start below 0', () => {
  const long = 'a fairly long note that is much wider than the participant box';
  const src = `sequence s {\n  a -> b: hi\n  note a: ${long}\n  note a, b: ${long} ${long}\n}\n`;
  const r = render(src);
  assert.deepEqual(r.diagnostics, []);
  const p = r.layout.panels[0];
  const svg = r.svg.slice(r.svg.indexOf('data-panel="s"'));
  const notes = [...svg.matchAll(/<rect x="(-?[\d.]+)" y="[^"]*" width="([\d.]+)" height="[^"]*" rx="4"/g)].map(
    (m) => ({
      x: +m[1],
      w: +m[2],
    }),
  );
  assert.equal(notes.length, 2);
  for (const n of notes) {
    assert.ok(n.x >= p.box.x - 0.01, `note at ${n.x} starts left of the panel at ${p.box.x}`);
    assert.ok(n.x + n.w <= p.box.x + p.box.w + 0.01, 'note sticks out on the right');
  }
  // a note over several participants starts 20px left of the first lifeline
  const life = [...svg.matchAll(/<path d="M(-?[\d.]+),[^"]*V/g)].map((m) => +m[1]);
  assert.ok(Math.abs(notes[1].x - (life[0] - 20)) < 0.01);
  // the handle sits where render draws the note
  const handles = p.handles.filter((h) => h.part.startsWith('note'));
  assert.deepEqual(
    handles.map((h) => Math.round(h.x + 9)),
    notes.map((n) => Math.round(n.x)),
  );
});

test('sequence: a participant named like a row does not shadow that row', () => {
  const src = 'sequence s {\n  participant m1\n  m1 -> b: hi\n  note b: x\n}\n';
  // the first lifeline has no handle; m1 here is the message row
  assert.deepEqual(
    render(src)
      .layout.panels[0].handles.map((h) => h.part)
      .sort(),
    ['b', 'm1', 'note1'],
  );
  assert.equal(data(src).parts[0].key, 'p-m1');
  // m1 is the message, p-m1 the participant
  assert.match(setPartTone(src, 's', 'm1', 'red'), /\n {2}participant m1\n {2}m1 -> b: hi \[red\]\n/);
  assert.match(setPartTone(src, 's', 'p-m1', 'red'), /participant m1 \[red\]\n {2}m1 -> b: hi\n/);
  // row offsets in saved layouts still reach the rows when nothing collides
  const plain = 'sequence s {\n  a -> b: hi\n  b -> a: ok\n}\n';
  const h = (s: string) => render(s).layout.panels[0].box.h;
  assert.equal(h(plain + 'layout {\n  s:m2 30\n}\n'), h(plain) + 30);
  assert.equal(h(src + 'layout {\n  s:m1 30\n}\n'), h(src) + 30);
  const w = (s: string) => render(s).layout.panels[0].box.w;
  assert.equal(w(src + 'layout {\n  s:b 40\n}\n'), w(src) + 40);
});

test('sequence: a participant list takes labels and props per item', () => {
  const src = 'sequence s {\n  participant u "User" [blue], api "Billing API", db\n  u -> api: pay\n}\n';
  const d = parse(src);
  assert.deepEqual(d.diagnostics, []);
  const svg = render(src).svg;
  assert.match(svg, /Billing API/);
  assert.match(svg, />User</);
});
