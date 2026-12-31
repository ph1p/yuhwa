import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, render, fromJSON, fromMermaid, fromSql, toSource, use } from '../src/index.ts';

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

test('mermaid flowchart output stays compact', () => {
  const { source } = fromMermaid('graph TD;\n    A-->B;\n    A-->C;\n    B-->D;\n    C-->D;\n');
  assert.equal(source, 'direction: down\n\nA -> B, C\nB -> D\nC -> D\n');
  const labelled = fromMermaid('graph LR\n  A[Start] -->|go| B\n  A -->|go| C\n  A --> D\n  E\n');
  assert.equal(labelled.source, 'direction: right\n\nA "Start"\nA -> B, C: go\nA -> D\nE\n');
  const nested = parse(fromMermaid('graph TD\n  A --> B\n  subgraph s\n    B --> C\n  end\n').source);
  assert.equal(nested.nodes.get('A')!.group, undefined);
  assert.equal(nested.nodes.get('B')!.group, 's');
  assert.equal(nested.nodes.get('C')!.group, 's');
  const interleaved = fromMermaid('graph TD\nA-->B\nC-->D\nA-->E\nsubgraph s\nA-->F\nend\n');
  assert.equal(interleaved.source, 'direction: down\n\nA -> B, E\nC -> D\ngroup s "s" {\n  A\n  F\n  A -> F\n}\n');
});

test('mermaid title, ids and style read the same in every diagram type', () => {
  assert.equal(fromMermaid('graph TD\ntitleNode-->B\n').source, 'direction: down\n\ntitleNode -> B\n');
  const front = fromMermaid('---\ntitle: "My <b>chart</b>"\n---\ngraph TD\nA-->B\n');
  assert.equal(front.source, 'title: My chart\ndirection: down\n\nA -> B\n');
  assert.equal(fromMermaid('graph TD\nfoo.bar-->baz\n').source, 'direction: down\n\nfoo_bar -> baz\n');
  const state = parse(fromMermaid('stateDiagram-v2\nTitle : the desc\n[*] --> Title\n').source);
  assert.equal(state.settings.title, undefined);
  assert.ok(state.nodes.has('Title'));
  const cls = fromMermaid('classDiagram\nclass Animal\nstyle Animal fill:#f00\naccTitle: x\n');
  assert.match(cls.source, /^Animal \[fill: #f00\]/m);
  assert.equal(cls.warnings.length, 1);
});

test('mermaid start-only links keep thick and dotted lines', () => {
  const { source } = fromMermaid('graph LR\nA <== B\nC <-.- D\n');
  assert.equal(
    source,
    'direction: right\n\nA -- B: [stroke-width: 3, tail: arrow]\nC -- D: [style: dotted, tail: arrow]\n',
  );
});

test('mermaid gantt skips accessibility lines without reading them as tasks', () => {
  const { source, warnings } = fromMermaid(
    'gantt\naccTitle: hi\naccDescr: there\ndateFormat YYYY-MM-DD\na :2024-01-01, 1d\n',
  );
  assert.match(source, /^ {2}t1 "a": 1d from 2024-01-01$/m);
  assert.deepEqual(
    warnings.map((w) => w.message),
    ['accessibility titles (accTitle, accDescr) are skipped'],
  );
});

test('json converts to yuhwa', () => {
  const { source, errors } = fromJSON({
    direction: 'down',
    classes: { svc: { color: 'blue' } },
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

test('json values cannot inject statements', () => {
  const { source, errors } = fromJSON({
    title: 'x\nevil -> pwned',
    classes: { 'hot\nevil': { color: 'red' }, ok: { 'note\nevil': 'x' } },
    nodes: [
      { id: 'a', label: 'A\nB', note: 'x]\nevil2 -> pwned', class: ['ok', 'b ad'] },
      { id: 'b', group: 'g\nevil' },
    ],
    edges: [{ from: 'a', to: 'b', tooltip: 'it\'s "fine"' }],
  });
  const d = parse(source);
  assert.deepEqual([...d.nodes.keys()].sort(), ['a', 'b']);
  assert.equal(d.settings.title, 'x\nevil -> pwned');
  assert.equal(d.nodes.get('a')!.props.note, 'x]\nevil2 -> pwned');
  assert.equal(d.nodes.get('a')!.label, 'A\nB');
  assert.equal(d.edges[0].props.tooltip, `it's "fine"`);
  assert.equal(errors.length, 4);
});

test('render detects the input format', () => {
  assert.equal(render('a -> b').format, 'yuhwa');
  assert.equal(render('graph TD\n a-->b').format, 'mermaid');
  assert.equal(render({ edges: [{ from: 'a', to: 'b' }] }).format, 'json');
  const other = toSource('zenuml\n A->B: hi');
  assert.equal(other.diagnostics[0].severity, 'error');
  assert.equal(render('sequenceDiagram\n A->>B: hi').format, 'mermaid');
});

test('mermaid detection skips front matter and ignores yuhwa look-alikes', async () => {
  const { isMermaid, isOtherMermaid } = await import('../src/convert/mermaid.ts');
  assert.ok(isMermaid('---\ntitle: X\n---\nflowchart LR\n  a --> b\n'));
  assert.equal(isOtherMermaid('timeline x "T" {\n}\n'), undefined);
  assert.equal(isOtherMermaid('pie -> chart\n'), undefined);
  assert.equal(isOtherMermaid('pie title Pets\n  "Dogs" : 3\n'), undefined);
  assert.ok(isMermaid('pie title Pets\n  "Dogs" : 3\n'));
  assert.equal(isOtherMermaid('zenuml\n A->B: hi\n'), 'zenuml');
  assert.ok(isMermaid('sankey-beta\n a,b,1\n'));
  assert.ok(isMermaid('C4Context\n title x\n'));
  const r = fromMermaid('---\ntitle: Flow\n---\nflowchart LR\n  a --> b\n');
  assert.match(r.source, /title: Flow/);
  assert.match(r.source, /a -> b/);
});

/** convert, parse, and fail on any yuhwa diagnostic */
function convert(src: string) {
  const r = fromMermaid(src);
  const d = parse(r.source);
  assert.deepEqual(
    d.diagnostics.map((x) => x.message),
    [],
    r.source,
  );
  return { ...r, d, warned: r.warnings.map((w) => w.message).join('\n') };
}

test('mermaid sequence converts to a sequence panel', () => {
  const { d, source, warned } = convert(`sequenceDiagram
  autonumber
  participant A as Alice
  actor B as Bob
  A->>+B: Hello<br/>Bob
  B-->>-A: Fine
  Note over A,B: both
  loop Every minute
    A-)B: ping
  end`);
  const p = d.panels[0];
  assert.equal(p.kind, 'sequence');
  assert.match(source, /\n {2}numbered: true\n/);
  assert.match(source, /participant A "Alice"/);
  assert.match(source, /B --> A: Fine/);
  assert.match(source, /note A, B: both/);
  assert.match(warned, /loop/);
});

test('mermaid sequence preserves literal message and note text when rendering', () => {
  const input = String.raw`sequenceDiagram
  Client->>API: Select tags [blue]
  Note over API: Save "report.csv" to C:\temp [red]
  API-->>Client: Response // served from cache
  Client->>API: Thanks`;
  const { source, warnings } = fromMermaid(input);
  assert.deepEqual(warnings, []);
  assert.match(source, /^  Client -> API: Thanks$/m);

  for (const diagram of [input, source]) {
    const { svg, diagnostics } = render(diagram);
    assert.deepEqual(diagnostics, []);
    assert.match(svg, /Select tags \[blue\]/);
    assert.match(svg, /Save &quot;report\.csv&quot; to C:\\temp \[red\]/);
    assert.match(svg, /Response \/\/ served from cache/);
  }
});

test('mermaid timeline, journey, pie and xychart convert to panels', () => {
  const tl = convert(`---
title: Social media
---
timeline
  section 2002-2004
    2002 : LinkedIn
    2004 : Facebook : Google
  section 2005
    2005 : YouTube`);
  assert.equal(tl.d.panels[0].kind, 'timeline');
  assert.equal(tl.d.panels[0].label, 'Social media');
  assert.match(tl.source, /^ {4}Google$/m);

  const pie = convert('pie showData\n  title Pets\n  "Dogs" : 386\n  "Cats" : 85\n');
  assert.equal(pie.d.panels[0].kind, 'chart');
  assert.equal(pie.d.panels[0].props.type, 'pie');
  assert.match(pie.source, /Dogs: 386/);

  const xy = convert(`xychart-beta
  title "Sales"
  x-axis [jan, feb, mar]
  bar [5000, 6000, 7500]
  line [5000, 6000, 7500]`);
  assert.equal(xy.d.panels[0].kind, 'chart');
  assert.match(xy.source, /jan/);
  // bars and lines stay apart
  assert.equal(xy.d.panels.length, 2);

  // series of one type share a chart under an axes line
  const multi = convert(`xychart-beta
  x-axis [jan, feb, mar]
  bar "North" [1, 2, 3]
  bar [4, 5]`);
  assert.equal(multi.d.panels.length, 1);
  assert.match(multi.source, /type: column/);
  assert.match(multi.source, /axes: jan, feb, mar\n\s+North: 1, 2, 3\n\s+Series 2: 4, 5, 0\n/);
  assert.deepEqual(
    multi.d.diagnostics.filter((x) => x.severity === 'error'),
    [],
  );
});

test('mermaid gitGraph converts to a git panel', () => {
  const { d, source } = convert(`gitGraph TB:
  commit id: "Alpha"
  branch develop order: 2
  checkout develop
  commit msg: "feat: x" type: HIGHLIGHT
  checkout main
  merge develop tag: "v2"`);
  assert.equal(d.panels[0].kind, 'git');
  assert.match(source, /direction: down/);
  assert.match(source, /branch develop \[order: 2\]/);
  assert.match(source, /merge develop \[.*tag: v2/);
});

test('mermaid stateDiagram converts to nodes and groups', () => {
  const { d, source } = convert(`stateDiagram-v2
  [*] --> Still
  Still --> Moving : push
  Moving --> [*]
  state fork_state <<fork>>
  Moving --> fork_state
  state Comp {
    [*] --> inner
    --
    other
  }
  fork_state --> Comp
  note right of Still : a note
  classDef bad fill:#f00,color:white
  class Moving bad`);
  assert.deepEqual(d.nodes.get('start')!.classes, ['state-start']);
  assert.ok(d.groups.has('Comp'));
  assert.equal(d.nodes.get('other')!.group, 'Comp');
  assert.ok(d.edges.some((e) => e.from === 'fork_state' && e.to === 'Comp_start'));
  assert.ok(d.edges.some((e) => e.from === 'Still' && e.label === 'push'));
  assert.match(source, /\.bad \[fill: #f00, text-color: white\]/);
  assert.doesNotMatch(source, /tone:/);
});

test('mermaid classDiagram and erDiagram convert to cards and tables', () => {
  const cls = convert(`classDiagram
  class Animal {
    <<interface>>
    +String name
    +eat(food) void
  }
  Animal <|-- Duck : extends
  Animal "1" *-- "many" Leg
  namespace Shapes {
    class Triangle
  }`);
  assert.ok(cls.d.nodes.has('Animal'));
  assert.equal(cls.d.nodes.get('Triangle')!.group, 'Shapes');
  assert.ok(cls.d.edges.some((e) => e.from === 'Animal' && e.to === 'Duck' && e.props.tail === 'open'));

  const er = convert(`erDiagram
  CUSTOMER ||--o{ ORDER : places
  CUSTOMER {
    string name PK "the name"
    int age
  }`);
  assert.ok(er.d.nodes.has('CUSTOMER'));
  assert.ok(er.d.edges.some((e) => e.from === 'CUSTOMER' && e.to === 'ORDER' && e.label === 'places'));
  assert.match(er.source, /\| string \| name \| PK \| the name \|/);
});

test('mermaid mindmap, gantt, quadrant and kanban convert to plugin panels', async () => {
  for (const n of ['gantt', 'quadrant', 'kanban']) {
    use((await import(`../src/plugins/${n}.ts`))[n]);
  }
  const mind = convert('mindmap\n  root((Ideas))\n    Origins\n      History\n    Tools\n      id1[Pen]\n');
  assert.equal(mind.d.panels[0].kind, 'mindmap');

  const gantt = convert(`gantt
  title Plan
  dateFormat YYYY-MM-DD
  section Build
    Design   :a1, 2024-01-01, 10d
    Code     :after a1, 20d
    Ship     :milestone, m1, 2024-02-01, 0d`);
  assert.equal(gantt.d.panels[0].kind, 'gantt');
  assert.match(gantt.source, /--- Build ---/);
  assert.match(gantt.source, /a1 "Design".*: 10d from 2024-01-01/);

  const quad = convert(`quadrantChart
  title Reach
  x-axis Low Reach --> High Reach
  y-axis Low --> High
  quadrant-1 Expand
  Campaign A: [0.3, 0.6]
  Campaign B: [0.45, 0.23] color: #ff3300`);
  assert.equal(quad.d.panels[0].kind, 'quadrant');
  assert.match(quad.source, /x-axis: Low Reach, High Reach/);
  assert.match(quad.source, /Campaign B \[#ff3300\] at 0.45 0.23/);

  const kan = convert(`kanban
  Todo
    [Write docs]
  id9[Ready]
    id8[Design grammar]@{ assigned: 'knsv', priority: 'High' }`);
  assert.equal(kan.d.panels[0].kind, 'kanban');
  assert.match(kan.source, /Design grammar \[owner: knsv, priority: high\]/);
});

test('mermaid types yuhwa cannot draw stay errors', () => {
  for (const src of ['zenuml\n A->B: hi', 'zenuml\n title x']) {
    const r = toSource(src);
    assert.equal(r.diagnostics[0]?.severity, 'error', src);
  }
});

test('mermaid: a node called title is no title; statement keywords get a new id', async () => {
  const { RESERVED } = await import('../src/convert/mermaid/util.ts');
  const { STATEMENT_KEYWORDS } = await import('../src/core/parse.ts');
  for (const kw of STATEMENT_KEYWORDS) {
    assert.ok(RESERVED.has(kw), `${kw} is not reserved`);
  }
  for (const line of ['title --> b', 'title[Box] --> b', 'title:::hot --> b', 'title & c --> b']) {
    const out = fromMermaid(`graph TD\n${line}`).source;
    assert.doesNotMatch(out, /^title:/m, line);
    assert.match(out, /^title\b.*-> b$/m, line);
  }
  assert.match(fromMermaid('graph TD\ntheme --> b').source, /^theme_ -> b$/m);
});

test('mermaid: statements on the header line are converted', () => {
  const r = toSource('graph LR; A-->B; B-->C');
  assert.equal(r.format, 'mermaid');
  assert.match(r.source, /^direction: right$/m);
  assert.match(r.source, /^A -> B\nB -> C$/m);
  assert.equal(toSource('a -> b').format, 'yuhwa');
});

test('mermaid: a keyword with or without -beta picks the same converter', async () => {
  const { fromMermaid } = await import('../src/convert/mermaid.ts');
  for (const [a, b] of [
    ['packet-beta\n0-7: "Head"\n', 'packet\n0-7: "Head"\n'],
    ['radar-beta\naxis a, b, c\ncurve x{1, 2, 3}\n', 'radar\naxis a, b, c\ncurve x{1, 2, 3}\n'],
    ['railroad-peg-beta\nr <- "a" / "b"\n', 'railroad-peg\nr <- "a" / "b"\n'],
  ]) {
    assert.equal(fromMermaid(a).source, fromMermaid(b).source);
  }
  assert.match(fromMermaid('railroad-peg-beta\nr <- "a" / "b"\n').source, /notation: peg/);
});

test('flowchart: names that sanitize alike stay separate nodes', () => {
  const { source } = fromMermaid('flowchart LR\n  a.b --> a_b');
  const diagram = parse(source);
  assert.equal(diagram.nodes.size, 2, source);
  assert.equal(diagram.edges.length, 1, source);
  assert.ok(
    diagram.edges.every((edge) => edge.from !== edge.to),
    source,
  );
});

test('converted titles keep " //" and quotes instead of reading them as a comment', () => {
  const title = 'Ops // nightly {x} "q"';
  const front = `---\ntitle: '${title}'\n---\n`;
  const sources = [
    fromMermaid(`${front}flowchart LR\n  a --> b`).source,
    fromMermaid(`${front}stateDiagram-v2\n  a --> b`).source,
    fromMermaid(`${front}classDiagram\n  class A`).source,
    fromMermaid(`${front}swimlane-beta\n  subgraph A\n    x\n  end`).source,
    fromSql('CREATE TABLE t (id int);', { title }).source,
    fromJSON({ title, nodes: [{ id: 'a' }] }).source,
  ];
  for (const source of sources) {
    assert.equal(parse(source).settings.title, title, source);
  }
  assert.equal(
    parse(fromMermaid('flowchart LR\n  title Ops // nightly\n  a --> b').source).settings.title,
    'Ops // nightly',
  );
});

test('json reports group cycles, duplicate groups, object settings and empty edge ends', () => {
  const cycle = fromJSON({
    groups: [
      { id: 'a', parent: 'b' },
      { id: 'b', parent: 'a' },
      { id: 'c', parent: 'c' },
    ],
  });
  assert.ok(cycle.errors.some((error) => error.includes('"a" is nested in itself')));
  assert.ok(cycle.errors.some((error) => error.includes('"c" is nested in itself')));
  const orphan = fromJSON({
    groups: [
      { id: 'a', parent: 'gone' },
      { id: 'b', parent: 'a' },
    ],
  });
  assert.deepEqual(orphan.errors, ['group "a" has unknown parent "gone"']);
  const twice = fromJSON({
    groups: [
      { id: 'g', label: 'One' },
      { id: 'g', label: 'Two' },
    ],
    nodes: [{ id: 'n', group: 'g' }],
  });
  assert.equal(twice.source.match(/\bn\b/g)?.length, 1, twice.source);
  assert.ok(twice.errors.some((error) => error.includes('"g" is declared twice')));
  const setting = fromJSON({ settings: { layout: { a: 1 } as never } });
  assert.doesNotMatch(setting.source, /object Object/);
  assert.ok(setting.errors.some((error) => error.includes('setting "layout"')));
  assert.ok(
    fromJSON({ edges: [{ from: [], to: 'b' }] }).errors.some((error) => error.includes('needs "from" and "to"')),
  );
});

test('mermaid gantt: a task named Title… is a title, and the tasks after it still convert', () => {
  const result = fromMermaid('gantt\n  Title page :t1, 2024-01-01, 1d\n  Body :t2, after t1, 2d\n');
  assert.deepEqual(result.warnings, []);
  assert.match(result.source, /t2 "Body": 2d after t1/);
});

test('mermaid quadrant: stroke-color does not become the point color', () => {
  const result = fromMermaid(
    'quadrantChart\n  Point B: [0.3, 0.6] color: #ff3300, stroke-color: #10f0f0\n  Point C: [0.5, 0.5] stroke-color: #10f0f0',
  );
  assert.match(result.source, /Point B \[#ff3300\] at 0.3 0.6/);
  assert.match(result.source, /Point C at 0.5 0.5/);
  assert.ok(result.warnings.some((warning) => warning.message.includes('stroke')));
});

test('class and state: names that sanitize alike stay separate', () => {
  const classes = parse(fromMermaid('classDiagram\n  class `a.b`\n  class `a_b`\n  `a.b` --> `a_b`').source);
  assert.equal(classes.nodes.size, 2);
  const states = parse(fromMermaid('stateDiagram-v2\n  "a.b" --> "a_b"').source);
  assert.equal(states.nodes.size, 2);
});
