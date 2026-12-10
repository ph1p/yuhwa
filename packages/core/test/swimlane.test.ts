import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, layout, render, fromMermaid } from '../src/index.ts';
import type { LaidGroup, Layout } from '../src/index.ts';

const lanesOf = (L: Layout): LaidGroup[] =>
  L.groups.filter((g) => g.lane).sort((a, b) => a.lane!.index - b.lane!.index);

const inside = (b: { x: number; y: number; w: number; h: number }, g: LaidGroup) =>
  b.x >= g.x - 0.5 && b.y >= g.y - 0.5 && b.x + b.w <= g.x + g.w + 0.5 && b.y + b.h <= g.y + g.h + 0.5;

const errors = (src: string) => parse(src).diagnostics.filter((d) => d.severity === 'error');
const warnings = (src: string) => parse(src).diagnostics.filter((d) => d.severity === 'warning');

const SALES = `direction: right
group sales "Sales" [lane] {
  lead "New lead"
  offer "Offer"
}
group ops "Operations" [lane] {
  check "Credit check"
  ship "Ship"
}
group billing "Billing" [lane] {
  invoice "Invoice"
}
lead -> check -> offer -> ship -> invoice
`;

/** lanes touch, share one extent on the rank axis and keep their declared order */
function assertBands(L: Layout, across: boolean, ids: string[]) {
  const lanes = lanesOf(L);
  assert.deepEqual(
    lanes.map((g) => g.id),
    ids,
  );
  for (let i = 1; i < lanes.length; i++) {
    const [a, b] = [lanes[i - 1], lanes[i]];
    if (across) {
      assert.equal(a.y + a.h, b.y, `${a.id} and ${b.id} touch`);
      assert.equal(a.x, b.x);
      assert.equal(a.w, b.w);
    } else {
      assert.equal(a.x + a.w, b.x, `${a.id} and ${b.id} touch`);
      assert.equal(a.y, b.y);
      assert.equal(a.h, b.h);
    }
  }
  for (const n of L.nodes.values()) {
    const lane = lanes.find((g) => g.id === n.decl.group);
    if (lane) {
      assert.ok(inside(n, lane), `${n.id} sits inside ${lane.id}`);
    }
  }
  return lanes;
}

test('[lane] makes a top-level group a lane', () => {
  const L = layout(parse(SALES));
  const lanes = assertBands(L, true, ['sales', 'ops', 'billing']);
  assert.ok(lanes.every((g) => g.lane!.side === 'left' && g.lane!.count === 3));
  assert.deepEqual(errors(SALES), []);
});

test('lanes run across with direction right and down with direction down', () => {
  assertBands(layout(parse(SALES)), true, ['sales', 'ops', 'billing']);
  const down = layout(parse(SALES.replace('direction: right', 'direction: down')));
  const lanes = assertBands(down, false, ['sales', 'ops', 'billing']);
  assert.ok(lanes.every((g) => g.lane!.side === 'top'));
});

test('lanes keep their order with direction left and up', () => {
  assertBands(layout(parse(SALES.replace('direction: right', 'direction: left'))), true, ['sales', 'ops', 'billing']);
  assertBands(layout(parse(SALES.replace('direction: right', 'direction: up'))), false, ['sales', 'ops', 'billing']);
});

test('lanes keep their declared order even when the edges suggest another', () => {
  const src = `direction: right
lanes: true
group c "C" {
  z
}
group a "A" {
  x
}
group b "B" {
  y
}
x -> y -> z
`;
  assertBands(layout(parse(src)), true, ['c', 'a', 'b']);
});

test('lanes span every rank, also where a lane has no member', () => {
  const L = layout(parse(SALES));
  const lanes = lanesOf(L);
  const xs = [...L.nodes.values()].map((n) => [n.x, n.x + n.w]).flat();
  for (const g of lanes) {
    assert.ok(g.x <= Math.min(...xs) && g.x + g.w >= Math.max(...xs), `${g.id} spans the diagram`);
  }
});

test('the header strip sits in front of every node', () => {
  const L = layout(parse(SALES));
  for (const g of lanesOf(L)) {
    assert.ok((g.header ?? 0) > 0);
    for (const n of L.nodes.values()) {
      assert.ok(n.x >= g.x + g.header!, `${n.id} clears the header of ${g.id}`);
    }
  }
  const down = layout(parse(SALES.replace('direction: right', 'direction: down')));
  for (const g of lanesOf(down)) {
    for (const n of down.nodes.values()) {
      assert.ok(n.y >= g.y + g.header!, `${n.id} clears the header of ${g.id}`);
    }
  }
});

test('lanes: true turns every top-level group into a lane, and lane: false opts out', () => {
  const src = `lanes: true
group a "A" {
  x
  group inner "Inner" {
    y
  }
}
group b "B" {
  z
}
x -> z
`;
  const d = parse(src);
  assert.deepEqual(
    lanesOf(layout(d)).map((g) => g.id),
    ['a', 'b'],
  );
  const off = layout(parse(src.replace('group b "B" {', 'group b "B" [lane: false] {')));
  assert.deepEqual(
    lanesOf(off).map((g) => g.id),
    ['a'],
  );
});

test('a group nested in a lane stays inside it', () => {
  const src = `direction: down
lanes: true
group support "Support" {
  triage
  group tier2 "Second line" {
    investigate
    fix
  }
}
group customer "Customer" {
  request
  answer
}
request -> triage -> investigate -> fix -> answer
`;
  const L = layout(parse(src));
  const lanes = assertBands(L, false, ['support', 'customer']);
  const inner = L.groups.find((g) => g.id === 'tier2')!;
  assert.equal(inner.lane, undefined);
  assert.ok(inside(inner, lanes[0]), 'the nested group sits in its lane');
  assert.ok(inner.y >= lanes[0].y + lanes[0].header!, 'below the lane header');
});

test('an empty lane keeps its slot', () => {
  const src = `direction: right
lanes: true
group a "A" {
  x
}
group empty "Nobody yet" {
}
group b "B" {
  y
}
x -> y
`;
  const L = layout(parse(src));
  const lanes = assertBands(L, true, ['a', 'empty', 'b']);
  assert.ok(lanes[1].h >= 30, 'the empty lane keeps a visible thickness');
  assert.deepEqual(errors(src), []);
});

test('many lanes stay contiguous and ordered', () => {
  const ids = Array.from({ length: 8 }, (_, i) => `l${i}`);
  const src =
    'direction: right\nlanes: true\n' +
    ids.map((id, i) => `group ${id} "Lane ${i}" {\n  n${i}\n}`).join('\n') +
    '\n' +
    ids.map((_, i) => `n${i}`).join(' -> ') +
    '\nn0 -> n7\nn7 -> n2\n';
  assertBands(layout(parse(src)), true, ids);
});

test('edges between lanes route inside the lane area', () => {
  const L = layout(parse(SALES));
  const lanes = lanesOf(L);
  const top = lanes[0].y;
  const bottom = lanes.at(-1)!.y + lanes.at(-1)!.h;
  for (const e of L.edges) {
    for (const p of e.samples) {
      assert.ok(p.y >= top - 0.5 && p.y <= bottom + 0.5, `${e.key} stays in the lanes`);
    }
  }
});

test('a node outside every lane warns and sits after the lanes', () => {
  const src = `lanes: true
group a "A" {
  x
}
stray
x -> stray
`;
  const ws = warnings(src);
  assert.ok(ws.some((w) => /stray/.test(w.message) && /lane/.test(w.message)));
  const L = layout(parse(src));
  const [a] = lanesOf(L);
  const stray = L.nodes.get('stray')!;
  assert.ok(stray.x >= a.x + a.w || stray.y >= a.y + a.h, 'after the lane');
});

test('lane on a nested group warns', () => {
  const src = `group a "A" [lane] {
  group b "B" [lane] {
    x
  }
}
`;
  assert.ok(warnings(src).some((w) => /lane/.test(w.message) && w.line === 2));
  assert.deepEqual(
    lanesOf(layout(parse(src))).map((g) => g.id),
    ['a'],
  );
});

test('lanes render with data-lane and their header', () => {
  const r = render(SALES);
  assert.deepEqual(
    r.diagnostics.filter((d) => d.severity === 'error'),
    [],
  );
  assert.match(r.svg, /data-lane/);
  for (const label of ['Sales', 'Operations', 'Billing']) {
    assert.match(r.svg, new RegExp(`>${label}<`));
  }
});

test('the lanes setting and the lane prop are known', () => {
  assert.deepEqual(warnings('lanes: true\ngroup a "A" [lane] {\n  x\n}\n'), []);
  assert.ok(warnings('lanes: maybe\n').length > 0);
});

test('label: in a group body still declares a node, not a typo of lane', () => {
  const src = 'group g "G" {\n  label: AWS\n}\n';
  const d = parse(src);
  assert.ok(d.nodes.has('label'));
  assert.deepEqual(warnings(src), []);
});

// Mermaid swimlane-beta

const SWIMLANE = `---
title: Support flow
---
swimlane-beta LR
  subgraph Customer
    request[Request service]
    answer([Get answer])
  end
  subgraph Support
    triage{Triage}
    subgraph Tier2 [Second line]
      investigate[Investigate]
    end
  end
  subgraph Billing
  end
  request --> triage --> investigate --> answer
`;

test('swimlane-beta becomes a flowchart with lanes', () => {
  const r = fromMermaid(SWIMLANE);
  assert.match(r.source, /^title: Support flow$/m);
  assert.match(r.source, /^lanes: true$/m);
  assert.match(r.source, /^direction: right$/m);
  assert.deepEqual(r.warnings, []);
  const d = parse(r.source);
  assert.deepEqual(d.diagnostics, []);
  const lanes = lanesOf(layout(d));
  assert.equal(lanes.length, 3);
  assert.deepEqual(
    lanes.map((g) => g.decl.label),
    ['Customer', 'Support', 'Billing'],
  );
});

test('swimlane-beta defaults to lanes that run down', () => {
  const r = fromMermaid('swimlane-beta\n  subgraph A\n    x\n  end\n  subgraph B\n    y\n  end\n  x --> y\n');
  assert.doesNotMatch(r.source, /direction: right/);
  assert.equal(lanesOf(layout(parse(r.source)))[0].lane!.side, 'top');
});

test('swimlane-beta warns about strays, moved nodes and a bad direction', () => {
  const r = fromMermaid(`swimlane-beta XY
  subgraph A
    x
  end
  subgraph B
    x
    y
  end
  z
  x --> y
`);
  const msgs = r.warnings.map((w) => w.message);
  assert.ok(msgs.some((m) => /unknown direction/.test(m)));
  assert.ok(msgs.some((m) => /"x" is already in lane "A"/.test(m)));
  assert.ok(msgs.some((m) => /"z" is outside every lane/.test(m)));
  // x stays in A, as in Mermaid
  assert.equal(parse(r.source).nodes.get('x')!.group, 'A');
});

test('swimlane-beta: a node first seen in an edge inside a lane stays in that lane', () => {
  const r = fromMermaid(`swimlane-beta
  subgraph A
    x --> y
  end
  subgraph B
    y[Why]
    z
  end
  x --> z
`);
  const msgs = r.warnings.map((w) => w.message);
  assert.ok(
    msgs.some((m) => /"y" is already in lane "A"/.test(m)),
    msgs.join('\n'),
  );
  assert.ok(!msgs.some((m) => /outside every lane/.test(m)), msgs.join('\n'));
  const d = parse(r.source);
  assert.deepEqual(d.diagnostics, []);
  assert.equal(d.nodes.get('x')!.group, 'A');
  assert.equal(d.nodes.get('y')!.group, 'A');
  assert.equal(d.nodes.get('z')!.group, 'B');
});

test('swimlane-beta: a node used before its lane is not a stray', () => {
  const r = fromMermaid('swimlane-beta\n  a --> b\n  subgraph A\n    a\n  end\n  subgraph B\n    b\n  end\n');
  assert.deepEqual(r.warnings, []);
  assert.equal(parse(r.source).nodes.get('b')!.group, 'B');
});

// Mermaid event modeling

const EVENTS = `---
title: Shopping cart
---
eventmodeling
tf 01 ui CartUI
tf 02 cmd AddItem { description: string, price: number }
tf 03 evt ItemAdded [[ItemAdded01]]
tf 04 rmo CartItems
rf 05 evt External.InventoryChanged
tf 06 pcr InventoryTranslator ->> 04
data ItemAdded01 \`json\`{
  "description": "john",
  "price": 20.4
}
`;

test('event modeling becomes lanes along a timeline', () => {
  const r = fromMermaid(EVENTS);
  const d = parse(r.source);
  assert.deepEqual(
    d.diagnostics.filter((x) => x.severity === 'error'),
    [],
  );
  assert.match(r.source, /^title: Shopping cart$/m);
  assert.match(r.source, /^direction: right$/m);
  const L = layout(d);
  assert.deepEqual(
    lanesOf(L).map((g) => g.decl.label),
    ['UI / Automation', 'Commands / Read models', 'Events', 'External: Events'],
  );
  // the timeline runs left to right
  const xs = ['f01', 'f02', 'f03', 'f04', 'f05', 'f06'].map((id) => L.nodes.get(id)!.x);
  for (let i = 1; i < xs.length; i++) {
    assert.ok(xs[i] > xs[i - 1], `frame ${i + 1} comes after frame ${i}`);
  }
});

test('event modeling maps kinds, data, links and reset frames', () => {
  const { source } = fromMermaid(EVENTS);
  assert.match(source, /^\.evt \[color: orange\]$/m);
  assert.match(source, /^\.pcr \[color: purple, shape: hexagon\]$/m);
  assert.match(source, /f02 "AddItem" \.cmd \[sub: "description: string, price: number"\]/);
  assert.match(source, /f03 "ItemAdded" \.evt \[sub: "description: john, price: 20.4"\]/);
  assert.match(source, /f05 "InventoryChanged" \.evt/);
  // a reset frame keeps its place without a visible link
  assert.match(source, /^f04 -> f05: \[opacity: 0\]$/m);
  assert.match(source, /^f06 -> f04$/m);
  assert.match(source, /^f01 -> f02$/m);
});

test('event modeling warns instead of dropping', () => {
  const r = fromMermaid(`eventmodeling
tf 01 ui A
tf 01 cmd B
tf 02 foo C
tf 03 evt D [[Missing]] ->> 99
tf 04 rmo E what is this
data Unused { a: 1 }
`);
  const msgs = r.warnings.map((w) => w.message);
  assert.ok(msgs.some((m) => /time frame 01 is used twice/.test(m)));
  assert.ok(msgs.some((m) => /unknown entity type "foo"/.test(m)));
  assert.ok(msgs.some((m) => /data block "Missing" is not defined/.test(m)));
  assert.ok(msgs.some((m) => /links to frame 99/.test(m)));
  assert.ok(msgs.some((m) => /could not read "what is this"/.test(m)));
  assert.ok(msgs.some((m) => /data block "Unused" is not used/.test(m)));
});

test('event modeling notes data types once', () => {
  const r = fromMermaid(EVENTS);
  assert.equal(r.warnings.filter((w) => /data types/.test(w.message)).length, 1);
});
