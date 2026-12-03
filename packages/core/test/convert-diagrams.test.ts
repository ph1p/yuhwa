import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromMermaid, parse, render } from '../src/index.ts';
import { agentflow } from '../src/convert/mermaid/agentflow.ts';
import { c4Args, c4Dynamic } from '../src/convert/mermaid/c4.ts';
import type { Ctx, Line } from '../src/convert/mermaid/util.ts';

/** converts, renders, and fails on any error the yuhwa source has */
function convert(mermaid: string) {
  const { source, warnings } = fromMermaid(mermaid);
  const { svg, diagnostics } = render(source);
  const errors = diagnostics.filter((d) => d.severity === 'error');
  assert.deepEqual(errors, [], `${source}\n${errors.map((e) => `${e.line}: ${e.message}`).join('\n')}`);
  assert.match(svg, /^<svg/);
  return { source, warnings: warnings.map((w) => w.message), diagnostics };
}

const has = (list: string[], part: string) =>
  assert.ok(
    list.some((m) => m.includes(part)),
    `no warning with "${part}":\n${list.join('\n')}`,
  );

/** runs a converter directly, with the header text Mermaid would pass */
function run(conv: (lines: Line[], ctx: Ctx) => string[], body: string, header = '') {
  const warnings: string[] = [];
  const lines = body
    .split('\n')
    .map((t, i) => ({ text: t.trim(), line: i + 2, indent: t.length - t.trimStart().length }))
    .filter((l) => l.text);
  const out = conv(lines, {
    header,
    warn: (_, m) => warnings.push(m),
    warnOnce: (_, __, m) => warnings.push(m),
  });
  return { source: out.join('\n'), warnings };
}

test('person and actor shapes render without diagnostics', () => {
  for (const shape of ['person', 'actor', 'stickman']) {
    const { svg, diagnostics } = render(`a "Customer" [shape: ${shape}]\nb\na -> b\nb -> a`);
    assert.deepEqual(diagnostics, [], shape);
    assert.match(svg, /Customer/);
  }
});

test('the person shape is taller than its label needs, for the head', () => {
  const svgBox = render('a "A" [shape: box]').svg;
  const svgPerson = render('a "A" [shape: person]').svg;
  const height = (svg: string) => Number(svg.match(/viewBox="[^"]* [^"]* [^"]* ([\d.]+)"/)?.[1]);
  assert.ok(height(svgPerson) > height(svgBox) + 20);
});

test('architecture: services, groups and side-pinned edges', () => {
  const { source, warnings } = convert(`architecture-beta
    group api(cloud)[API]
    service db(database)[Database] in api
    service disk(disk)[Storage] in api
    service server(server)[Server] in api
    junction j in api
    db:L -- R:server
    disk:T -- B:server
    server:R --> L:j`);
  assert.match(source, /group api "☁️ API"/);
  assert.match(source, /db "Database"/);
  // icons become emoji, the side pins become placement and exit/enter
  assert.match(source, /db "Database" \[icon: 🗄️\]/);
  assert.match(source, /server "Server" \[icon: 🖥️, left-of: db\]/);
  assert.match(source, /server -- db: \[exit: right, enter: left\]/);
  assert.match(source, /j "" \.junction/);
  assert.deepEqual(warnings, []);
});

test('architecture: a left-of edge puts the target on the right', () => {
  const { source } = convert(`architecture-beta
    service a(server)[A]
    service b(server)[B]
    a:R -- L:b`);
  assert.match(source, /b "B" \[icon: 🖥️, right-of: a\]/);
  assert.match(source, /a -- b: \[exit: right, enter: left\]/);
});

test('architecture: group edges are approximated with a warning', () => {
  const { warnings } = convert(`architecture-beta
    group g1[One]
    group g2[Two]
    service a(server)[A] in g1
    service b(server)[B] in g2
    a{group}:R -- L:b{group}`);
  has(warnings, 'group');
});

test('block: a grid of nodes becomes layout pins', () => {
  const { source } = convert('block-beta\ncolumns 3\na b c\nd e f');
  assert.match(source, /layout \{/);
  const pins = [...source.matchAll(/^\s*(\w) at (\d+) (\d+)/gm)].map((m) => [m[1], +m[2], +m[3]]);
  assert.equal(pins.length, 6);
  const [a, b, , d] = pins;
  assert.equal(a[2], b[2], 'a and b share a row');
  assert.equal(a[1], d[1], 'a and d share a column');
  assert.ok(d[2] > a[2]);
});

test('block: spans, spaces, nested blocks and edges', () => {
  const { source, warnings } = convert(`block-beta
  columns 3
  a["Wide"]:2 space
  block:inner:2
    columns 2
    x y
  end
  z
  a --> x
  y --> inner
  arrow<["go"]>(right)
  q --> z`);
  assert.match(source, /group inner/);
  assert.match(source, /a -> x/);
  assert.match(source, /\.arrow \[shape: text/);
  has(warnings, 'first node');
  has(warnings, 'arrow');
  has(warnings, 'not in a block');
});

test('block: direction and unclosed blocks warn', () => {
  const { warnings } = convert('block\ndirection LR\nblock:b\na');
  has(warnings, 'direction');
  has(warnings, 'not closed');
});

test('c4Args splits on commas outside quotes and reads $named args', () => {
  const { pos, named } = c4Args('a, "B, c", $tags="x", $link="y"');
  assert.deepEqual(pos, ['a', 'B, c']);
  assert.equal(named.get('tags'), 'x');
  assert.equal(named.get('link'), 'y');
});

test('C4Context: people, systems, boundaries and relationships', () => {
  const { source, warnings } = convert(`C4Context
  title Banking
  Enterprise_Boundary(b0, "Bank") {
    Person(cust, "Customer", "A customer")
    System(sys, "Internet Banking", "Lets customers pay")
    SystemDb_Ext(main, "Mainframe")
  }
  Rel(cust, sys, "Uses", "HTTPS")
  BiRel(sys, main, "Syncs")
  UpdateElementStyle(cust, $bgColor="grey")
  UpdateRelStyle(cust, sys, $lineColor="blue")
  UpdateLayoutConfig($c4ShapeInRow="3")`);
  assert.match(source, /title: "Banking"/);
  assert.match(source, /group b0 "Bank \[Enterprise\]" \.c4-boundary/);
  assert.match(source, /cust "Customer" \.c4-person/);
  assert.match(source, /\.c4-person \[shape: person/);
  assert.match(source, /main "Mainframe" \.c4-system \.c4-ext \.c4-db/);
  assert.match(source, /cust -> sys: Uses \[caption: "\[HTTPS\]"\]/);
  assert.match(source, /sys <-> main: Syncs/);
  assert.match(source, /fill: grey/);
  has(warnings, 'UpdateRelStyle');
  has(warnings, 'UpdateLayoutConfig');
});

test('C4Container and C4Component show the technology', () => {
  const { source } = convert(`C4Container
  Container(web, "Web App", "React", "The UI")
  ContainerQueue(q, "Queue", "Kafka")
  Rel_R(web, q, "Publishes")`);
  assert.match(source, /\[Container: React\]\\nThe UI/);
  assert.match(source, /\.c4-queue/);
  assert.match(source, /exit: right, enter: left/);
  convert(`C4Component
  Component(c, "Signer", "Rust")
  Rel_Back(c, d, "Calls")`);
});

test('C4Deployment: nested deployment nodes become groups', () => {
  const { source } = convert(`C4Deployment
  Deployment_Node(dc, "Data center", "Ubuntu"){
    Deployment_Node(tom, "Tomcat", "8.x"){
      Container(api, "API", "Java")
    }
  }`);
  assert.match(source, /group dc "Data center \[Ubuntu\]"/);
  assert.match(source, /group tom "Tomcat \[8\.x\]"/);
});

test('C4Dynamic numbers its relationships', () => {
  const body = `Person(a, "A")
  System(b, "B")
  Rel(a, b, "Logs in")
  Rel(b, a, "Replies")`;
  const { source } = run(c4Dynamic, body);
  assert.match(source, /a -> b: "1: Logs in"|a -> b: 1: Logs in/);
  assert.match(source, /b -> a: "2: Replies"|b -> a: 2: Replies/);
  // RelIndex numbers a plain C4 diagram too, with its own index
  const idx = convert(`C4Dynamic\n${body.split('\n').slice(0, 2).join('\n')}\nRelIndex(7, a, b, "Seventh")`);
  assert.match(idx.source, /7: Seventh/);
});

test('C4: undeclared elements and dropped args warn', () => {
  const { warnings } = convert('C4Context\nPerson(a, "A", $sprite="x")\nRel(a, ghost, "Hi")');
  has(warnings, 'not declared');
  has(warnings, '$sprite');
});

test('requirementDiagram: cards with fields and labelled relationships', () => {
  const { source, warnings } = convert(`requirementDiagram
    requirement test_req {
    id: 1
    text: the test text.
    risk: high
    verifymethod: test
    }
    performanceRequirement "test req3" {
    id: 1.2
    }
    element test_entity {
    type: simulation
    docRef: reqs/test
    owner: me
    }
    test_entity - satisfies -> test_req
    test_req - contains -> "test req3"
    test_req <- copies - test_entity
    test_req - blesses -> test_entity`);
  assert.match(source, /meta: "«Requirement»"/);
  assert.match(source, /meta: "«Performance Requirement»"/);
  assert.match(source, /\*Risk:\* high/);
  assert.match(source, /\*Doc ref:\* reqs\/test/);
  assert.match(source, /test_entity -> test_req: "«satisfies»" \[dashed\]/);
  assert.match(source, /test_req -> test_req3: "«contains»"$/m);
  assert.match(source, /test_entity -> test_req: "«copies»" \[dashed\]/);
  has(warnings, 'owner');
  has(warnings, 'blesses');
});

test('requirementDiagram: undeclared ends and direction', () => {
  const { source, warnings } = convert(
    'requirementDiagram\ndirection LR\nrequirement r {\nid: 1\n}\nr - traces -> ghost',
  );
  assert.match(source, /direction: right/);
  has(warnings, 'not declared');
});

test('usecase: actors, use cases, boundary, include and extend', () => {
  const { source, warnings } = convert(`usecase-beta
  actor Customer
  actor Clerk("Bank clerk")@{ business: true } <<Employee>>
  systemBoundary shop["Online shop"]@{ type: package }
    Browse("Browse catalog")
    Checkout("Check out")
    Pay("Pay")
  end
  Customer --> Browse
  Checkout ..> : include Pay
  Coupon("Apply coupon") ..> : extend Checkout
  Clerk --|> Customer
  note for Checkout "Needs a session"`);
  assert.match(source, /\.uc-actor \[shape: actor/);
  assert.match(source, /group shop "Online shop" \.uc-boundary/);
  assert.match(source, /Checkout --> Pay: "«include»"/);
  assert.match(source, /Coupon --> Checkout: "«extend»"/);
  assert.match(source, /Clerk -> Customer: \[head: open\]/);
  assert.match(source, /sub: "«Employee»"/);
  assert.match(source, /note1 "Needs a session" \.uc-note/);
  has(warnings, 'business');
  has(warnings, 'package');
});

test('usecase: JSON cards, edge ids and edge styles', () => {
  const { source, warnings } = convert(`usecase-beta
  actor A
  U("Use")
  A e1@--> U
  e1@{ animate: true }
  style e1 stroke:red
  json order@{ "id": 42, "items": [{"name": "book"}] }
  json bad@{ nope }`);
  assert.match(source, /A -> U: \[animate\]/);
  assert.match(source, /order "order" \.uc-json \{/);
  assert.match(source, /items\[0\]\.name \|\| book/);
  has(warnings, 'styles on edges');
  has(warnings, 'not valid JSON');
});

const FLOW = `agentflow-beta LR
  connector gh["GitHub"]@{ protocol: "mcp", endpoint: "https://api.github.com" }
  global
    start["Ticket in"]@{ shape: input }
  end
  flow triage["Triage"]
    classify["Classify"]@{ shape: task, model: "opus" }
    decide["Bug?"]@{ shape: decision }
  end
  flow fix["Fix"]
    lookup["Search"]@{ shape: tool, connectorRef: gh }
    act["Open issue"]@{ shape: action }
  end
  start --> classify --> decide
  decide -- yes --> lookup
  lookup -.- act
  act --x start
  triage@{ view: collapsed, algorithm: elk }`;

test('agentflow: flows, shapes, chained and labelled edges', () => {
  const { source, warnings } = convert(FLOW);
  assert.match(source, /direction: right/);
  assert.match(source, /group triage "Triage" \.af-collapsed \{/);
  assert.match(source, /start "Ticket in" \[shape: parallelogram\]/);
  assert.match(source, /decide "Bug\?" \[shape: diamond\]/);
  assert.match(source, /act "Open issue" \[shape: hexagon\]/);
  assert.match(source, /start -> classify\n\s*classify -> decide/);
  assert.match(source, /decide -> lookup: yes/);
  assert.match(source, /lookup -- act: \[dotted\]/);
  assert.match(source, /act -> start: \[head: bar/);
  assert.match(source, /gh "GitHub" \.af-connector \[sub: "https:\/\/api\.github\.com"\]/);
  // connectorRef links the tool to its connector
  assert.match(source, /lookup -- gh: \[dotted\]/);
  assert.match(source, /tooltip: "model: opus"/);
  has(warnings, 'collapsed');
  has(warnings, 'algorithm');
  has(warnings, 'tool shape');
  has(warnings, 'tooltips');
});

test('agentflow: plain header, unknown shapes and open flows warn', () => {
  const { source, warnings } = run(agentflow, 'flow f["F"]\na["A"]@{ shape: blob }\na --> b', 'XX');
  assert.match(source, /direction: down/);
  assert.match(source, /group f "F" \{\n\s*a "A"\n\s*b\n/);
  has(warnings, 'direction "XX"');
  has(warnings, 'blob');
  has(warnings, 'not closed');
  assert.deepEqual(
    parse(source).diagnostics.filter((d) => d.severity === 'error'),
    [],
  );
});

test('agentflow: multi-line metadata is joined', () => {
  const { source } = convert(`agentflow-beta
  a["Agent"]@{
    shape: task,
    description: "Plans the work"
  }
  a --> b`);
  assert.match(source, /tooltip: "description: Plans the work"/);
});

test('C4Dynamic through fromMermaid numbers plain Rel lines', () => {
  const { source } = convert('C4Dynamic\nPerson(a, "A")\nSystem(b, "B")\nRel(a, b, "Logs in")');
  assert.match(source, /1: Logs in/);
});

test('agentflow without -beta converts', () => {
  const { source } = convert('agentflow LR\nflow f["F"]\n  a["A"]@{ shape: task }\nend');
  assert.match(source, /group f/);
});

test('railroad-abnf-beta reads ABNF from the keyword alone', () => {
  const { source } = convert('railroad-abnf-beta\nrule = "a" "b"');
  assert.match(source, /notation: abnf/);
});

test('mermaid panels: quoted names keep their quotes and backslashes', () => {
  const name = 'say "hi" [x] a\\b';
  const cases: [string, (d: any) => string][] = [
    [`packet\n0-7: "${name.replace(/"/g, '&quot;')}"\n`, (d) => d.fields[0].label],
    [`treemap-beta\n"${name.replace(/"/g, '&quot;')}"\n  "c": 3\n`, (d) => d.roots[0].name],
    [`ishikawa\n  E\n  - ${name}\n`, (d) => d.children[0].text],
  ];
  for (const [m, pick] of cases) {
    const { source } = convert(m);
    assert.equal(pick(parse(source).panels[0].data), m.startsWith('ishikawa') ? `- ${name}` : name, source);
  }
});
