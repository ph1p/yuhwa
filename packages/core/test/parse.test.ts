import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/index.ts';

const warnings = (src: string) => parse(src).diagnostics.map((d) => d.message);

test('nodes, labels, props and classes', () => {
  const d = parse(`.svc [color: blue]\napi "API" .svc [shape: hexagon, sub: "v2"]\n`);
  const n = d.nodes.get('api')!;
  assert.equal(n.label, 'API');
  assert.deepEqual(n.classes, ['svc']);
  assert.equal(n.props.shape, 'hexagon');
  assert.equal(n.props.sub, 'v2');
  assert.deepEqual(d.classes.svc, { color: 'blue' });
  assert.equal(d.diagnostics.length, 0);
});

test('edge chains declare implicit nodes', () => {
  const d = parse('a -> b -> c\n');
  assert.deepEqual([...d.nodes.keys()], ['a', 'b', 'c']);
  assert.ok(d.nodes.get('a')!.implicit);
  assert.equal(d.edges.length, 2);
  assert.equal(d.edges[0].from, 'a');
  assert.equal(d.edges[1].to, 'c');
});

test('edge operators set line style and heads', () => {
  const d = parse('a --> b\nb ..> c\nc <-> d\nd -- e\n');
  const [dashed, dotted, both, plain] = d.edges;
  assert.equal(dashed.line, 'dashed');
  assert.equal(dotted.line, 'dotted');
  assert.ok(both.startHead && both.endHead);
  assert.ok(!plain.endHead);
});

test('groups nest', () => {
  const d = parse('group outer "Outer" {\n  group inner {\n    x\n  }\n}\n');
  assert.equal(d.groups.get('inner')!.parent, 'outer');
  assert.equal(d.nodes.get('x')!.group, 'inner');
});

test('settings and layout block', () => {
  const d = parse(
    'direction: down\ntheme: midnight\na -> b\nlayout {\n  a at 10 20 size 120 60\n  a -> b via 50 60 exit right enter left label 4 -8\n}\n',
  );
  assert.equal(d.settings.direction, 'down');
  assert.equal(d.settings.theme, 'midnight');
  assert.deepEqual(d.layout.nodes.a, { x: 10, y: 20, w: 120, h: 60 });
  const e = d.layout.edges['a->b'];
  assert.deepEqual(e.via, [{ x: 50, y: 60 }]);
  assert.deepEqual(e.ports, ['right', 'left']);
  assert.deepEqual(e.label, { x: 4, y: -8 });
});

test('duplicate edges get distinct keys', () => {
  const d = parse('a -> b\na -> b\n');
  assert.notEqual(d.edges[0].key, d.edges[1].key);
});

test('reports errors with line numbers', () => {
  const d = parse('a -> b\ngroup x {\n');
  assert.ok(d.diagnostics.some((x) => x.severity === 'error'));
});

test('nodes in edge chains can be declared inline', () => {
  const d = parse(
    '.vip [color: red]\nuser "You" .vip [shape: circle] -> api "API" -> db "DB" [shape: cylinder]: reads\n',
  );
  const u = d.nodes.get('user')!;
  assert.equal(u.label, 'You');
  assert.deepEqual(u.classes, ['vip']);
  assert.equal(u.props.shape, 'circle');
  assert.ok(!u.implicit);
  assert.equal(d.nodes.get('api')!.label, 'API');
  assert.equal(d.nodes.get('db')!.props.shape, 'cylinder');
  assert.equal(d.edges.length, 2);
  assert.ok(d.edges.every((e) => e.label === 'reads' && !e.props.shape));
  assert.equal(d.diagnostics.length, 0);
});

test('edge labels and props follow a colon', () => {
  const d = parse('a -> b: add item [style: dashed]\nb -> c: "quoted: yes"\nc -> d: [flow: true]\n');
  assert.equal(d.edges[0].label, 'add item');
  assert.equal(d.edges[0].props.style, 'dashed');
  assert.equal(d.edges[1].label, 'quoted: yes');
  assert.equal(d.edges[2].label, undefined);
  assert.equal(d.edges[2].props.flow, 'true');
});

test('a stray string after an edge hints at the colon', () => {
  const d = parse('a -> b "x" "y"\n');
  assert.match(d.diagnostics[0].message, /colon/);
});

test('groups take classes; unknown classes on edges warn once', () => {
  const d = parse('.c [color: red]\ngroup g "G" .c [dashed] {\n  a\n}\na, b -> c: x .nope');
  assert.deepEqual(d.groups.get('g')!.classes, ['c']);
  assert.equal(d.groups.get('g')!.props.dashed, 'true');
  assert.deepEqual(
    d.diagnostics.map((x) => x.message),
    ['Unknown class ".nope"'],
  );
});

test('non-breaking space and BOM are whitespace', () => {
  const d = parse('﻿a -> b\n');
  assert.deepEqual([...d.nodes.keys()], ['a', 'b']);
  assert.equal(d.diagnostics.length, 0);
});

test('unquoted multi-word labels are an error with a fix', () => {
  const d = parse('Web Server -> db\n');
  const e = d.diagnostics.find((x) => x.severity === 'error');
  assert.match(e!.message, /looks like a label/);
  assert.match(parse('a b\n').diagnostics[0].message, /looks like a label/);
  assert.equal(parse('a, b\n').diagnostics.length, 0);
});

test('foreign syntax gets a pointed hint', () => {
  assert.match(parse('%% note\n').diagnostics[0].message, /start with \/\//);
  assert.match(parse('a -->|yes| b\n').diagnostics[0].message, /colon/);
  assert.match(parse('subgraph x\n').diagnostics[0].message, /group/);
  assert.match(parse('A[Web Server] -> b\n').diagnostics[0].message, /Mermaid node shapes: write A "Web Server"/);
});

test('eval findings: shapes in pipe labels, dotted labels, bare colors, dashed targets', () => {
  const first = (source: string) => parse(source).diagnostics[0]?.message;
  assert.equal(
    first('B -->|no| D((Fix bugs))\n'),
    'Edge labels go after a colon: write B -> D "Fix bugs" [circle]: no',
  );
  assert.match(first('A[Start] --> B{Ok?}\n')!, /solid --> is -> here/);
  const dotted = parse('orders -> kafka: order.created\n');
  assert.deepEqual(
    dotted.diagnostics.map((diagnostic) => diagnostic.message),
    ['".created" reads as a class: quote a label with a dot, orders -> kafka: "order.created"'],
  );
  assert.equal(dotted.edges[0].label, 'order.created');
  assert.match(first('.p [brand]\na .p\n')!, /a theme block adds one with color brand: #hex/);
  assert.match(first('a [bleu]\n')!, /did you mean "blue"/);
  assert.equal(first('x -> y [dashed]\n'), '[dashed] styles node "y". For the edge write: ... -> y: [dashed]');
  assert.equal(parse('y [dashed]\nx -> y [dashed]\n').diagnostics.length, 0);
  assert.equal(
    parse('theme t { fill: rgba(60, 50, 30, 0.10) }\n').diagnostics.filter((d) => /Mermaid/.test(d.message)).length,
    0,
  );
});

test('Mermaid habits get the yuhwa to write', () => {
  const hint = (source: string) =>
    parse(source + '\n')
      .diagnostics.map((d) => d.message)
      .join('\n');
  const cases: [string, string][] = [
    ['A[Label] --> B', 'write A "Label"'],
    ['C((Hub))', 'write C "Hub" [circle]'],
    ['E([Pill])', 'write E "Pill" [pill]'],
    ['A(Round)', 'write A "Round"'],
    ['G[/In/]', 'write G "In" [parallelogram]'],
    ['H{{Hex}}', 'write H "Hex" [hexagon]'],
    ['A -->|yes| B', 'write A -> B: yes'],
    ['a -- yes --> b', 'write a -> b: yes'],
    ['a -. maybe .-> b', 'write a ..> b: maybe'],
    ['a == sure ==> b', 'write a => b: sure'],
    ['A --- B', 'write a -- b'],
    ['style a fill:#f00,stroke-width:4px', 'write a [fill: #f00, stroke-width: 4]'],
    ['classDef svc fill:#9f6,color:#fff;', 'write .svc [fill: #9f6, text-color: #fff]'],
    ['class a,b svc', 'write a .svc, b .svc'],
    ['click a "https://x.dev"', 'write a [link: https://x.dev]'],
    ['linkStyle 0 stroke:red', 'edge props go after the colon'],
  ];
  for (const [source, fix] of cases) {
    assert.ok(hint(source).includes(fix), `${source}: ${hint(source)}`);
  }
  // yuhwa forms stay quiet
  for (const source of ['a[bold] -> b', 'style -> class', 'a -- b', 'def box(t) {\n  $t\n}\nbox(Hi)']) {
    assert.deepEqual(hint(source), '', source);
  }
  assert.match(hint('svc(api)'), /Unknown component "svc"/);
});

test('settings: unknown keys and values warn with suggestions', () => {
  assert.match(parse('direciton: down\n').diagnostics[0].message, /direction/);
  assert.match(parse('direction: sideways\n').diagnostics[0].message, /Unknown direction/);
  assert.match(parse('theme: midnite\n').diagnostics[0].message, /midnight/);
  assert.equal(parse('direction: down\ntheme: midnight\n').diagnostics.length, 0);
});

test('a trailing lowercase string on a new target hints at the edge label', () => {
  assert.match(parse('a -> b "calls"\n').diagnostics[0].message, /For an edge label write: \.\.\. -> b: calls/);
  assert.equal(parse('a -> b "Billing API"\na -> c "calls" [box]\na "x" -> d "y"\n').diagnostics.length, 0);
});

test('a node and a group with one name warn once', () => {
  const d = parse('group core {\n  api\n}\nweb -> core\nweb -> core: again\n');
  assert.deepEqual(
    d.diagnostics.map((x) => [x.line, x.message.slice(0, 35)]),
    [[4, '"core" is both a node and a group. ']],
  );
});

test('imports only read .yu files, whatever the resolver', () => {
  const d = parse('import "./keys.txt"\n', { resolve: () => 'x' });
  assert.match(d.diagnostics[0].message, /imports must be \.yu files/);
});

test('the older .yuhwa extension still imports', () => {
  const d = parse('import "./old.yuhwa"\na -> x\n', { resolve: () => 'x "X"' });
  assert.deepEqual(d.diagnostics, []);
  assert.ok(d.nodes.has('x'));
});

test('`//` is the only comment; `#` lines are errors', () => {
  const d = parse('// head\na -> b // trailing\nc [link: https://x.dev/a] // after a url\na -> d: and//or\n');
  assert.deepEqual(d.diagnostics, []);
  assert.deepEqual([...d.nodes.keys()], ['a', 'b', 'c', 'd']);
  assert.equal(d.nodes.get('c')!.props.link, 'https://x.dev/a');
  assert.equal(d.edges.at(-1)!.label, 'and//or');
  const h = parse('# old comment\n  #\na\n');
  assert.deepEqual(
    h.diagnostics.map((x) => [x.line, x.severity]),
    [
      [1, 'error'],
      [2, 'error'],
    ],
  );
  assert.match(h.diagnostics[0].message, /Comments start with "\/\/"/);
  // a hex color on its own is not a comment
  assert.deepEqual(parse('$c: #fff\na [fill: $c]\n').diagnostics, []);
});

test('an edge to a misspelled node id warns with the declared id', () => {
  const warns = (src: string) => parse(src).diagnostics.filter((d) => /only used in edges/.test(d.message));
  const [w] = warns('api "API"\napi -> dbb\ndb "Postgres"\n');
  assert.equal(w.line, 2);
  assert.match(w.message, /did you mean "db"\?/);
  // series, short ids and edges-only diagrams stay quiet
  assert.equal(warns('s1 "One"\ns1 -> s2\n').length, 0);
  assert.equal(warns('a "A"\na -> b\n').length, 0);
  assert.equal(warns('api -> dbb\napi -> db\n').length, 0);
  assert.equal(warns('db "DB"\napi -> dbb\ndbb "Cache"\n').length, 0);
});

test('export and class warnings point at the line that wrote them', () => {
  const at = (src: string, msg: string) => parse(src).diagnostics.find((x) => x.message.includes(msg))?.line;
  assert.equal(at('a\nb\nexport zz\n', 'export: "zz"'), 3);
  assert.equal(at('a\nb\na -> b .nope\n', '.nope'), 3);
  assert.equal(at('a\nb\na -> b: x .nope\n', '.nope'), 3);
  assert.equal(at('a\n\ngroup g .nope {\n  a\n}\n', '.nope'), 3);
  // one warning per line and class, not one per node or edge
  assert.equal(parse('a, b .nope\nc .nope\n').diagnostics.filter((x) => x.message.includes('.nope')).length, 2);
});

test('a node prop warning points at the line that wrote the prop', () => {
  const at = (src: string, msg: string) => parse(src).diagnostics.find((x) => x.message.includes(msg))?.line;
  assert.equal(at('a\nb\na -> b [bogus: 1]\n', '"bogus"'), 3);
  assert.equal(at('a [bogus: 1]\n\na [shape: box]\n', '"bogus"'), 1);
  assert.equal(at('a [shape: box]\n  bogus: 2\n', '"bogus"'), 2);
  assert.equal(at('a\nb\nc\na -> b [below: c, right-of: c]\n', 'right-of'), 4);
});

test('id: Label declares a node, the way most people sketch one', () => {
  const d = parse(
    '.svc [color: blue]\nweb: Web App [cylinder]\napi: "Billing API" .svc\ndb: {shape: cylinder}\nweb -> api\n',
  );
  assert.deepEqual(d.diagnostics, []);
  assert.equal(d.nodes.get('web')?.label, 'Web App');
  assert.equal(d.nodes.get('web')?.props.shape, 'cylinder');
  assert.equal(d.nodes.get('api')?.label, 'Billing API');
  assert.equal(d.nodes.get('db')?.props.shape, 'cylinder');
  // inside a group too, next to the group's own props
  const g = parse('group cloud {\n  label: AWS\n  web: Web App\n}\n');
  assert.deepEqual(g.diagnostics, []);
  assert.equal(g.nodes.get('web')?.label, 'Web App');
  // a typo of a setting still warns instead of becoming a node
  assert.match(parse('direciton: down\n').diagnostics[0].message, /direction/);
  assert.equal(parse('direciton: down\n').nodes.size, 0);
  // so does a node prop written as a top-level line
  const c = parse('color: red\n');
  assert.equal(c.nodes.size, 0);
  assert.match(c.diagnostics[0].message, /"color" is a prop: put it in brackets after a node, e.g. a \[color: red\]/);
});

test('shape=cylinder reads as shape: cylinder', () => {
  const d = parse('db [shape=cylinder, color=red]\n');
  assert.deepEqual(d.diagnostics, []);
  assert.equal(d.nodes.get('db')?.props.shape, 'cylinder');
});

test('Mermaid shapes and label props get a rewrite in yuhwa', () => {
  const m = parse('A[Start] --> B{Ok?}\nC((Hub)) --> D[(Store)]\n').diagnostics.map((x) => x.message);
  assert.match(m[0], /write A "Start", B "Ok\?" \[diamond\]/);
  assert.match(m[1], /C "Hub" \[circle\], D "Store" \[cylinder\]/);
  assert.match(parse('"Web Server" -> db\n').diagnostics[0].message, /write web_server "Web Server"/);
  assert.match(
    parse('a [label: Web]\n').diagnostics[0].message,
    /"label" is not a prop. A label follows the id in quotes: id "Web"/,
  );
});

test('every keyword the LSP knows is one the parser reads', async () => {
  const { STATEMENT_KEYWORDS } = await import('../src/core/parse.ts');
  const { LAYOUT_KEYWORDS } = await import('../src/core/statements.ts');
  const statements: Record<string, string> = {
    group: 'group g {\n  a\n}',
    import: 'import "x.yu"',
    export: 'a\nexport a',
    layout: 'a\nlayout {\n}',
    def: 'def box(x) {\n  $x\n}',
    theme: 'theme t extends paper',
  };
  assert.deepEqual(Object.keys(statements), STATEMENT_KEYWORDS);
  for (const [kw, src] of Object.entries(statements)) {
    const d = parse(src, { resolve: () => 'x' });
    assert.ok(!d.nodes.has(kw), `${kw} became a node`);
    assert.deepEqual(d.diagnostics, [], kw);
  }
  const layout: Record<string, string> = {
    at: 'a at 10 20',
    size: 'a size 100 40',
    via: 'a -> b via 10 10',
    exit: 'a -> b exit top',
    enter: 'a -> b enter bottom',
    rank: 'rank: a, b',
    align: 'align top: a, b',
    label: 'a -> b label 4 4',
    edge: 'a -> b edge 2 via 10 10',
    by: 'p row by 4',
  };
  assert.deepEqual(Object.keys(layout), LAYOUT_KEYWORDS);
  for (const [kw, line] of Object.entries(layout)) {
    assert.deepEqual(parse(`a -> b\nlayout {\n  ${line}\n}`).diagnostics, [], kw);
  }
});

test('habits from other tools get a fix: Graphviz attributes, # comments, one-line group labels', () => {
  const msg = (src: string) => parse(src).diagnostics.map((x) => x.message);
  assert.match(msg('api -> db label="reads"\n')[0], /Graphviz syntax: write a -> b: reads/);
  assert.match(msg('a -> b color=red\n')[0], /write a -> b: \[color: red\]/);
  assert.match(msg('a label="API"\n')[0], /write a "API"/);
  assert.match(msg('group g "G" { # members\n}\n')[0], /Comments start with "\/\/"/);
  assert.match(msg('a -> b # note\n')[0], /Comments start with "\/\/"/);
  assert.match(msg('a "A" # note\n')[0], /Comments start with "\/\/"/);
  assert.match(msg('group g { a "API" }\n')[0], /one-line group lists ids only/);
  assert.deepEqual(msg('group g { a, b }\n'), []);
});

test('lint checks every color prop and lets CSS through', () => {
  const w = warnings(
    'a [fill: blah, text-color: wat, sub-color: nope]\na -> b: x [label-fill: zz]\ngroup g [stroke: qq] {\n  c\n}\n' +
      'sequence s {\n  background: yy\n  a -> b: hi\n}\n',
  );
  for (const k of ['fill', 'text-color', 'sub-color', 'label-fill', 'stroke', 'background']) {
    assert.ok(
      w.some((m) => m.startsWith(`Unknown ${k} `)),
      `${k}: ${w.join('\n')}`,
    );
  }
  const ok = warnings(
    'a [fill: none, stroke: currentColor, text-color: var(--ink), sub-color: rgb(1,2,3), body-color: white]\na -> b: x [text-color: blue-600, label-fill: transparent]\n',
  );
  assert.deepEqual(ok, []);
});

test('lint suggests close matches for props and values', () => {
  const w = warnings('a [color: bleu, shpe: box]\na -> b: [sytle: dashed]\nc [bold: yes]\n');
  assert.ok(
    w.some((m) => m.includes('Unknown color "bleu" (did you mean "blue"?)')),
    w.join('\n'),
  );
  assert.ok(w.some((m) => m.includes('"shpe" (did you mean "shape"?)')));
  assert.ok(w.some((m) => m.includes('"sytle" (did you mean "style"?)')));
  assert.ok(w.some((m) => m.includes('bold expects true or false')));
});

test('lint is quiet for valid source', () => {
  assert.deepEqual(
    warnings(
      '.s [color: blue, style: dashed]\na "A" .s [shape: cylinder, bold]\na -> b: x .s [flow: true, head: dot]\n',
    ),
    [],
  );
});

test('an imported panel names the file it is written in, under its id there', () => {
  const files: Record<string, string> = {
    'boards/board.yu': 'kanban work "Work" {\n  Todo\n    - write\n}\n',
    'wrap.yu': 'import "./boards/board.yu"\n',
  };
  const resolve = (path: string) => files[path];
  const whole = parse('import "./wrap.yu"\n', { file: 'main.yu', resolve });
  assert.deepEqual(whole.panels[0].home, { file: 'boards/board.yu', id: 'work' });
  assert.equal(whole.panels[0].ref, undefined);
  const picked = parse('import work as tasks from "./boards/board.yu"\n', { file: 'main.yu', resolve });
  assert.equal(picked.panels[0].id, 'tasks');
  assert.deepEqual(picked.panels[0].home, { file: 'boards/board.yu', id: 'work' });
  // its own panels have none
  assert.equal(parse(files['boards/board.yu']).panels[0].home, undefined);
});
