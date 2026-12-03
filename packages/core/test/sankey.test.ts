import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, render, setPartTone } from '../src/index.ts';
import { fromMermaid } from '../src/convert/mermaid.ts';
import { use } from '../src/core/plugin.ts';
import { sankey, sankeyKind, csvFields } from '../src/plugins/sankey.ts';

use(sankey);

const SRC = `sankey energy "Energy" [unit: " TWh"] {
  Coal -> Electricity: 40
  Gas -> Electricity: 25
  Gas -> Heat: 18
  Electricity -> Homes: 30
  Electricity -> Industry: 27
  Heat -> Homes: 18
  Electricity [amber]
}
`;

const data = (src: string) => parse(src).panels[0].data as any;
const errors = (src: string) => render(src).diagnostics.filter((x) => x.severity === 'error');

test('sankey: flows make nodes and links', () => {
  const d = parse(SRC);
  assert.deepEqual(d.diagnostics, []);
  const s = d.panels[0].data as any;
  assert.deepEqual(
    s.nodes.map((n: any) => n.name),
    ['Coal', 'Electricity', 'Gas', 'Heat', 'Homes', 'Industry'],
  );
  assert.equal(s.links.length, 6);
  assert.deepEqual(s.links[0], { s: 0, t: 1, value: 40, tone: undefined });
  assert.equal(s.nodes[1].tone, 'amber');
});

test('sankey: CSV rows as in Mermaid, with quotes and escaped quotes', () => {
  assert.deepEqual(csvFields('a,"b, c",3'), ['a', 'b, c', '3']);
  assert.deepEqual(csvFields('"say ""hi""",x,1.5'), ['say "hi"', 'x', '1.5']);
  const s = data('sankey s {\n  Solar,Grid,12\n  "Wind, offshore",Grid,8.5\n}\n');
  assert.deepEqual(
    s.links.map((l: any) => [s.nodes[l.s].name, s.nodes[l.t].name, l.value]),
    [
      ['Solar', 'Grid', 12],
      ['Wind, offshore', 'Grid', 8.5],
    ],
  );
});

test('sankey: repeated flows merge, a colour at the end tints the link', () => {
  const s = data('sankey s {\n  A -> B: 2\n  A -> B: 3 [red]\n}\n');
  assert.equal(s.links.length, 1);
  assert.equal(s.links[0].value, 5);
  assert.equal(s.links[0].tone, 'red');
});

test('sankey: loops, bad values and bad lines warn and are skipped', () => {
  const d = parse('sankey s {\n  A -> B: 1\n  B -> A: 1\n  A -> A: 2\n  A -> C: 0\n  A,B\n  A -> [x\n}\n');
  const msgs = d.diagnostics.map((x) => x.message);
  assert.equal(msgs.filter((m) => /loop/.test(m)).length, 2);
  assert.ok(msgs.some((m) => /value/.test(m)));
  assert.ok(msgs.some((m) => /source,target,value/.test(m)));
  assert.ok(msgs.some((m) => /cannot read/.test(m)));
  assert.equal((d.panels[0].data as any).links.length, 1);
});

test('sankey: renders ribbons, nodes and totals', () => {
  const r = render(SRC);
  assert.deepEqual(errors(SRC), []);
  assert.match(r.svg, /^<svg/);
  // one ribbon per link, one bar per node
  assert.equal((r.svg.match(/<title>[^<]*→/g) ?? []).length, 6);
  assert.match(r.svg, /Electricity/);
  assert.match(r.svg, / 65 TWh</);
  assert.doesNotMatch(r.svg, /NaN|undefined/);
});

test('sankey: link modes, alignments and hidden values all render', () => {
  for (const links of ['source', 'target', 'gradient']) {
    for (const align of ['justify', 'left', 'right', 'center']) {
      const src = SRC.replace('[unit: " TWh"]', `[links: ${links}, align: ${align}, values: hide]`);
      const r = render(src);
      assert.deepEqual(r.diagnostics, [], `${links} ${align}`);
      assert.doesNotMatch(r.svg, /NaN/);
      assert.doesNotMatch(r.svg, /TWh/);
    }
  }
  assert.match(render(SRC.replace('[unit', '[links: gradient, unit')).svg, /<linearGradient id="[^"]*-sk-/);
  const one = SRC.replace('[unit', '[link-color: #123456, unit');
  assert.deepEqual(render(one).diagnostics, []);
  assert.equal((render(one).svg.match(/<path[^>]*fill="#123456"/g) ?? []).length, 6);
});

test('sankey: an empty panel renders nothing and does not fail', () => {
  const r = render('sankey s "Empty" {\n}\n');
  assert.deepEqual(r.diagnostics, []);
  assert.doesNotMatch(r.svg, /NaN/);
});

test('sankey: parts and restyle', () => {
  const s = data(SRC);
  const parts = sankeyKind.parts!(s);
  assert.deepEqual(
    parts.map((p) => p.id),
    ['coal', 'electricity', 'gas', 'heat', 'homes', 'industry'],
  );
  let out = setPartTone(SRC, 'energy', 'electricity', 'red');
  assert.match(out, /\n {2}Electricity \[red\]\n/);
  out = setPartTone(out, 'energy', 'coal', 'teal');
  assert.match(out, /\n {2}Coal \[teal\]\n\}/);
  out = setPartTone(out, 'energy', 'electricity', null);
  assert.match(out, /\n {2}Electricity\n/);
});

test('sankey: the size handle grows the panel', () => {
  const a = render(SRC);
  const b = render(SRC + 'layout {\n  energy:size 80 60\n}\n');
  const box = (r: typeof a) => r.layout.panels[0].box;
  assert.ok(box(b).w > box(a).w);
  assert.ok(box(b).h > box(a).h);
  assert.ok(a.layout.panels[0].handles.some((h) => h.part === 'size'));
});

test('sankey: Mermaid conversion round trip', () => {
  const m = `---
title: Energy flows
---
sankey-beta

%% source,target,value
Agricultural 'waste',Bio-conversion,124.729
Bio-conversion,Liquid,0.597
"Bio, conversion",Losses,26.862
Bio-conversion,"Solid ""fuel""",280.322
`;
  const r = fromMermaid(m);
  assert.deepEqual(r.warnings, []);
  assert.match(r.source, /^sankey energy-flows "Energy flows" \[links: gradient\] \{/);
  assert.match(r.source, /Agricultural 'waste' -> Bio-conversion: 124\.729/);
  assert.match(r.source, /"Bio, conversion" -> Losses: 26\.862/);
  const d = render(r.source);
  assert.deepEqual(d.diagnostics, []);
  const s = parse(r.source).panels[0].data as any;
  assert.match(r.source, /Bio-conversion -> "Solid \\"fuel\\"": 280\.322/);
  assert.ok(s.nodes.some((n: any) => n.name === 'Solid "fuel"'));
  assert.equal(s.links.length, 4);
});

test('sankey: Mermaid lines that are not rows warn', () => {
  const r = fromMermaid('sankey\nA,B,1\nA,B\nnot a row\n');
  assert.equal(r.warnings.length, 2);
  assert.deepEqual(render(r.source).diagnostics, []);
});

test('sankey: Mermaid rows split like the panel, a quote mid-field stays', () => {
  const r = fromMermaid('sankey-beta\n6" pipe,Out,2\n');
  assert.deepEqual(r.warnings, []);
  const s = parse(r.source).panels[0].data as any;
  assert.deepEqual(
    s.nodes.map((n: any) => n.name),
    ['6" pipe', 'Out'],
  );
});

test('sankey: a node name with quotes reads back after an edit writes it', () => {
  const src = 'sankey s {\n  "say \\"hi\\"" -> B: 3\n}\n';
  const s = data(src);
  assert.equal(s.nodes[0].name, 'say "hi"');
  const out = setPartTone(src, 's', s.nodes[0].id, 'red');
  assert.ok(out.includes('"say \\"hi\\"" [red]'), out);
  const back = parse(out);
  assert.deepEqual(back.diagnostics, []);
  const t = back.panels[0].data as any;
  assert.deepEqual(
    t.nodes.map((n: any) => [n.name, n.tone]),
    [
      ['say "hi"', 'red'],
      ['B', undefined],
    ],
  );
  // a second edit finds the quoted name on its own line
  const again = setPartTone(out, 's', t.nodes[0].id, 'blue');
  assert.ok(again.includes('"say \\"hi\\"" [blue]'), again);
});

test('sankey: a currency unit goes in front of values', () => {
  const svg = render('sankey s [unit: "$"] {\n  A -> B: 3.5\n}\n').svg;
  assert.ok(svg.includes('$3.5'), 'currency in front');
  assert.ok(!svg.includes('3.5$'));
});
