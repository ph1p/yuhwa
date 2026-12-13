import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, parse, render, renderText, setPartTone, writePanelDrag, type PartEdit } from '../src/index.ts';
import { use } from '../src/core/plugin.ts';
import { canvasEditing, canvas, canvasKind } from '../src/plugins/canvas.ts';
import { itemsOf } from '../src/plugins/canvas/parse.ts';
import { approxMeasure } from '../src/core/measure.ts';
import { getTheme, seriesTone } from '../src/core/theme.ts';
import type { PanelCtx } from '../src/core/plugin.ts';
import { panelHandles } from '../src/core/edit/editing.ts';

use(canvas);

const data = (src: string) => parse(src).panels[0].data as any;
const warnings = (src: string) => parse(src).diagnostics.map((d) => d.message);
const ctx = (offsets: PanelCtx['offsets'] = {}): PanelCtx => ({
  theme: getTheme('default'),
  measure: approxMeasure,
  fs: 14,
  props: {},
  offsets,
  series: (k, tone) => seriesTone(getTheme('default'), k, tone),
});

const SRC = `canvas lean "Acme lean canvas" {
  type: lean
  problem
    - Slow onboarding
    - Pricing unclear [red]
  solution
    "Guided setup"
  segments [teal]: Small agencies
    - Freelancers
}
`;

test('canvas: reads blocks and items', () => {
  const cv = data(SRC);
  assert.equal(cv.type, 'lean');
  assert.equal(cv.hints, 'auto');
  assert.deepEqual(
    cv.blocks.map((b: any) => b.key),
    ['problem', 'solution', 'metrics', 'uvp', 'advantage', 'channels', 'segments', 'costs', 'revenue'],
  );
  assert.deepEqual(
    itemsOf(cv).map((i: any) => [i.id, i.text, i.block, i.tone]),
    [
      ['slow-onboarding', 'Slow onboarding', 'problem', undefined],
      ['pricing-unclear', 'Pricing unclear', 'problem', 'red'],
      ['guided-setup', 'Guided setup', 'solution', undefined],
      ['freelancers', 'Freelancers', 'segments', undefined],
    ],
  );
  const seg = cv.blocks.find((b: any) => b.key === 'segments');
  assert.equal(seg.tone, 'teal');
  assert.equal(seg.text, 'Small agencies');
  assert.equal(cv.blocks.find((b: any) => b.key === 'metrics').line, undefined);
  assert.deepEqual(warnings(SRC), []);
});

test('canvas: block words, any case, per type', () => {
  const cv = data(`canvas c {
  PARTNERS
    a
  Activities
    b
  resources
  value
    c
  relationships
  channels
  segments
  costs
  revenue
}
`);
  assert.equal(cv.type, 'business');
  assert.deepEqual(
    cv.blocks.filter((b: any) => b.line !== undefined).map((b: any) => b.key),
    ['partners', 'activities', 'resources', 'value', 'relationships', 'channels', 'segments', 'costs', 'revenue'],
  );
  assert.deepEqual(
    itemsOf(cv).map((i: any) => i.block),
    ['partners', 'activities', 'value'],
  );
  const swot = data('canvas c {\n  type: swot\n  strengths\n  weaknesses\n  opportunities\n  threats [purple]\n}\n');
  assert.deepEqual(
    swot.blocks.map((b: any) => [b.key, b.tone, b.line]),
    [
      ['strengths', 'green', 0],
      ['weaknesses', 'red', 1],
      ['opportunities', 'blue', 2],
      ['threats', 'purple', 3],
    ],
  );
});

test('canvas: another name for a block is not accepted: the warning names the block', () => {
  const src = 'canvas c {\n  type: lean\n  value proposition\n    dropped\n  Key Metrics\n  uvp\n    kept\n}\n';
  assert.deepEqual(warnings(src), [
    'canvas: unknown block "value proposition": write uvp',
    'canvas: unknown block "Key Metrics": write metrics',
  ]);
  assert.deepEqual(
    itemsOf(data(src)).map((i: any) => [i.text, i.block]),
    [['kept', 'uvp']],
  );
  assert.deepEqual(warnings('canvas c {\n  type: swot\n  threat\n}\n'), [
    'canvas: unknown block "threat": write threats',
  ]);
});

test('canvas: quoted and bulleted lines are always items', () => {
  const cv = data('canvas c {\n  value\n    "partners"\n    - costs\n    plain text [blue]\n}\n');
  assert.deepEqual(
    itemsOf(cv).map((i: any) => [i.text, i.block, i.tone]),
    [
      ['partners', 'value', undefined],
      ['costs', 'value', undefined],
      ['plain text', 'value', 'blue'],
    ],
  );
  // an item named like a block gets a numbered id
  assert.equal(itemsOf(cv)[0].id, 'i1');
});

test('canvas: warns about unknown blocks and stray items', () => {
  const w = warnings(`canvas c {
  type: swot
  orphan
  strengths
    fine
  problem
    dropped
  nonsense
    dropped too
}
`);
  assert.ok(w.some((m) => m.includes('"problem" is not a swot canvas block')));
  assert.ok(w.some((m) => m.includes('"nonsense" is not a swot canvas block')));
  assert.ok(w.some((m) => m.includes('"orphan" is not a swot canvas block')));
  const flat = warnings('canvas c {\ntype: swot\nstray\nstrengths\nfine\n}\n');
  assert.ok(flat.some((m) => m.includes('"stray" comes before any block line')));
  assert.equal(itemsOf(data('canvas c {\n  type: swot\n  problem\n    x\n}\n')).length, 0);
  assert.ok(warnings('canvas c {\n  type: nope\n}\n').some((m) => m.includes('nope')));
});

test('canvas: each type renders its blocks', () => {
  const expect: Record<string, string[]> = {
    business: [
      'Key Partners',
      'Key Activities',
      'Key Resources',
      'Value Propositions',
      'Relationships',
      'Channels',
      'Customer Segments',
      'Cost Structure',
      'Revenue Streams',
      'Who are our key',
    ],
    lean: ['Problem', 'Solution', 'Key Metrics', 'Unfair Advantage', 'Top three problems'],
    swot: ['Strengths', 'Weaknesses', 'Opportunities', 'Threats', 'What do we do well?'],
  };
  for (const [type, words] of Object.entries(expect)) {
    const r = render(`canvas c {\n  type: ${type}\n}\n`);
    assert.deepEqual(r.diagnostics, [], type);
    for (const s of words) {
      assert.ok(r.svg.includes(s), `${type}: ${s}`);
    }
  }
  const r = render(SRC);
  assert.ok(r.svg.includes('data-part="slow-onboarding"'));
  assert.ok(r.svg.includes('data-part="problem"'));
  assert.ok(r.svg.includes('Small agencies'));
  // a block with items hides its hint by default
  assert.ok(!r.svg.includes('Top three problems'));
  assert.ok(render(SRC.replace('  type: lean', '  type: lean\n  hints: show')).svg.includes('Top three problems'));
  const hidden = render(SRC.replace('  type: lean', '  type: lean\n  hints: hide')).svg;
  assert.ok(!hidden.includes('Key activities you measure'));
  assert.ok(!hidden.includes('Small agencies'));
});

test('canvas: long items wrap and grow the canvas', () => {
  const short = parse('canvas c {\n  value\n    x\n}\n');
  const long = parse(`canvas c {\n  value\n${'    a much longer item that has to wrap over lines\n'.repeat(8)}}\n`);
  const h = (d: any) => canvasKind.measure(d.panels[0].data, ctx()).h;
  assert.ok(h(long) > h(short));
});

test('canvas: size handle grows the panel', () => {
  const cv = data(SRC);
  const a = canvasKind.measure(cv, ctx());
  const b = canvasKind.measure(cv, ctx({ size: { x: 80, y: 40 } }));
  assert.ok(Math.abs(b.w - a.w - 80) < 0.01);
  assert.ok(Math.abs(b.h - a.h - 40) < 0.01);
  const hd = canvasEditing.handles!(cv, { x: 0, y: 0, w: 0, h: 0 }, ctx()).at(-1)!;
  assert.equal(hd.part, 'size');
  assert.ok(Math.abs(hd.x - a.w) < 0.01);
  const r = render(SRC + 'layout {\n  lean size by 80 40\n}\n');
  assert.equal(r.diagnostics.length, 0);
});

test('canvas: parts list blocks and items', () => {
  const parts = canvasEditing.parts!(data(SRC));
  const problem = parts.find((p) => p.id === 'problem')!;
  assert.equal(problem.kind, 'block');
  assert.deepEqual(problem.actions, ['add']);
  const item = parts.find((p) => p.id === 'pricing-unclear')!;
  assert.equal(item.kind, 'item');
  assert.equal(item.tone, 'red');
  assert.deepEqual(item.values, { text: 'Pricing unclear', block: 'problem' });
  assert.deepEqual(item.actions, ['up', 'remove']);
  assert.deepEqual(parts.find((p) => p.id === 'slow-onboarding')!.actions, ['down', 'remove']);
  assert.deepEqual(parts.find((p) => p.id === 'guided-setup')!.actions, ['remove']);
  assert.equal(parts.filter((p) => p.kind === 'block').length, 9);
});

test('canvas: recolors blocks and items', () => {
  assert.equal(setPartTone(SRC, 'lean', 'problem', 'amber'), SRC.replace('  problem\n', '  problem [amber]\n'));
  assert.equal(
    setPartTone(SRC, 'lean', 'segments', 'blue'),
    SRC.replace('segments [teal]: Small agencies', 'segments [blue]: Small agencies'),
  );
  assert.equal(setPartTone(SRC, 'lean', 'metrics', 'lime'), SRC.replace('}\n', '  metrics [lime]\n}\n'));
  assert.equal(
    setPartTone(SRC, 'lean', 'guided-setup', 'blue'),
    SRC.replace('"Guided setup"', '"Guided setup" [blue]'),
  );
  assert.equal(setPartTone(SRC, 'lean', 'pricing-unclear', null), SRC.replace(' [red]', ''));
});

test('canvas: editPart sets text and hints, moves, adds and removes', () => {
  const ed = (edit: PartEdit, src = SRC) => editPart(src, 'lean', edit);
  const e = (edit: PartEdit, src = SRC) => ed(edit, src).source;
  // text, keeping the bullet, the quotes and the color
  assert.match(
    e({ op: 'set', id: 'pricing-unclear', key: 'text', value: 'No pricing page' }),
    /- No pricing page \[red\]\n/,
  );
  const q = ed({ op: 'set', id: 'guided-setup', key: 'text', value: 'Setup wizard' });
  assert.match(q.source, /\n {4}"Setup wizard"\n/);
  assert.equal(q.id, 'setup-wizard');
  // text that would read back as something else is quoted, a quote inside is refused
  assert.match(e({ op: 'set', id: 'slow-onboarding', key: 'text', value: 'x [blue]' }), /\n {4}- "x \[blue\]"\n/);
  assert.equal(e({ op: 'set', id: 'slow-onboarding', key: 'text', value: 'say "hi"' }), SRC);
  const head = ed(
    { op: 'set', id: 'freelancers', key: 'text', value: 'channels' },
    SRC.replace('- Freelancers', 'Freelancers'),
  );
  assert.match(head.source, /\n {4}"channels"\n/);
  assert.equal(itemsOf(data(head.source)).at(-1)?.block, 'segments');
  // hints
  assert.match(e({ op: 'set', id: 'problem', key: 'hint', value: 'What hurts' }), /\n {2}problem: What hurts\n/);
  assert.match(e({ op: 'set', id: 'segments', key: 'hint', value: null }), /\n {2}segments \[teal\]\n/);
  assert.match(e({ op: 'set', id: 'advantage', key: 'hint', value: 'Data' }), /\n {2}advantage: Data\n}/);
  // order within a block
  const down = ed({ op: 'down', id: 'slow-onboarding' });
  assert.match(down.source, /- Pricing unclear \[red\]\n {4}- Slow onboarding\n/);
  assert.equal(down.id, 'slow-onboarding');
  assert.equal(e({ op: 'up', id: 'slow-onboarding' }), SRC);
  // moving to another block, also one not written yet
  const moved = ed({ op: 'set', id: 'slow-onboarding', key: 'block', value: 'solution' });
  assert.match(moved.source, /\n {2}solution\n {4}"Guided setup"\n {4}- Slow onboarding\n/);
  assert.equal(moved.id, 'slow-onboarding');
  assert.equal(itemsOf(data(moved.source)).find((i: any) => i.id === 'slow-onboarding')?.block, 'solution');
  const fresh = e({ op: 'set', id: 'freelancers', key: 'block', value: 'channels' });
  assert.match(fresh, /\n {2}segments \[teal\]: Small agencies\n {2}channels\n {4}- Freelancers\n}/);
  // adds and removes
  const added = ed({ op: 'add', id: 'problem' });
  assert.match(added.source, /- Pricing unclear \[red\]\n {4}- New item\n {2}solution/);
  assert.equal(added.id, 'new-item');
  assert.match(e({ op: 'add', id: 'problem' }, added.source), /- New item\n {4}- New item 2\n/);
  assert.match(e({ op: 'add', id: 'metrics' }), /\n {2}metrics\n {4}- New item\n}/);
  assert.equal(e({ op: 'remove', id: 'guided-setup' }), SRC.replace('    "Guided setup"\n', ''));
  assert.equal(e({ op: 'set', id: 'freelancers', key: 'nope', value: 'x' }), SRC);
});

test('canvas: dragging a note moves it to another block or reorders its block', () => {
  const d = parse(SRC);
  const panel = render(SRC).layout.panels[0];
  const body = d.panels[0].body;
  const h = (id: string) => panelHandles(panel).find((x) => x.part === id)!;
  const slow = h('slow-onboarding');
  const pricing = h('pricing-unclear');
  const guided = h('guided-setup');
  const free = h('freelancers');
  assert.equal(slow.axis, undefined);
  // below the next note in the same block: the order flips
  const down = slow.editPosition!(body, { x: 0, y: pricing.y - slow.y + 10 });
  assert.deepEqual(down, [
    'problem',
    '  - Pricing unclear [red]',
    '  - Slow onboarding',
    'solution',
    '  "Guided setup"',
    'segments [teal]: Small agencies',
    '  - Freelancers',
  ]);
  // into another written block: it lands where it is dropped
  const before = slow.editPosition!(body, { x: guided.x - slow.x, y: guided.y - slow.y - 10 });
  assert.deepEqual(before, [
    'problem',
    '  - Pricing unclear [red]',
    'solution',
    '  - Slow onboarding',
    '  "Guided setup"',
    'segments [teal]: Small agencies',
    '  - Freelancers',
  ]);
  const moved = slow.editPosition!(body, { x: guided.x - slow.x, y: guided.y - slow.y + 10 });
  assert.deepEqual(moved, [
    'problem',
    '  - Pricing unclear [red]',
    'solution',
    '  "Guided setup"',
    '  - Slow onboarding',
    'segments [teal]: Small agencies',
    '  - Freelancers',
  ]);
  // dropped where it was or outside the canvas: nothing
  assert.equal(slow.editPosition!(body, { x: 2, y: 2 }), null);
  assert.equal(slow.editPosition!(body, { x: -5000, y: 0 }), null);
  // on a block not written yet: the block's line is added
  const g = canvasKind.measure(d.panels[0].data as any, panel.ctx);
  assert.deepEqual(free.editPosition!(body, { x: -free.x + panel.box.x + g.w * 0.75, y: -free.y + panel.box.y + 60 }), [
    'problem',
    '  - Slow onboarding',
    '  - Pricing unclear [red]',
    'solution',
    '  "Guided setup"',
    'segments [teal]: Small agencies',
    'advantage',
    '  - Freelancers',
  ]);
  const src =
    SRC + 'layout {\n  lean freelancers by ' + (pricing.x - free.x) + ' ' + (pricing.y - free.y + 10) + '\n}\n';
  assert.equal(
    writePanelDrag(src, parse(src), 'lean', free),
    SRC.replace('    - Freelancers\n', '').replace(
      '    - Pricing unclear [red]\n',
      '    - Pricing unclear [red]\n    - Freelancers\n',
    ),
  );
});

test('canvas: text output lists blocks with bullet items', () => {
  assert.deepEqual(canvasKind.text!(data(SRC), { ascii: true }), [
    'Problem',
    '  - Slow onboarding',
    '  - Pricing unclear',
    'Solution',
    '  - Guided setup',
    'Customer Segments: Small agencies',
    '  - Freelancers',
  ]);
  assert.ok(renderText(SRC).text.includes('• Freelancers'));
});

test('canvas: a drag onto a block not written yet adds its line', () => {
  const panel = render(SRC).layout.panels[0];
  const free = panelHandles(panel).find((x) => x.part === 'freelancers')!;
  const g = canvasKind.measure(parse(SRC).panels[0].data as any, panel.ctx);
  const dx = Math.round(panel.box.x + g.w * 0.75 - free.x);
  const dy = Math.round(panel.box.y + 60 - free.y);
  const drag = (src: string) => {
    const s = src + `layout {\n  lean freelancers by ${dx} ${dy}\n}\n`;
    return writePanelDrag(s, parse(s), 'lean', free);
  };
  assert.equal(drag(SRC), SRC.replace('    - Freelancers\n', '  advantage\n    - Freelancers\n'));
  // a trailing comment stays with its line when the body grows
  const commented = SRC.replace('    "Guided setup"\n', '    "Guided setup" // keep\n');
  assert.equal(drag(commented), commented.replace('    - Freelancers\n', '  advantage\n    - Freelancers\n'));
});
