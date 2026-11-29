import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, render, fromJSON, fromMermaid, toSource } from '../src/index.ts';
import { GUIDE } from '../src/core/guide.ts';

const warnings = (src: string) => parse(src).diagnostics.map((d) => d.message);

test('lint suggests close matches for props and values', () => {
  const w = warnings('a [tone: bleu, shpe: box]\na -> b: [sytle: dashed]\nc [bold: yes]\n');
  assert.ok(
    w.some((m) => m.includes('Unknown tone "bleu" (did you mean "blue"?)')),
    w.join('\n'),
  );
  assert.ok(w.some((m) => m.includes('"shpe" (did you mean "shape"?)')));
  assert.ok(w.some((m) => m.includes('"sytle" (did you mean "style"?)')));
  assert.ok(w.some((m) => m.includes('bold expects true or false')));
});

test('lint is quiet for valid source', () => {
  assert.deepEqual(
    warnings(
      '.s [tone: blue, style: dashed]\na "A" .s [shape: cylinder, bold]\na -> b: x .s [flow: true, head: dot]\n',
    ),
    [],
  );
});

test('mermaid flowchart converts to yuhwa', () => {
  const { source, warnings: w } = fromMermaid(`flowchart LR
  A[Start] --> B{Ok?}
  B -->|yes| C((Done))
  B -.-> D[(DB)]
  subgraph s1 [Cloud]
    E --- F
  end
  classDef hot fill:#f96,stroke:#333
  class C hot
  click A "http://x"`);
  const d = parse(source);
  assert.equal(d.diagnostics.filter((x) => x.severity === 'error').length, 0, source);
  assert.equal(d.settings.direction, 'right');
  assert.equal(d.nodes.get('B')!.props.shape, 'diamond');
  assert.equal(d.nodes.get('C')!.props.shape, 'circle');
  assert.equal(d.nodes.get('D')!.props.shape, 'cylinder');
  assert.equal(d.groups.get('s1')!.label, 'Cloud');
  assert.ok(d.edges.some((e) => e.from === 'B' && e.to === 'C' && e.label === 'yes'));
  assert.ok(w.some((x) => x.message.includes('click')));
});

test('json converts to yuhwa', () => {
  const { source, errors } = fromJSON({
    direction: 'down',
    classes: { svc: { tone: 'blue' } },
    groups: [{ id: 'core', label: 'Core' }],
    nodes: [{ id: 'api', label: 'API', group: 'core', class: 'svc', shape: 'pill' }],
    edges: [{ from: 'api', to: ['db', 'cache'], label: 'SQL', arrow: '-->' }],
  });
  assert.deepEqual(errors, []);
  const d = parse(source);
  assert.equal(d.diagnostics.length, 0, source);
  assert.equal(d.settings.direction, 'down');
  assert.equal(d.nodes.get('api')!.group, 'core');
  assert.equal(d.edges.length, 2);
  assert.equal(d.edges[0].label, 'SQL');
});

test('json reports bad ids and arrows', () => {
  const { errors } = fromJSON('{"nodes":[{"id":"1x"}],"edges":[{"from":"a","to":"b","arrow":"~>"}]}');
  assert.equal(errors.length, 2);
  assert.match(fromJSON('{nope').errors[0], /Invalid JSON/);
});

test('render detects the input format', () => {
  assert.equal(render('a -> b').format, 'yuhwa');
  assert.equal(render('graph TD\n a-->b').format, 'mermaid');
  assert.equal(render({ edges: [{ from: 'a', to: 'b' }] }).format, 'json');
  const seq = toSource('sequenceDiagram\n A->>B: hi');
  assert.equal(seq.diagnostics[0].severity, 'error');
});

test('every yuhwa snippet in the AI guide parses cleanly', () => {
  const blocks = [...GUIDE.matchAll(/```yuhwa\n([\s\S]*?)```/g)].map((m) => m[1]);
  assert.ok(blocks.length >= 2);
  for (const b of blocks) assert.deepEqual(parse(b).diagnostics, [], b);
  const json = [...GUIDE.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1]);
  for (const j of json) assert.deepEqual(render(j).diagnostics, [], j);
});

test('mermaid detection skips front matter and ignores yuhwa look-alikes', async () => {
  const { isMermaid, isOtherMermaid } = await import('../src/convert/mermaid.ts');
  assert.ok(isMermaid('---\ntitle: X\n---\nflowchart LR\n  a --> b\n'));
  assert.equal(isOtherMermaid('timeline x "T" {\n}\n'), undefined);
  assert.equal(isOtherMermaid('pie -> chart\n'), undefined);
  assert.equal(isOtherMermaid('pie title Pets\n  "Dogs" : 3\n'), 'pie');
  const r = fromMermaid('---\ntitle: Flow\n---\nflowchart LR\n  a --> b\n');
  assert.match(r.source, /title: Flow/);
  assert.match(r.source, /a -> b/);
});
