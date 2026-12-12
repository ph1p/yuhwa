import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, fromMermaid, parse, render, renderText, setPartTone, writePanelDrag } from '../src/index.ts';
import { use } from '../src/core/plugin.ts';
import { wardley, wardleyEditing } from '../src/plugins/wardley.ts';
import { panelHandles } from '../src/core/edit/editing.ts';

use(wardley);

const SRC = `wardley tea "Tea shop" {
  anchor Business at 0.95 0.63
  component Cup of Tea at 0.79 0.61 [label: -85 -10]
  component "Hot Water" at 0.52 0.80 [buy]
  component Kettle at 0.43 0.35 [build, inertia]
  component Power at 0.1 0.7 [amber]
  market Brokers at 0.25 0.55
  Business -> Cup of Tea
  Cup of Tea -> Hot Water
  Hot Water -> Kettle: limited by
  Kettle +'heats'> Power
  Kettle -> Brokers [dashed]
  evolve Kettle to 0.62
  pipeline Kettle
    component Campfire at 0.5
    component Electric at 0.63
  note "Standardising power" at 0.3 0.49
  accelerator Open source at 0.2 0.4
  deaccelerator Regulation at 0.6 0.85
  annotation 1 at 0.48 0.71: Standardising tea
}
`;

const data = (src: string) => parse(src).panels[0].data as any;
const warnings = (src: string) => parse(src).diagnostics.map((d) => d.message);

test('wardley: parses components, anchors and their decorators', () => {
  const d = parse(SRC);
  assert.deepEqual(d.diagnostics, []);
  const w = d.panels[0].data as any;
  assert.deepEqual(
    w.nodes.map((n: any) => [n.id, n.kind, n.vis, n.evo]),
    [
      ['business', 'anchor', 0.95, 0.63],
      ['cup-of-tea', 'component', 0.79, 0.61],
      ['hot-water', 'component', 0.52, 0.8],
      ['kettle', 'component', 0.43, 0.35],
      ['power', 'component', 0.1, 0.7],
      ['brokers', 'component', 0.25, 0.55],
      ['campfire', 'component', 0.43, 0.5],
      ['electric', 'component', 0.43, 0.63],
    ],
  );
  assert.deepEqual(w.nodes[1].label, { x: -85, y: -10 });
  assert.deepEqual(w.nodes[3].decorators, ['build', 'inertia']);
  assert.deepEqual(w.nodes[5].decorators, ['market']);
  assert.equal(w.nodes[4].tone, 'amber');
  assert.equal(w.nodes[6].pipeline, 'Kettle');
});

test('wardley: reads every link form', () => {
  const w = data(SRC);
  assert.deepEqual(
    w.links.map((l: any) => [l.from, l.to, l.arrow, l.dashed, l.label]),
    [
      ['Business', 'Cup of Tea', 'none', false, undefined],
      ['Cup of Tea', 'Hot Water', 'none', false, undefined],
      ['Hot Water', 'Kettle', 'none', false, 'limited by'],
      ['Kettle', 'Power', 'to', false, 'heats'],
      ['Kettle', 'Brokers', 'none', true, undefined],
    ],
  );
  const flows = data(
    'wardley m {\n  component A at 0.5 0.5\n  component B at 0.2 0.2\n  A +> B\n  A +< B\n  A +<> B\n  A -> B [dashed]\n}',
  );
  assert.deepEqual(
    flows.links.map((l: any) => l.arrow),
    ['to', 'from', 'both', 'none'],
  );
});

test('wardley: evolve, notes, forces and annotations', () => {
  const w = data(SRC);
  assert.deepEqual(
    w.evolves.map((e: any) => [e.name, e.evo]),
    [['Kettle', 0.62]],
  );
  assert.deepEqual(
    w.notes.map((n: any) => [n.text, n.vis, n.evo]),
    [['Standardising power', 0.3, 0.49]],
  );
  assert.deepEqual(
    w.forces.map((a: any) => [a.kind, a.text]),
    [
      ['accelerator', 'Open source'],
      ['deaccelerator', 'Regulation'],
    ],
  );
  assert.deepEqual(w.annotations[0].at, [[0.48, 0.71]]);
  assert.equal(w.annotations[0].text, 'Standardising tea');
  assert.deepEqual(
    w.pipelines.map((p: any) => p.parent),
    ['Kettle'],
  );
});

test('wardley: evolution stages and their widths', () => {
  const w = data('wardley m {\n  evolution Idea -> Custom@0.5 -> Product -> Utility\n}');
  assert.deepEqual(
    w.stages.map((s: any) => [s.label, s.end]),
    [
      ['Idea', 0.25],
      ['Custom', 0.5],
      ['Product', 0.75],
      ['Utility', 1],
    ],
  );
  assert.equal(data('wardley m {\n}').stages[0].label, 'Genesis');
  assert.match(warnings('wardley m {\n  evolution Only\n}').join(), /at least two stages/);
  assert.match(warnings('wardley m {\n  evolution A@0.6 -> B@0.3 -> C\n}').join(), /must end after/);
});

test('wardley: warns about bad input and never throws', () => {
  const w = warnings(`wardley m {
  component A at 1.4 0.5
  component A at 0.2 0.2
  component B at 0.1 0.1 [rocket]
  A -> Ghost
  evolve Ghost to 0.5
  pipeline Ghost
  title Nope
  something odd
}`);
  assert.match(w.join('\n'), /visibility 1\.4 is outside 0 to 1/);
  assert.match(w.join('\n'), /"A" is already on the map/);
  assert.match(w.join('\n'), /unknown prop "rocket"/);
  assert.match(w.join('\n'), /link to unknown component "Ghost"/);
  assert.match(w.join('\n'), /cannot evolve unknown component "Ghost"/);
  assert.match(w.join('\n'), /pipeline for unknown component "Ghost"/);
  assert.match(w.join('\n'), /"title" is not part of the body/);
  assert.match(w.join('\n'), /cannot read "something odd"/);
  assert.equal(data('wardley m {\n  component A at 1.4 0.5\n}').nodes[0].vis, 1);
  for (const src of ['wardley m {\n}', 'wardley m {\n  A -> B\n}', 'wardley m {\n  pipeline X 0.2..0.5\n}']) {
    assert.match(render(src).svg, /^<svg/);
  }
});

test('wardley: renders end to end', () => {
  const r = render(SRC + 'layout {\n  tea kettle by 12 -8\n  tea size by 40 40\n}\n');
  assert.equal(r.diagnostics.filter((x) => x.severity === 'error').length, 0);
  for (const s of [
    'Cup of Tea',
    'Evolution',
    'Value chain',
    'Genesis',
    'Commodity',
    'Open source',
    '1. Standardising tea',
  ]) {
    assert.ok(r.svg.includes(s), s);
  }
  // evolve draws a red ghost, so Kettle appears twice
  assert.equal(r.svg.split('>Kettle<').length - 1, 2);
  const dark = render('theme: dark\n' + SRC);
  assert.match(dark.svg, /^<svg/);
});

test('wardley: names that repeat or clash get numbered ids', () => {
  const w = data(
    'wardley m {\n  component size at 0.5 0.5\n  component c1 at 0.2 0.2\n  component Ünïcode ✓ at 0.3 0.3\n}',
  );
  assert.deepEqual(
    w.nodes.map((n: any) => n.id),
    ['c1', 'c2', w.nodes[2].id],
  );
  assert.ok(w.nodes[2].id);
});

function dragPart(src: string, part: string, x: number, y: number): string {
  const { diagram, layout } = render(src);
  const panel = layout.panels[0];
  const handle = panelHandles(panel).find((h) => h.part === part)!;
  const parts = (((diagram.layout.panels ??= {})[panel.decl.id] ??= {}).parts ??= {});
  parts[part] = { x, y };
  return writePanelDrag(src, diagram, panel.decl.id, handle);
}

test('wardley: dragging a component writes its coordinates', () => {
  const src =
    'wardley m {\n  component Kettle at 0.43 0.35 [build, red]\n  pipeline Kettle\n    component Electric at 0.6\n}\n';
  assert.equal(dragPart(src, 'kettle', -10000, -10000), src.replace('0.43 0.35', '1 0'));
  assert.equal(dragPart(src, 'electric', 10000, 0), src.replace('at 0.6', 'at 1'));
  assert.match(dragPart(src, 'size', 20, 20), /m size by 20 20/);
});

test('wardley: a drag reproduces the preview after reloading', () => {
  const preview = SRC + 'layout {\n  tea power by 32 -18\n  tea size by 90 30\n}\n';
  const position = (src: string) => panelHandles(render(src).layout.panels[0]).find((h) => h.part === 'power')!;
  const edited = dragPart(preview, 'power', 32, -18);
  const before = position(preview);
  const after = position(edited);
  assert.ok(Math.abs(before.x - after.x) < 0.5 && Math.abs(before.y - after.y) < 0.5);
  assert.doesNotMatch(edited, /tea:power/);
});

test('wardley: recolors components through their parts', () => {
  const src = 'wardley m {\n  component Kettle at 0.43 0.35 [build]\n  component Power at 0.1 0.7 [amber]\n}\n';
  assert.deepEqual(
    data(src).nodes.map((n: any) => n.id),
    ['kettle', 'power'],
  );
  assert.equal(setPartTone(src, 'm', 'kettle', 'teal'), src.replace('[build]', '[build, teal]'));
  assert.equal(setPartTone(src, 'm', 'power', 'red'), src.replace('[amber]', '[red]'));
  assert.equal(setPartTone(src, 'm', 'power', null), src.replace(' [amber]', ''));
});

test('wardley: converts Mermaid wardley-beta', () => {
  const { source, warnings: w } = fromMermaid(`wardley-beta
title Tea Shop
size [1100, 800]
evolution Genesis -> Custom@0.4 -> Product -> Commodity
anchor Business [0.95, 0.63]
component "Hot Water" [0.52, 0.80] (buy)
component Kettle [0.43, 0.35] label [-57, 4] (build)
Business -> "Hot Water"
"Hot Water" -> Kettle; limited by
Kettle +'heats'> "Hot Water"
Kettle -.- (0.2, 0.8)
evolve Kettle 0.62
pipeline Kettle {
  component "Electric Kettle" [0.63]
}
note "Standardising power" [0.30, 0.49]
`);
  assert.equal(
    source,
    `wardley tea-shop "Tea Shop" {
  evolution Genesis -> Custom@0.4 -> Product -> Commodity
  anchor Business at 0.95 0.63
  component "Hot Water" at 0.52 0.80 [buy]
  component Kettle at 0.43 0.35 [build, label: -57 4]
  Business -> "Hot Water"
  "Hot Water" -> Kettle: limited by
  Kettle +'heats'> "Hot Water"
  evolve Kettle to 0.62
  pipeline Kettle
    component "Electric Kettle" at 0.63
  note "Standardising power" at 0.30 0.49
}
`,
  );
  assert.deepEqual(
    w.map((x) => x.message),
    ['size was dropped: drag the map corner to resize it', 'trend lines were dropped'],
  );
  const d = parse(source);
  assert.deepEqual(d.diagnostics, []);
  assert.equal((d.panels[0].data as any).nodes.length, 4);
});

test('wardley: header props restyle the map', () => {
  const plain = render('wardley m {\n  component A at 0.5 0.5\n}\n').svg;
  assert.match(plain, />Evolution</);
  assert.match(plain, />Value chain</);
  assert.match(plain, /stroke-dasharray="4 4"/);
  const svg = render(
    'wardley m {\n  grid: hide\n  x-label: Maturity\n  y-label: none\n  components: filled\n  component A at 0.5 0.5\n}\n',
  ).svg;
  assert.match(svg, />Maturity</);
  assert.doesNotMatch(svg, />Value chain</);
  assert.doesNotMatch(svg, /stroke-dasharray="4 4"/);
  assert.deepEqual(parse('wardley m {\n  grid: hide\n  components: filled\n}\n').diagnostics, []);
});

test('wardley: parts list components, links, notes, forces and annotations', () => {
  const kinds = new Map<string, string[]>();
  const list = (wardleyEditing.parts!(data(SRC)) as any[]).map((p) => [p.kind, p.id]);
  for (const [k, id] of list) {
    kinds.set(k, [...(kinds.get(k) ?? []), id]);
  }
  assert.deepEqual(kinds.get('map'), ['evolution']);
  assert.deepEqual(kinds.get('anchors'), ['business']);
  assert.ok(kinds.get('components')!.includes('campfire'));
  assert.deepEqual(kinds.get('links')!.slice(0, 2), ['Business -> Cup of Tea', 'Cup of Tea -> Hot Water']);
  assert.deepEqual(kinds.get('notes'), ['note1']);
  assert.deepEqual(kinds.get('forces'), ['force1', 'force2']);
  assert.deepEqual(kinds.get('annotations'), ['annotation 1']);
});

const MAP = `wardley m {
  anchor User at 0.9 0.5
  component Kettle at 0.4 0.3 [build, red]
  component Power at 0.1 0.7
  User -> Kettle
  Kettle -> Power: needs
  evolve Kettle to 0.6
  note Some note at 0.3 0.4
  accelerator Push at 0.2 0.5
}
`;

const ed = (edit: Parameters<typeof editPart>[2], src = MAP) => editPart(src, 'm', edit);
const set = (id: string, key: string, value: string | null, src = MAP) => ed({ op: 'set', id, key, value }, src).source;

test('wardley: renaming a component follows its links and evolves', () => {
  const r = ed({ op: 'set', id: 'kettle', key: 'text', value: 'Hot Pot' });
  assert.equal(r.id, 'hot-pot');
  assert.equal(r.source, MAP.replaceAll('Kettle', 'Hot Pot'));
  assert.equal(set('kettle', 'text', 'Power'), MAP, 'a name in use is refused');
  assert.match(set('kettle', 'text', 'A -> B'), /component "A -> B" at 0\.4 0\.3/);
});

test('wardley: sets place, type, decorators and color', () => {
  assert.match(set('kettle', 'visibility', '0.75'), /Kettle at 0\.75 0\.3/);
  assert.match(set('kettle', 'evolution', '0.9'), /Kettle at 0\.4 0\.9/);
  assert.equal(set('kettle', 'evolution', '2'), MAP);
  assert.match(set('power', 'type', 'anchor'), /anchor Power at 0\.1 0\.7/);
  assert.match(set('kettle', 'build', null), /component Kettle at 0\.4 0\.3 \[red\]/);
  assert.match(set('power', 'inertia', 'true'), /component Power at 0\.1 0\.7 \[inertia\]/);
  assert.match(set('kettle', 'buy', 'true'), /\[buy, build, red\]/);
  assert.match(set('kettle', 'color', 'teal'), /\[build, teal\]/);
  const m = 'wardley m {\n  market Brokers at 0.3 0.6\n}\n';
  assert.match(set('brokers', 'market', null, m), /component Brokers at 0\.3 0\.6/);
});

test('wardley: evolve and pipeline fields add and drop their lines', () => {
  assert.match(set('kettle', 'evolve', '0.8'), /evolve Kettle to 0\.8/);
  assert.doesNotMatch(set('kettle', 'evolve', null), /evolve/);
  assert.match(set('power', 'evolve', '0.9'), /evolve Kettle to 0\.6\n {2}evolve Power to 0\.9\n/);
  const piped = set('kettle', 'pipeline', 'true');
  assert.match(piped, /component Kettle .*\n {2}pipeline Kettle\n/);
  const added = ed({ op: 'add', id: 'kettle' }, piped);
  assert.match(added.source, /pipeline Kettle\n {4}component New component at 0\.3\n/);
  assert.equal(added.id, 'new-component');
  assert.deepEqual(parse(added.source).diagnostics, []);
  assert.equal(set('kettle', 'pipeline', null, added.source), MAP);
});

test('wardley: removing a component drops its links and evolves', () => {
  const out = ed({ op: 'remove', id: 'kettle' }).source;
  assert.doesNotMatch(out, /Kettle/);
  assert.deepEqual(parse(out).diagnostics, []);
});

test('wardley: adds a component', () => {
  const r = ed({ op: 'add' });
  assert.match(r.source, /component Power at 0\.1 0\.7\n {2}component New component at 0\.5 0\.5\n/);
  assert.equal(r.id, 'new-component');
  assert.match(ed({ op: 'add' }, r.source).source, /New component 2/);
});

test('wardley: edits links, notes, forces, annotations and stages', () => {
  assert.match(set('User -> Kettle', 'style', 'dashed'), /User -> Kettle \[dashed\]\n/);
  assert.match(set('Kettle -> Power', 'style', 'flow'), /Kettle \+> Power: needs\n/);
  assert.match(set('Kettle -> Power', 'label', null), /Kettle -> Power\n/);
  assert.doesNotMatch(ed({ op: 'remove', id: 'User -> Kettle' }).source, /User ->/);
  assert.match(set('note1', 'text', 'Other'), /note Other at 0\.3 0\.4/);
  assert.match(set('note1', 'evolution', '0.7'), /note Some note at 0\.3 0\.7/);
  assert.match(set('force1', 'direction', 'deaccelerator'), /deaccelerator Push at 0\.2 0\.5/);
  assert.match(set('force1', 'visibility', '0.6'), /accelerator Push at 0\.6 0\.5/);
  const a = 'wardley m {\n  annotation 1 at 0.4 0.5: Old\n}\n';
  assert.match(set('annotation 1', 'text', 'New', a), /annotation 1 at 0\.4 0\.5: New/);
  assert.match(set('evolution', 'stages', 'Idea -> Build -> Run'), /^ {2}evolution Idea -> Build -> Run\n/m);
  assert.equal(set('evolution', 'stages', 'Only'), MAP, 'one stage is refused');
  const staged = set('evolution', 'stages', 'Idea -> Run');
  assert.equal(set('evolution', 'stages', null, staged), MAP);
});

test('wardley: dragging notes, forces and evolve ghosts writes their places', () => {
  assert.match(dragPart(MAP, 'note1', 10000, -10000), /note Some note at 1 1/);
  assert.match(dragPart(MAP, 'force1', -10000, 10000), /accelerator Push at 0 0/);
  assert.match(dragPart(MAP, 'evolve-kettle', 10000, 0), /evolve Kettle to 1/);
});

test('wardley: text form lists components, links and moves', () => {
  const src =
    'wardley w {\n  component Kettle at 0.43 0.35 [build]\n  component Power at 0.1 0.9\n  Kettle -> Power\n  evolve Kettle to 0.62\n}\n';
  assert.deepEqual(renderText(src).text.split('\n').filter(Boolean), [
    'component Kettle  vis 0.43  evo 0.35  Custom built [build]',
    'component Power   vis 0.1   evo 0.9   Commodity (+utility)',
    'Kettle → Power',
    'evolve Kettle → evo 0.62',
  ]);
  const ascii = renderText(src, { ascii: true }).text;
  assert.match(ascii, /^[\x20-\x7e\n]*$/);
  assert.match(ascii, /Kettle -> Power/);
});
