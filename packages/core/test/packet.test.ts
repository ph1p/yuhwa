import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, parse, render, renderText, fromMermaid, setPartTone, writePanelDrag } from '../src/index.ts';
import { packetEditing } from '../src/plugins/packet.ts';
import { panelHandles } from '../src/core/edit/editing.ts';

const SRC = `packet tcp "TCP" {
  0..15: Source port
  16..31: Destination port
  +32: Sequence number
  106 [amber]: URG
  107: "Data [raw]"
}
`;

const messages = (src: string) => parse(src).diagnostics.map((d) => d.message);
const data = (src: string) => parse(src).panels[0].data as any;

test('packet: reads ranges, single bits and +N widths', () => {
  assert.deepEqual(messages(SRC), []);
  const p = data(SRC);
  assert.equal(p.bits, 32);
  assert.deepEqual(
    p.fields.map((x: any) => [x.id, x.start, x.end, x.tone]),
    [
      ['source-port', 0, 15, undefined],
      ['destination-port', 16, 31, undefined],
      ['sequence-number', 32, 63, undefined],
      ['urg', 106, 106, 'amber'],
      ['data-raw', 107, 107, undefined],
    ],
  );
  assert.equal(p.fields[4].label, 'Data [raw]');
});

test('packet: warns about overlaps, backward ranges, bad lines and bad bits', () => {
  assert.match(messages('packet p {\n  0..15: A\n  8..20: B\n}\n')[0], /overlap/);
  assert.match(messages('packet p {\n  9..3: A\n}\n')[0], /backwards/);
  assert.match(messages('packet p {\n  hello\n}\n')[0], /cannot read/);
  assert.match(messages('packet p {\n  0..99999999: A\n}\n')[0], /past the last bit/);
  assert.match(messages('packet p {\n  bits: 0\n  0: A\n}\n')[0], /bits: 0/);
  assert.match(messages('packet p {\n  +0: A\n}\n')[0], /at least one bit/);
});

test('packet: renders fields, wraps rows and fills gaps', () => {
  const r = render('packet p {\n  bits: 16\n  0..7: Head\n  12..23: Body\n}\n');
  assert.deepEqual(r.diagnostics, []);
  assert.match(r.svg, />Head</);
  // Body wraps: one cell on row 0 and one on row 1
  assert.equal(r.svg.match(/>Body</g)?.length, 2);
  // the gap 8-11 is a dashed cell
  assert.match(r.svg, /stroke-dasharray="3 3"/);
});

test('packet: header options', () => {
  const all = render('packet p {\n  bits: 8\n  numbers: all\n  0..7: A\n}\n').svg;
  for (let i = 0; i < 8; i++) {
    assert.match(all, new RegExp(`>${i}</text>`));
  }
  const none = render('packet p {\n  numbers: none\n  0..7: A\n}\n').svg;
  assert.doesNotMatch(none, />7<\/text>/);
  const desc = render('packet p {\n  bits: 8\n  order: descending\n  0..3: Low\n  4..7: High\n}\n').svg;
  const x = (s: string) => Number(desc.match(new RegExp(`x="([\\d.]+)"[^>]*><tspan[^>]*>${s}<`))![1]);
  assert.ok(x('Low') > x('High'), 'descending puts bit 0 on the right');
  const cyc = render('packet p {\n  colors: cycle\n  0..7: A\n  8..15: B\n}\n').svg;
  assert.ok(new Set(cyc.match(/fill="#[0-9a-f]{6}" stroke="#[0-9a-f]{6}"/g)).size >= 2);
});

test('packet: narrow fields turn their label on its side; long ones are cut', () => {
  const r = render('packet p {\n  0: SYN\n  1..2: A very long field name indeed\n}\n').svg;
  assert.match(r, /rotate\(-90[^)]*\)"><tspan[^>]*>SYN</);
  assert.match(r, /…</);
});

test('packet: parts and recolor', () => {
  assert.deepEqual(
    packetEditing.parts!(data(SRC)).map((p) => p.id),
    ['source-port', 'destination-port', 'sequence-number', 'urg', 'data-raw'],
  );
  assert.match(setPartTone(SRC, 'tcp', 'source-port', 'blue'), /0..15 \[blue\]: Source port/);
  assert.match(setPartTone(SRC, 'tcp', 'urg', null), /\n {2}106: URG\n/);
  assert.match(setPartTone(SRC, 'tcp', 'sequence-number', 'red'), /\+32 \[red\]: Sequence number/);
});

test('packet: empty and huge inputs do not throw', () => {
  assert.deepEqual(render('packet p {\n}\n').diagnostics, []);
  const r = render('packet p {\n  bits: 1\n  0..4000: Big\n}\n');
  assert.deepEqual(r.diagnostics, []);
  assert.ok(r.svg.length > 0);
});

test('packet: Mermaid converts and renders', () => {
  const r = fromMermaid(`packet-beta
title UDP Packet
+16: "Source Port"
+16: "Destination Port"
32-47: "Length"
48-63: "Checksum"
64-95: "Data (variable length)"
106: "[flag]"
`);
  assert.deepEqual(r.warnings, []);
  assert.match(r.source, /^packet udp-packet "UDP Packet" \{/);
  assert.match(r.source, /\+16: Source Port/);
  assert.match(r.source, /106: "\[flag\]"/);
  const out = render(r.source);
  assert.deepEqual(out.diagnostics, []);
  assert.equal((parse(r.source).panels[0].data as any).fields.length, 6);

  const front = fromMermaid('---\ntitle: "TCP Packet"\n---\npacket\n0-15: "Source Port"\nwhat\n');
  assert.match(front.source, /packet tcp-packet "TCP Packet"/);
  assert.equal(front.warnings.length, 1);
});

test('packet: repeated labels get numbered ids', () => {
  const p = data('packet p {\n  0..3: Flag\n  4..7: Flag\n  8: f1\n}\n');
  assert.deepEqual(
    p.fields.map((x: any) => x.id),
    ['flag', 'f2', 'f3'],
  );
});

const ed = (edit: Parameters<typeof editPart>[2], src = SRC) => editPart(src, 'tcp', edit);
const set = (id: string, key: string, value: string | null, src = SRC) => ed({ op: 'set', id, key, value }, src).source;
const clean = (src: string) => assert.deepEqual(messages(src), []);

test('packet: fields are parts with label, bits and moves', () => {
  const parts = packetEditing.parts!(data(SRC));
  assert.deepEqual(parts[2].values, { text: 'Sequence number', start: '32', end: '63', bits: '32' });
  assert.deepEqual(Object.keys(parts[0].fields!), ['text', 'start', 'end', 'bits']);
  assert.deepEqual(parts[0].actions, ['down', 'remove']);
  assert.deepEqual(parts[4].actions, ['up', 'remove']);
  assert.equal(packetEditing.adds, 'field');
});

test('packet: sets label, bits and color', () => {
  let r = ed({ op: 'set', id: 'source-port', key: 'text', value: 'Src' });
  assert.equal(r.source, SRC.replace('Source port', 'Src'));
  assert.equal(r.id, 'src');
  assert.match(set('urg', 'text', 'Flag [x]'), /106 \[amber\]: "Flag \[x\]"/);
  assert.match(set('urg', 'text', null), /\n {2}106 \[amber\]:\n/);
  assert.equal(set('urg', 'text', '"a'), SRC);
  clean(set('urg', 'text', null));
  // the +32 field after it moves along
  r = ed({ op: 'set', id: 'destination-port', key: 'end', value: '23' });
  assert.equal(r.source, SRC.replace('16..31', '16..23'));
  assert.equal(data(r.source).fields[2].start, 24);
  assert.equal(set('destination-port', 'bits', '8'), SRC.replace('16..31', '16..23'));
  assert.equal(set('destination-port', 'start', '20'), SRC.replace('16..31', '20..31'));
  assert.equal(set('destination-port', 'start', '10'), SRC, 'an overlap is refused');
  assert.equal(set('destination-port', 'end', '15'), SRC, 'a backwards range is refused');
  assert.equal(set('urg', 'end', '107'), SRC, 'running into the next field is refused');
  assert.equal(set('urg', 'end', '106'), SRC);
  assert.equal(set('urg', 'bits', '0'), SRC);
  assert.equal(set('urg', 'start', '100'), SRC.replace('106 [amber]', '100 [amber]'));
  // a +N field moved off its place gets a range
  assert.equal(set('sequence-number', 'start', '40'), SRC.replace('+32', '40..71'));
  assert.equal(set('sequence-number', 'bits', '16'), SRC.replace('+32', '+16'));
  assert.match(set('source-port', 'color', 'teal'), /0..15 \[teal\]: Source port/);
  assert.match(set('urg', 'color', null), /\n {2}106: URG\n/);
});

test('packet: up and down swap bits, remove keeps the next field in place', () => {
  const r = ed({ op: 'down', id: 'source-port' });
  assert.equal(
    r.source,
    SRC.replace('0..15: Source port\n  16..31: Destination port', '0..15: Destination port\n  16..31: Source port'),
  );
  assert.equal(r.id, 'source-port');
  assert.equal(ed({ op: 'up', id: 'destination-port' }).source, r.source);
  const src = 'packet tcp {\n  0..3: A\n  +12: B\n  20: C\n}\n';
  const up = ed({ op: 'up', id: 'c' }, src).source;
  assert.equal(up, 'packet tcp {\n  0..3: A\n  4: C\n  9..20: B\n}\n');
  clean(up);
  assert.equal(ed({ op: 'up', id: 'b' }, src).source, 'packet tcp {\n  +12: B\n  12..15: A\n  20: C\n}\n');
  assert.equal(ed({ op: 'remove', id: 'a' }, src).source, 'packet tcp {\n  4..15: B\n  20: C\n}\n');
  assert.equal(ed({ op: 'remove', id: 'c' }, src).source, 'packet tcp {\n  0..3: A\n  +12: B\n}\n');
  assert.equal(ed({ op: 'up', id: 'a' }, src).source, src);
});

test('packet: add with no part appends a field after the last bit', () => {
  const r = ed({ op: 'add' });
  assert.match(r.source, /107: "Data \[raw\]"\n {2}108..115: New field\n\}/);
  assert.equal(r.id, 'new-field');
  clean(r.source);
  const plus = editPart('packet p {\n  bits: 16\n  +12: A\n}\n', 'p', { op: 'add' });
  assert.equal(plus.source, 'packet p {\n  bits: 16\n  +12: A\n  +4: New field\n}\n');
  const again = editPart(plus.source, 'p', { op: 'add' }).source;
  assert.match(again, /\+8: New field 2/);
});

test('packet: dragging a field end resizes it in whole bits', () => {
  const src = 'packet p {\n  bits: 16\n  0..3: A\n  +4: B\n  12..15: C\n}\n';
  const d = parse(src);
  const laid = render(src).layout.panels[0];
  const h = panelHandles(laid).find((x) => x.part === 'a')!;
  assert.equal(h.axis, 'x');
  const bw = panelHandles(laid).find((x) => x.part === 'b')!.x - h.x;
  assert.ok(bw > 0);
  const bit = bw / 4;
  // two bits wider: B follows, and is stopped by C at most
  assert.deepEqual(h.editPosition!(d.panels[0].body, { x: bit * 2, y: 0 }), ['0..5: A', '+4: B', '12..15: C']);
  assert.deepEqual(h.editPosition!(d.panels[0].body, { x: bit * 9, y: 0 }), ['0..7: A', '+4: B', '12..15: C']);
  assert.deepEqual(h.editPosition!(d.panels[0].body, { x: -bit * 9, y: 0 }), ['0: A', '+4: B', '12..15: C']);
  assert.equal(h.editPosition!(d.panels[0].body, { x: bit * 0.2, y: 0 }), null);
  // the preview draws the field wider
  const wide = render(src + 'layout {\n  p a by ' + bit * 2 + '\n}\n');
  assert.ok(panelHandles(wide.layout.panels[0]).find((x) => x.part === 'a')!.x > h.x);
  const moved = { ...h, part: 'a' };
  const out = writePanelDrag(
    src + 'layout {\n  p a by ' + bit * 2 + '\n}\n',
    parse(src + 'layout {\n  p a by ' + bit * 2 + '\n}\n'),
    'p',
    moved,
  );
  assert.equal(out, 'packet p {\n  bits: 16\n  0..5: A\n  +4: B\n  12..15: C\n}\n');
});

test('packet: text form lists the rows of fields, in ASCII too', () => {
  const src = 'packet p {\n  0..15: Source port\n  16..31: Destination port\n  40..47: Flags\n}\n';
  assert.deepEqual(renderText(src).text.split('\n').filter(Boolean), [
    '│ 0-15 Source port │ 16-31 Destination port │',
    '│ 32-39 unused │ 40-47 Flags │',
  ]);
  const ascii = renderText(src, { ascii: true }).text;
  assert.match(ascii, /^[\x20-\x7e\n]*$/);
  assert.match(ascii, /\| 0-15 Source port \|/);
});
