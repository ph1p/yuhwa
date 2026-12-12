import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromMermaid, parse, render, renderText, setPartTone } from '../src/index.ts';
import { editPart } from '../src/core/edit.ts';
import { use } from '../src/core/plugin.ts';
import { cynefinEditing, cynefin } from '../src/plugins/cynefin.ts';

use(cynefin);

const data = (src: string) => parse(src).panels[0].data as any;
const warnings = (src: string) => parse(src).diagnostics.map((d) => d.message);

const SRC = `cynefin ops "Incident response" {
  complex
    Investigate root cause
  complicated [indigo]
    Analyze performance data
  clear
    Restart service
  chaotic
    Page on-call
  confusion
    Unknown failure mode
  complex -> complicated: Pattern identified
}
`;

test('cynefin: reads domains, items and arrows', () => {
  const cy = data(SRC);
  assert.deepEqual(
    cy.items.map((i: any) => [i.id, i.domain]),
    [
      ['investigate-root-cause', 'complex'],
      ['analyze-performance-data', 'complicated'],
      ['restart-service', 'clear'],
      ['page-on-call', 'chaotic'],
      ['unknown-failure-mode', 'confused'],
    ],
  );
  assert.equal(cy.domains.complicated.tone, 'indigo');
  assert.equal(cy.arrows.length, 1);
  assert.deepEqual(cy.arrows[0].from, { kind: 'domain', key: 'complex' });
  assert.deepEqual(cy.arrows[0].to, { kind: 'domain', key: 'complicated' });
  assert.equal(cy.arrows[0].label, 'Pattern identified');
  assert.equal(cy.arrows[0].dashed, false);
  assert.equal(cy.descriptions, true);
  assert.equal(cy.wavy, true);
  assert.deepEqual(warnings(SRC), []);
});

test('cynefin: bullets, quoted lines and descriptions', () => {
  const cy = data(`cynefin c {
  clear [lime]: Best practice
    - Reset password [red]
  chaotic
    plain item
  confusion
    "clear -> chaotic"
    - complex
}
`);
  assert.equal(cy.domains.clear.tone, 'lime');
  assert.equal(cy.domains.clear.text, 'Best practice');
  assert.deepEqual(
    cy.items.map((i: any) => [i.name, i.domain, i.tone]),
    [
      ['Reset password', 'clear', 'red'],
      ['plain item', 'chaotic', undefined],
      ['clear -> chaotic', 'confused', undefined],
      ['complex', 'confused', undefined],
    ],
  );
  // an item named like a domain gets a numbered id
  assert.equal(cy.items[3].id, 'i4');
  assert.equal(cy.arrows.length, 0);
});

test('cynefin: another name for a domain is not accepted: the warning names the domain', () => {
  const src = 'cynefin c {\n  obvious\n    dropped\n  disorder\n  complex\n    kept\n  chaos -> complex\n}\n';
  assert.deepEqual(warnings(src), [
    'cynefin: unknown domain "obvious": write clear',
    'cynefin: unknown domain "disorder": write confusion',
    'cynefin: no domain or item named "chaos": write chaotic',
  ]);
  assert.deepEqual(
    data(src).items.map((i: any) => [i.name, i.domain]),
    [['kept', 'complex']],
  );
});

test('cynefin: arrows between items, dashed and colored', () => {
  const cy = data(`cynefin c {
  complex
    Spike
  clear
    Runbook
  Spike --> runbook: codify [green]
  chaotic -> Spike
}
`);
  assert.deepEqual(cy.arrows[0].from, { kind: 'item', id: 'spike' });
  assert.deepEqual(cy.arrows[0].to, { kind: 'item', id: 'runbook' });
  assert.equal(cy.arrows[0].dashed, true);
  assert.equal(cy.arrows[0].tone, 'green');
  assert.deepEqual(cy.arrows[1].from, { kind: 'domain', key: 'chaotic' });
});

test('cynefin: warns instead of throwing', () => {
  const w = warnings(`cynefin c {
  orphan
  title Nope
  complex
    A
  A -> ghost
  complex -> complex
}
`);
  assert.ok(w.some((m) => m.includes('"orphan" comes before any domain line')));
  assert.ok(w.includes('cynefin: write the title in the panel header'));
  assert.ok(w.includes('cynefin: no domain or item named "ghost"'));
  assert.ok(w.includes('cynefin: an arrow needs two different ends'));
});

test('cynefin: header props', () => {
  const cy = data('cynefin c {\n  descriptions: hide\n  boundary: straight\n  clear\n}\n');
  assert.equal(cy.descriptions, false);
  assert.equal(cy.wavy, false);
});

test('cynefin: renders end to end', () => {
  const r = render(SRC);
  assert.equal(r.diagnostics.filter((x) => x.severity === 'error').length, 0);
  for (const s of [
    'Incident response',
    'Complex',
    'Complicated',
    'Chaotic',
    'Clear',
    'Confusion',
    'Probe – Sense – Respond',
    'Pattern identified',
  ]) {
    assert.ok(r.svg.includes(s), s);
  }
  assert.ok(r.svg.includes('data-part="restart-service"'));
  const hidden = render('cynefin c {\n  descriptions: hide\n  confusion\n    a\n    b\n    c\n    d\n    e\n}\n');
  assert.ok(hidden.svg.includes('+2 more'));
  assert.ok(!hidden.svg.includes('Probe – Sense – Respond'));
});

test('cynefin: ids in defs are unique per diagram', () => {
  const svg = render(SRC, { idPrefix: 'x' }).svg;
  assert.match(svg, /id="x[^"]*-cynefin-clip"/);
  assert.match(svg, /url\(#x[^"]*-cynefin-clip\)/);
});

test('cynefin: recolors domains and items through their parts', () => {
  const src = 'cynefin c {\n  complex\n    Spike\n  clear [green]: Best practice\n    Runbook [red]\n}\n';
  assert.equal(setPartTone(src, 'c', 'complex', 'amber'), src.replace('  complex\n', '  complex [amber]\n'));
  assert.equal(
    setPartTone(src, 'c', 'clear', 'teal'),
    src.replace('clear [green]: Best practice', 'clear [teal]: Best practice'),
  );
  assert.equal(setPartTone(src, 'c', 'confused', 'slate'), src.replace('}\n', '  confusion [slate]\n}\n'));
  assert.equal(setPartTone(src, 'c', 'spike', 'blue'), src.replace('Spike', 'Spike [blue]'));
  assert.equal(setPartTone(src, 'c', 'runbook', null), src.replace(' [red]', ''));
});

test('cynefin: converts Mermaid cynefin-beta', () => {
  const { source, warnings: w } = fromMermaid(`cynefin-beta
title Incident response
"Stray"
Complex
  "Investigate root cause"
clear
  "Restart service"
complex --> clear : "Codified"
clear --> clear
`);
  assert.equal(
    source,
    `cynefin incident-response "Incident response" {
  complex
    Investigate root cause
  clear
    Restart service
  complex -> clear: Codified
}
`,
  );
  assert.ok(w.some(({ message: m }) => m.includes('"Stray" comes before any domain')));
  assert.ok(w.some(({ message: m }) => m.includes('self-loop')));
  assert.deepEqual(warnings(source), []);
});

const E = `cynefin c {
  complex
    Spike
    - Probe [blue]
  clear [green]: Best practice
    "Runbook"
  Spike --> Runbook: codify
}
`;
const ed = (edit: Parameters<typeof editPart>[2], src = E) => editPart(src, 'c', edit);
const set = (id: string, key: string, value: string | null, src = E) => ed({ op: 'set', id, key, value }, src).source;

test('cynefin: parts carry descriptions, names and domains', () => {
  const parts = cynefinEditing.parts!(data(E));
  const clear = parts.find((p) => p.id === 'clear')!;
  assert.deepEqual(clear.values, { description: 'Best practice' });
  assert.deepEqual(clear.actions, ['add']);
  assert.equal(clear.adds, 'item');
  const spike = parts.find((p) => p.id === 'spike')!;
  assert.deepEqual(spike.values, { text: 'Spike', domain: 'complex' });
  assert.deepEqual(spike.actions, ['down', 'remove']);
  assert.ok((spike.fields!.domain as string[]).includes('confusion'));
  assert.deepEqual(parts.find((p) => p.id === 'runbook')!.actions, ['remove']);
});

test('cynefin: domain descriptions set, clear and add a line', () => {
  assert.match(set('clear', 'description', 'Known knowns'), /\n {2}clear \[green\]: Known knowns\n/);
  assert.match(set('clear', 'description', null), /\n {2}clear \[green\]\n/);
  assert.match(set('complex', 'description', 'Probe first'), /\n {2}complex: Probe first\n {4}Spike/);
  const added = set('chaotic', 'description', 'Act');
  assert.match(added, /\n {2}chaotic: Act\n\}/);
  assert.equal(data(added).domains.chaotic.text, 'Act');
});

test('cynefin: add puts a new item under a domain, written like its siblings', () => {
  const r = ed({ op: 'add', id: 'clear' });
  assert.match(r.source, /\n {4}"Runbook"\n {4}"New item"\n/);
  assert.equal(r.id, 'new-item');
  assert.match(ed({ op: 'add', id: 'chaotic' }).source, /\n {2}chaotic\n {4}New item\n\}/);
  const bare = 'cynefin c {\n  complex\n    Spike\n}\n';
  assert.match(ed({ op: 'add', id: 'complex' }, bare).source, /\n {4}Spike\n {4}New item\n/);
});

test('cynefin: renaming an item follows its arrows', () => {
  const r = ed({ op: 'set', id: 'runbook', key: 'text', value: 'Playbook' });
  assert.match(r.source, /\n {4}"Playbook"\n/);
  assert.match(r.source, /Spike --> Playbook: codify/);
  assert.equal(r.id, 'playbook');
  assert.match(set('probe', 'text', 'Test'), /\n {4}- Test \[blue\]\n/);
  assert.match(set('spike', 'text', 'complex'), /\n {4}"complex"\n/);
  assert.deepEqual(parse(set('spike', 'text', 'Try it')).diagnostics, []);
});

test('cynefin: items move between domains, up and down, and go with their arrows', () => {
  const moved = ed({ op: 'set', id: 'spike', key: 'domain', value: 'clear' });
  assert.match(moved.source, /\n {4}"Runbook"\n {4}Spike\n/);
  assert.equal(data(moved.source).items.find((x: any) => x.id === 'spike').domain, 'clear');
  assert.match(set('spike', 'domain', 'confusion'), /\n {2}confusion\n {4}Spike\n\}/);
  const down = ed({ op: 'down', id: 'spike' });
  assert.match(down.source, /\n {2}complex\n {4}- Probe \[blue\]\n {4}Spike\n/);
  assert.equal(down.id, 'spike');
  assert.equal(ed({ op: 'up', id: 'spike' }).source, E);
  const gone = ed({ op: 'remove', id: 'runbook' }).source;
  assert.doesNotMatch(gone, /Runbook|codify/);
});

test('cynefin: text form lists domains with items and transitions', () => {
  const src = 'cynefin c {\n  complex\n    Probe it\n  clear\n    Restart\n  complex --> clear: Codified\n}\n';
  assert.deepEqual(renderText(src).text.split('\n').filter(Boolean), [
    'Complex: Probe – Sense – Respond',
    '  • Probe it',
    'Clear: Sense – Categorize – Respond',
    '  • Restart',
    'Complex ⇢ Clear: Codified',
  ]);
  const ascii = renderText(src, { ascii: true }).text;
  assert.match(ascii, /^[\x20-\x7e\n]*$/);
  assert.match(ascii, /Complex --> Clear: Codified/);
});
