import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, render, fromMermaid, setPartTone } from '../src/index.ts';
import { packetKind } from '../src/plugins/packet.ts';

const SRC = `packet tcp "TCP" {
  0-15: Source port
  16-31: Destination port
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
  assert.match(messages('packet p {\n  0-15: A\n  8-20: B\n}\n')[0], /overlap/);
  assert.match(messages('packet p {\n  9-3: A\n}\n')[0], /backwards/);
  assert.match(messages('packet p {\n  hello\n}\n')[0], /cannot read/);
  assert.match(messages('packet p {\n  0-99999999: A\n}\n')[0], /past the last bit/);
  assert.match(messages('packet p [bits: 0] {\n  0: A\n}\n')[0], /bits: 0/);
  assert.match(messages('packet p {\n  +0: A\n}\n')[0], /at least one bit/);
});

test('packet: renders fields, wraps rows and fills gaps', () => {
  const r = render('packet p [bits: 16] {\n  0-7: Head\n  12-23: Body\n}\n');
  assert.deepEqual(r.diagnostics, []);
  assert.match(r.svg, />Head</);
  // Body wraps: one cell on row 0 and one on row 1
  assert.equal(r.svg.match(/>Body</g)?.length, 2);
  // the gap 8-11 is a dashed cell
  assert.match(r.svg, /stroke-dasharray="3 3"/);
});

test('packet: header options', () => {
  const all = render('packet p [bits: 8, numbers: all] {\n  0-7: A\n}\n').svg;
  for (let i = 0; i < 8; i++) {
    assert.match(all, new RegExp(`>${i}</text>`));
  }
  const none = render('packet p [numbers: none] {\n  0-7: A\n}\n').svg;
  assert.doesNotMatch(none, />7<\/text>/);
  const desc = render('packet p [bits: 8, order: descending] {\n  0-3: Low\n  4-7: High\n}\n').svg;
  const x = (s: string) => Number(desc.match(new RegExp(`x="([\\d.]+)"[^>]*><tspan[^>]*>${s}<`))![1]);
  assert.ok(x('Low') > x('High'), 'descending puts bit 0 on the right');
  const cyc = render('packet p [colors: cycle] {\n  0-7: A\n  8-15: B\n}\n').svg;
  assert.ok(new Set(cyc.match(/fill="#[0-9a-f]{6}" stroke="#[0-9a-f]{6}"/g)).size >= 2);
});

test('packet: narrow fields turn their label on its side; long ones are cut', () => {
  const r = render('packet p {\n  0: SYN\n  1-2: A very long field name indeed\n}\n').svg;
  assert.match(r, /rotate\(-90[^)]*\)"><tspan[^>]*>SYN</);
  assert.match(r, /…</);
});

test('packet: parts and recolour', () => {
  assert.deepEqual(
    packetKind.parts!(data(SRC)).map((p) => p.id),
    ['source-port', 'destination-port', 'sequence-number', 'urg', 'data-raw'],
  );
  assert.match(setPartTone(SRC, 'tcp', 'source-port', 'blue'), /0-15 \[blue\]: Source port/);
  assert.match(setPartTone(SRC, 'tcp', 'urg', null), /\n {2}106: URG\n/);
  assert.match(setPartTone(SRC, 'tcp', 'sequence-number', 'red'), /\+32 \[red\]: Sequence number/);
});

test('packet: empty and huge inputs do not throw', () => {
  assert.deepEqual(render('packet p {\n}\n').diagnostics, []);
  const r = render('packet p [bits: 1] {\n  0-4000: Big\n}\n');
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
  const p = data('packet p {\n  0-3: Flag\n  4-7: Flag\n  8: f1\n}\n');
  assert.deepEqual(
    p.fields.map((x: any) => x.id),
    ['flag', 'f2', 'f3'],
  );
});
