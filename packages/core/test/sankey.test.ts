import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, parse, render, renderText, setPartTone } from '../src/index.ts';
import { fromMermaid } from '../src/convert/mermaid.ts';
import { use } from '../src/core/plugin.ts';
import { sankeyEditing, sankey, csvFields } from '../src/plugins/sankey.ts';
import { panelHandles } from '../src/core/edit/editing.ts';

use(sankey);

const SRC = `sankey energy "Energy" {
  unit: " TWh"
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
  assert.deepEqual(s.links[0], { s: 0, t: 1, value: 40, tone: undefined, lines: [0] });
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

test('sankey: repeated flows merge, a color at the end tints the link', () => {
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
      const src = SRC.replace('  unit: " TWh"', `  links: ${links}\n  align: ${align}\n  values: hide`);
      const r = render(src);
      assert.deepEqual(r.diagnostics, [], `${links} ${align}`);
      assert.doesNotMatch(r.svg, /NaN/);
      assert.doesNotMatch(r.svg, /TWh/);
    }
  }
  assert.match(render(SRC.replace('  unit', '  links: gradient\n  unit')).svg, /<linearGradient id="[^"]*-sk-/);
  const one = SRC.replace('  unit', '  link-color: #123456\n  unit');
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
  const parts = sankeyEditing.parts!(s);
  assert.deepEqual(
    parts.filter((p) => p.kind === 'node').map((p) => p.id),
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
  const b = render(SRC + 'layout {\n  energy size by 80 60\n}\n');
  const box = (r: typeof a) => r.layout.panels[0].box;
  assert.ok(box(b).w > box(a).w);
  assert.ok(box(b).h > box(a).h);
  assert.ok(panelHandles(a.layout.panels[0]).some((h) => h.part === 'size'));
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
  assert.match(r.source, /^sankey energy-flows "Energy flows" \{\n {2}links: gradient\n\n/);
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
  const svg = render('sankey s {\n  unit: "$"\n  A -> B: 3.5\n}\n').svg;
  assert.ok(svg.includes('$3.5'), 'currency in front');
  assert.ok(!svg.includes('3.5$'));
});

const ed = (edit: Parameters<typeof editPart>[2], src = SRC) => editPart(src, 'energy', edit);
const set = (id: string, key: string, value: string | null, src = SRC) => ed({ op: 'set', id, key, value }, src).source;
const clean = (src: string) => assert.deepEqual(parse(src).diagnostics, []);

test('sankey: links are parts with ends, value and moves', () => {
  const parts = sankeyEditing.parts!(data(SRC));
  const links = parts.filter((p) => p.kind === 'link');
  assert.equal(links.length, 6);
  assert.equal(links[0].id, 'Coal -> Electricity');
  assert.deepEqual(links[0].values, { from: 'Coal', to: 'Electricity', value: '40' });
  assert.deepEqual(links[0].actions, ['down', 'remove']);
  assert.deepEqual(links[2].actions, ['up', 'down', 'remove']);
  assert.deepEqual(links[0].fields!.from, ['Coal', 'Electricity', 'Gas', 'Heat', 'Homes', 'Industry']);
  const node = parts.find((p) => p.id === 'gas')!;
  assert.deepEqual(node.fields, { text: 'text' });
  assert.equal(node.adds, 'link');
  assert.equal(sankeyEditing.adds, 'link');
  // a repeated pair is one link
  const twice = sankeyEditing.parts!(data('sankey s {\n  A -> B: 2\n  A -> B: 3\n}\n'));
  assert.deepEqual(
    twice.map((p) => p.id),
    ['a', 'b', 'A -> B'],
  );
});

test('sankey: a link value, ends and color', () => {
  let r = ed({ op: 'set', id: 'Gas -> Heat', key: 'value', value: '20.5' });
  assert.equal(r.source, SRC.replace('Gas -> Heat: 18', 'Gas -> Heat: 20.5'));
  assert.equal(r.id, 'Gas -> Heat');
  assert.equal(set('Gas -> Heat', 'value', '0'), SRC);
  assert.equal(set('Gas -> Heat', 'value', 'x'), SRC);
  r = ed({ op: 'set', id: 'Gas -> Heat', key: 'to', value: 'Industry' });
  assert.equal(r.source, SRC.replace('Gas -> Heat: 18', 'Gas -> Industry: 18'));
  assert.equal(r.id, 'Gas -> Industry');
  clean(r.source);
  assert.equal(set('Gas -> Heat', 'from', 'Coal'), SRC.replace('Gas -> Heat', 'Coal -> Heat'));
  assert.equal(set('Gas -> Heat', 'to', 'Gas'), SRC, 'a link to itself is refused');
  assert.equal(set('Gas -> Heat', 'to', 'Coal'), SRC.replace('Gas -> Heat', 'Gas -> Coal'));
  assert.equal(set('Heat -> Homes', 'to', 'Gas'), SRC, 'a loop is refused');
  assert.equal(set('Gas -> Heat', 'from', 'Nowhere'), SRC);
  assert.equal(set('Gas -> Heat', 'color', 'red'), SRC.replace('Gas -> Heat: 18', 'Gas -> Heat: 18 [red]'));
  const red = set('Gas -> Heat', 'color', 'red');
  assert.equal(set('Gas -> Heat', 'color', null, red), SRC);
});

test('sankey: an end named with an arrow reads back as written, or the edit is refused', () => {
  const src = 'sankey s {\n  A -> B: 2\n  "a -> b",C,3\n}\n';
  const flows = (source: string) => {
    const chart = data(source);
    return chart.links.map((link: any) => [chart.nodes[link.s].name, chart.nodes[link.t].name, link.value]);
  };
  const to = editPart(src, 's', { op: 'set', id: 'A -> B', key: 'to', value: 'a -> b' }).source;
  assert.deepEqual(flows(to), [
    ['A', 'a -> b', 2],
    ['a -> b', 'C', 3],
  ]);
  clean(to);
  const from = editPart(src, 's', { op: 'set', id: 'A -> B', key: 'from', value: 'a -> b' }).source;
  assert.equal(from, src, 'an arrow in the source end would read back as another link');
});

test('sankey: links on several lines and CSV rows', () => {
  const src = 'sankey energy {\n  A -> B: 2 [red]\n  C,B,1\n  A -> B: 3\n}\n';
  assert.equal(set('A -> B', 'value', '9', src), 'sankey energy {\n  A -> B: 9 [red]\n  C,B,1\n}\n');
  assert.equal(set('A -> B', 'color', 'blue', src), 'sankey energy {\n  A -> B: 2 [blue]\n  C,B,1\n  A -> B: 3\n}\n');
  assert.equal(set('C -> B', 'value', '4', src), src.replace('C,B,1', 'C,B,4'));
  assert.equal(set('C -> B', 'from', 'A', src), src.replace('C,B,1', 'A,B,1'));
  assert.equal(ed({ op: 'remove', id: 'A -> B' }, src).source, 'sankey energy {\n  C,B,1\n}\n');
  const csv = set('c', 'text', 'Wind, offshore', src);
  assert.match(csv, /\n {2}"Wind, offshore",B,1\n/);
  clean(csv);
});

test('sankey: links move up and down', () => {
  let r = ed({ op: 'up', id: 'Gas -> Electricity' });
  assert.match(r.source, /\{\n {2}unit: " TWh"\n {2}Gas -> Electricity: 25\n {2}Coal -> Electricity: 40\n/);
  assert.equal(r.id, 'Gas -> Electricity');
  r = ed({ op: 'down', id: 'Coal -> Electricity' });
  assert.match(r.source, /\{\n {2}unit: " TWh"\n {2}Gas -> Electricity: 25\n {2}Coal -> Electricity: 40\n/);
  assert.equal(ed({ op: 'up', id: 'Coal -> Electricity' }).source, SRC);
  assert.equal(ed({ op: 'down', id: 'Heat -> Homes' }).source, SRC);
});

test('sankey: nodes rename, remove and add a flow', () => {
  const r = ed({ op: 'set', id: 'electricity', key: 'text', value: 'Power' });
  assert.equal(r.source, SRC.replaceAll('Electricity', 'Power'));
  assert.equal(r.id, 'power');
  assert.equal(set('electricity', 'text', 'Gas'), SRC, 'a name in use is refused');
  assert.equal(set('electricity', 'text', 'A -> B'), SRC);
  assert.equal(set('electricity', 'text', ''), SRC);
  const gone = ed({ op: 'remove', id: 'heat' }).source;
  assert.doesNotMatch(gone, /Heat/);
  clean(gone);
  const added = ed({ op: 'add', id: 'heat' });
  assert.match(added.source, /Heat -> Homes: 18\n {2}Heat -> New node: 1\n/);
  assert.equal(added.id, 'Heat -> New node');
  clean(added.source);
  assert.match(set('electricity', 'color', 'teal'), /\n {2}Electricity \[teal\]\n/);
  assert.match(set('coal', 'color', 'teal'), /\n {2}Coal \[teal\]\n\}/);
});

test('sankey: add with no part appends a flow to a new node', () => {
  const r = ed({ op: 'add' });
  assert.match(r.source, /Heat -> Homes: 18\n {2}Homes -> New node: 1\n {2}Electricity \[amber\]/);
  assert.equal(r.id, 'Homes -> New node');
  clean(r.source);
  const empty = editPart('sankey energy {\n}\n', 'energy', { op: 'add' });
  assert.equal(empty.source, 'sankey energy {\n  Source -> New node: 1\n}\n');
  assert.ok(sankeyEditing.parts!(data(empty.source)).some((p) => p.id === empty.id));
});

test('sankey: a quoted node name with a comma reads as a node, so a rename to one keeps the node line', () => {
  const src = 'sankey p {\n  a -> b: 3\n  a [green]\n}\n';
  const out = editPart(src, 'p', { op: 'set', id: 'a', key: 'text', value: 'a, b; c' });
  assert.match(out.source, /"a, b; c" \[green\]/);
  const d = parse(out.source);
  assert.deepEqual(d.diagnostics, []);
  assert.equal(out.id, 'a-b-c');
});

test('sankey: text form groups flows by source with node totals', () => {
  const source = 'sankey s {\n  A -> B: 40\n  A -> C: 10\n  B -> C: 40\n}';
  assert.deepEqual(renderText(source).text.split('\n').slice(0, 8), [
    'A  50',
    '  → B  40',
    '  → C  10',
    'B  40',
    '  → C  40',
    'C  50',
    '',
  ]);
  const ascii = renderText(source, { ascii: true }).text;
  assert.match(ascii, /^ {2}-> B {2}40$/m);
  assert.match(ascii, /^[\x20-\x7e\n]*$/);
});
