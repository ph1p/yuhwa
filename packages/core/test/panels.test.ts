import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, render, joinPath, setPartTone } from '../src/index.ts';
import type { Diagnostic } from '../src/core/types.ts';
import { gitKind } from '../src/plugins/git.ts';

const files: Record<string, string> = {
  'lib/base.yu': '.svc [tone: blue]\ntitle: Base\napi "API" .svc\ndb "DB"\napi -> db\n',
  'lib/a.yu': 'import "./base.yu"\na "A"\n',
  'lib/b.yu': 'import "./base.yu"\nb "B"\n',
  'lib/loop1.yu': 'import "./loop2.yu"\n',
  'lib/loop2.yu': 'import "./loop1.yu"\n',
  'lib/bad.yu': 'x [shape: nope\n',
};
const resolve = (p: string) => files[p];
const errors = (d: { diagnostics: Diagnostic[] }) => d.diagnostics.filter((x) => x.severity === 'error');

test('joinPath resolves relative to the importing file', () => {
  assert.equal(joinPath('docs/a.yu', './b.yu'), 'docs/b.yu');
  assert.equal(joinPath('docs/sub/a.yu', '../b.yu'), 'docs/b.yu');
  assert.equal(joinPath('/abs/a.yu', 'b.yu'), '/abs/b.yu');
  assert.equal(joinPath(undefined, './b.yu'), 'b.yu');
  assert.equal(joinPath('docs/a.yu', 'https://x.dev/s.yu'), 'https://x.dev/s.yu');
});

test('import merges classes, nodes and edges; the importer wins', () => {
  const d = parse('import "./lib/base.yu"\ntitle: Mine\napi [tone: red]\n', { resolve, file: 'main.yu' });
  assert.deepEqual(errors(d), []);
  assert.equal(d.settings.title, 'Mine');
  assert.deepEqual(d.classes.svc, { color: 'blue' });
  const api = d.nodes.get('api')!;
  assert.equal(api.label, 'API');
  assert.deepEqual(api.classes, ['svc']);
  assert.equal(api.props.color, 'red');
  assert.equal(d.edges.length, 1);
  assert.deepEqual(d.imports, ['lib/base.yu']);
});

test('settings stay in their file unless exported', async () => {
  const { setSetting } = await import('../src/index.ts');
  const fs: Record<string, string> = {
    'kit.yu': 'export theme: midnight\nexport accent: violet\ntitle: Kit\ndirection: down\n.svc [blue]\nkit-node\n',
    'part.yu': 'theme: pastel\ntitle: Part\nimport "./kit.yu"\np "P"\n',
  };
  const res = (p: string) => fs[p];
  // a plain import takes only the shared settings; the kit's nodes stay importable
  let d = parse('import "./kit.yu"\n', { resolve: res, file: 'main.yu' });
  assert.deepEqual(errors(d), []);
  assert.deepEqual(d.settings, { theme: 'midnight', accent: 'violet' });
  assert.ok(d.nodes.has('kit-node'));
  // the importer's own setting wins
  d = parse('import "./kit.yu"\ntheme: terminal\n', { resolve: res, file: 'main.yu' });
  assert.equal(d.settings.theme, 'terminal');
  // a file's own theme never leaks, and kit settings do not pass through it
  d = parse('import "./part.yu"\n', { resolve: res, file: 'main.yu' });
  assert.deepEqual(d.settings, {});
  assert.ok(d.nodes.has('p'));
  // the file itself still sees its own theme
  assert.equal(parse(fs['part.yu'], { resolve: res, file: 'part.yu' }).settings.theme, 'pastel');
  // pick one setting
  d = parse('import { theme, .svc } from "./kit.yu"\n', { resolve: res, file: 'main.yu' });
  assert.deepEqual(errors(d), []);
  assert.deepEqual(d.settings, { theme: 'midnight' });
  assert.ok(!d.nodes.has('kit-node'));
  assert.match(
    errors(parse('import { theme as t } from "./kit.yu"\n', { resolve: res, file: 'm.yu' }))[0].message,
    /keeps its name/,
  );
  // the editor changes an exported setting in place and keeps the export
  assert.match(setSetting(fs['kit.yu'], 'theme', 'paper'), /^export theme: paper$/m);
  assert.equal(setSetting('a\n  curve: straight\n', 'curve', 'smooth').split('\n')[0], 'curve: smooth');
});

test('a file imported twice through different paths merges once', () => {
  const d = parse('import "lib/a.yu"\nimport "lib/b.yu"\n', { resolve });
  assert.deepEqual(errors(d), []);
  assert.equal(d.edges.length, 1);
  assert.deepEqual([...d.nodes.keys()].sort(), ['a', 'api', 'b', 'db']);
});

test('import errors: no resolver, missing file, cycle, nested error', () => {
  assert.match(errors(parse('import "x.yu"\n'))[0].message, /no resolver/);
  const missing = errors(parse('a\nimport "nope.yu"\n', { resolve }));
  assert.equal(missing[0].line, 2);
  assert.match(missing[0].message, /nope\.yu/);
  assert.match(errors(parse('import "lib/loop1.yu"\n', { resolve }))[0].message, /cycle|circular/i);
  const nested = parse('import "lib/bad.yu"\n', { resolve });
  assert.ok(
    nested.diagnostics.some((x) => x.line === 1 && x.message.includes('bad.yu:1')),
    JSON.stringify(nested.diagnostics),
  );
});

test('import is top level only', () => {
  const d = parse('group g {\n  import "lib/base.yu"\n}\n', { resolve });
  assert.equal(errors(d)[0].line, 2);
});

test('panels parse their body and report on the right line', () => {
  const d = parse('a -> b\n\nchart c "Load" [type: column] {\n  x: 1\n  oops\n  y: 2\n}\n');
  assert.equal(d.panels.length, 1);
  const p = d.panels[0];
  assert.equal(p.kind, 'chart');
  assert.equal(p.label, 'Load');
  assert.equal(p.props.type, 'column');
  assert.deepEqual(p.lines, [2, 6]);
  assert.equal((p.data as { items: unknown[] }).items.length, 2);
  const w = d.diagnostics.find((x) => x.message.includes('oops'))!;
  assert.equal(w.line, 5);
  const head = parse('chart c [type: radar] {\n  x: 1\n}\n').diagnostics.find((x) => x.message.includes('radar'))!;
  assert.equal(head.line, 1);
});

test('sequence: participants, lists, messages, notes', () => {
  const d = parse(
    'sequence s [numbered] {\n  actor u "User"\n  participant a, b\n  u -> a: hi\n  a --> u: ok\n  note a, b: both\n  --- part ---\n}\n',
  );
  assert.deepEqual(d.diagnostics, []);
  const seq = d.panels[0].data as { parts: { id: string; actor: boolean }[]; steps: { kind: string }[] };
  assert.deepEqual(
    seq.parts.map((p) => p.id),
    ['u', 'a', 'b'],
  );
  assert.equal(seq.parts[0].actor, true);
  assert.deepEqual(
    seq.steps.map((s) => s.kind),
    ['msg', 'msg', 'note', 'divider'],
  );
});

test('panel ids default to kind + number, unknown kinds warn', () => {
  const d = parse('timeline {\n  2025: a\n}\ntimeline {\n  2026: b\n}\n');
  assert.deepEqual(
    d.panels.map((p) => p.id),
    ['timeline1', 'timeline2'],
  );
  assert.match(parse('pert g {\n  x\n}\n').diagnostics[0].message, /not a panel kind/);
});

const boxes = (src: string) => render(src).layout.panels.map((p) => p.box);

test('panels lay out as row, column and grid', () => {
  const body = (n: number) => Array.from({ length: n }, (_, i) => `chart c${i} {\n  x: ${i + 1}\n}`).join('\n');
  const row = render(`a -> b\n${body(2)}\n`).layout;
  assert.equal(row.panels.length, 2);
  for (const p of row.panels) {
    assert.ok(p.box.x > 0);
  }
  assert.ok(row.panels[1].box.x > row.panels[0].box.x + row.panels[0].box.w);

  const col = boxes(`panels: column\na -> b\n${body(2)}\n`);
  assert.ok(col[1].y > col[0].y + col[0].h);
  assert.equal(col[0].x, col[1].x);

  // graph + 3 panels: 2x2 grid, panel 2 starts the second row under the graph
  const grid = boxes(`panels: grid\na -> b\n${body(3)}\n`);
  assert.ok(grid[1].y > grid[0].y);
  assert.equal(grid[0].y, render(`panels: grid\na -> b\n${body(3)}\n`).layout.panels[0].box.y);
  assert.ok(grid[2].x === grid[1].x || grid[2].y === grid[1].y);
});

test('panels without a graph render without errors', () => {
  const r = render('chart c "Mix" [type: donut] {\n  a: 1\n  b: 2\n}\n');
  assert.deepEqual(errors(r), []);
  assert.match(r.svg, /class="panels"/);
  assert.ok(r.layout.panels[0].box.x < 60);
});

test('edges connect panels to panels and to nodes', () => {
  const src =
    'api "API"\napi -> plan: schedules\ntimeline plan "Plan" {\n  2024: start\n}\nchart sales "Sales" {\n  a: 1\n}\nplan -> sales: feeds\nsales --> api\n';
  const r = render(src);
  assert.deepEqual(r.diagnostics, []);
  // the panel ids stay panels: no box is made for them
  assert.deepEqual([...r.diagram.nodes.keys()], ['api']);
  assert.equal(r.layout.edges.length, 3);
  const box = (id: string) => r.layout.panels.find((p) => p.decl.id === id)!.box;
  const on = (pt: { x: number; y: number }, b: { x: number; y: number; w: number; h: number }) =>
    pt.x >= b.x - 1 && pt.x <= b.x + b.w + 1 && pt.y >= b.y - 1 && pt.y <= b.y + b.h + 1;
  const feeds = r.layout.edges.find((e) => e.decl.from === 'plan' && e.decl.to === 'sales')!;
  assert.ok(on(feeds.samples[0], box('plan')) && on(feeds.samples.at(-1)!, box('sales')));
  // panels draw over edges and under labels
  assert.ok(r.svg.indexOf('class="edges"') < r.svg.indexOf('class="panels"'));
  assert.ok(r.svg.indexOf('class="panels"') < r.svg.indexOf('class="labels"'));
});

test('git: branches, merges, tags and warnings', () => {
  const d = parse(
    'git g [main: trunk] {\n  commit "a" [tag: v1]\n  branch feat\n  commit b\n  checkout trunk\n  merge feat [tag: v2]\n  tag v2.1\n  checkout nope\n  merge trunk\n}\n',
  );
  const g = d.panels[0].data as {
    branches: { name: string }[];
    commits: { lane: number; msg: string; parents: number[]; merge: boolean; tags: string[] }[];
  };
  assert.deepEqual(
    g.branches.map((b) => b.name),
    ['trunk', 'feat'],
  );
  assert.deepEqual(
    g.commits.map((c) => c.msg),
    ['a', 'b', 'Merge feat'],
  );
  assert.deepEqual(g.commits[1].parents, [0]);
  assert.equal(g.commits[1].lane, 1);
  assert.deepEqual(g.commits[2].parents, [0, 1]);
  assert.deepEqual(g.commits[2].tags, ['v2', 'v2.1']);
  const w = d.diagnostics.map((x) => [x.line, x.message]);
  assert.equal(w.length, 2, JSON.stringify(w));
  assert.equal(w[0][0], 8);
  assert.match(String(w[1][1]), /into itself/);
  for (const flag of ['', ' [vertical]']) {
    const r = render(`git g${flag} {\n  commit\n  branch x\n  commit\n  checkout main\n  merge x\n}\n`);
    assert.deepEqual(errors(r), []);
    assert.match(r.svg, /panel-git/);
  }
});

test('fetchImports loads nested imports once and skips missing files', async () => {
  const { fetchImports } = await import('../src/browser.ts');
  const web: Record<string, string> = {
    '/d/base.yu': 'import "./lib/x.yu"\nimport "../gone.yu"\n.svc [tone: blue]\n',
    '/d/lib/x.yu': 'import "../../d/lib/y.yu"\nx "X"\n',
    '/d/lib/y.yu': '.y [tone: red]\n',
  };
  const loads: string[] = [];
  const files = await fetchImports('import "./base.yu"\na -> x\n', '/d/main.yu', async (p) => {
    loads.push(p);
    if (!(p in web)) {
      throw new Error('404');
    }
    return web[p];
  });
  assert.deepEqual(Object.keys(files).sort(), ['/d/base.yu', '/d/lib/x.yu', '/d/lib/y.yu']);
  assert.deepEqual(loads.sort(), ['/d/base.yu', '/d/lib/x.yu', '/d/lib/y.yu', '/gone.yu']);
  const d = parse('import "./base.yu"\na -> x\n', { file: '/d/main.yu', resolve: (p) => files[p] });
  assert.equal(d.nodes.get('x')?.label, 'X');
  assert.match(errors(d)[0].message, /gone\.yu/);
});

test('git: layout offsets, handles, direction: down and a pinned panel', async () => {
  const { layout } = await import('../src/core/layout.ts');
  const { formatLayout, setProp } = await import('../src/core/edit.ts');
  const src = 'git flow {\n  commit "a" [tag: v1]\n  branch feat\n  commit b\n  checkout main\n  merge feat\n}\n';
  const base = layout(parse(src)).panels[0];
  const names = base.handles.map((h) => h.part);
  assert.ok(names.includes('feat') && names.includes('v1') && names.includes('c2'), names.join(' '));

  // one-axis parts take one number, kept in x; a lane is named by its branch; `offset` is optional
  const nudges = '\nlayout {\n  flow at 100 50\n  flow:feat 30\n  flow:c2 offset 40\n}\n';
  const moved = parse(src + nudges);
  assert.deepEqual(moved.layout.panels, {
    flow: { at: { x: 100, y: 50 }, parts: { feat: { x: 30, y: 0 }, c2: { x: 40, y: 0 } } },
  });
  assert.deepEqual(moved.layout.nodes, {});
  assert.match(formatLayout(moved.layout), /flow at 100 50\n {2}flow:feat 30\n {2}flow:c2 40\n/);
  const L = layout(moved).panels[0];
  assert.deepEqual([L.box.x, L.box.y], [100, 50]);
  const h = (p: typeof L, part: string) => p.handles.find((x) => x.part === part)!;
  // offsets are relative to the box, so compare inside it
  assert.equal(h(L, 'feat').y - L.box.y, h(base, 'feat').y - base.box.y + 30);
  assert.equal(h(L, 'c2').x - L.box.x, h(base, 'c2').x - base.box.x + 40);

  // the same nudge keeps its meaning when the graph turns: lanes now move sideways
  const turned = src.replace('git flow {', 'git flow [direction: down] {');
  const D0 = layout(parse(turned)).panels[0];
  const D = layout(parse(turned + nudges)).panels[0];
  assert.equal(h(D, 'feat').x - D.box.x, h(D0, 'feat').x - D0.box.x + 30);
  assert.equal(h(D, 'c2').y - D.box.y, h(D0, 'c2').y - D0.box.y + 40);

  // `vertical` is the old spelling of direction: down
  const old = parse(src.replace('git flow {', 'git flow [vertical] {')).panels[0];
  assert.deepEqual(old.props, { direction: 'down' });
  assert.equal(render(turned).svg, render(src.replace('git flow {', 'git flow [vertical] {')).svg);

  const target = { kind: 'panel' as const, id: 'flow' };
  const edited = setProp(src, target, 'direction', 'down');
  assert.match(edited, /^git flow \[direction: down\] \{/);
  assert.match(setProp(edited, target, 'direction', null), /^git flow \{/);
});

test('git: part names and panel layout lines', async () => {
  const { layout } = await import('../src/core/layout.ts');
  // a branch name wins over a commit id or tag; ids with ":" keep their name
  const src =
    'git flow {\n  commit "a" [id: feat]\n  commit "b" [id: "x:1", red, highlight]\n  branch feat\n  commit c\n}\n';
  const d = parse(src);
  const parts = layout(d).panels[0].handles.map((h) => h.part);
  assert.ok(parts.includes('feat') && parts.includes('c1') && parts.includes('x:1'), parts.join(' '));
  // git reads props with the core reader: a bare tone and a commit type
  const g = d.panels[0].data as { commits: { tone?: string; type?: string }[] };
  assert.deepEqual([g.commits[1].tone, g.commits[1].type], ['red', 'highlight']);

  // a panel takes no size in layout
  const sized = parse(src + 'layout {\n  flow at 0 0 size 10 10\n  flow:c1\n}\n');
  assert.equal(sized.diagnostics.filter((x) => /takes only "at x y"|Bad panel part/.test(x.message)).length, 2);
  // a panel declared below the layout block still gets its pin
  const late = parse('layout {\n  flow at 12 24\n}\n' + src);
  assert.deepEqual(late.layout.panels?.flow?.at, { x: 12, y: 24 });
  assert.equal(late.layout.nodes.flow, undefined);
});

test('panel bodies drop trailing comments before the plugin reads them', () => {
  const d = parse(
    'sequence s {\n  participant api "API" [tone: blue]   // declare\n  actor user "Customer"  // people\n  user -> api: hi  // solid\n}\n',
  );
  assert.deepEqual(d.diagnostics, []);
  assert.match(render('sequence s {\n  a -> b: hi  // note\n}\n').svg, />hi</);
});

test('sequence, timeline and chart: handles and layout offsets', () => {
  const src =
    'sequence s [numbered] {\n  user -> api: hi\n  api -> api: think\n  note api: x\n  --- part ---\n}\ntimeline t {\n  Q1: a\n  Q2: b\n  2025 Q3: c\n}\nchart c [type: column] {\n  a: 1\n  b: 2\n}\n';
  type L = ReturnType<typeof render>['layout'];
  const parts = (L: L) => L.panels.map((p) => p.handles.map((h) => h.part).join(' '));
  const base = render(src).layout;
  assert.deepEqual(parts(base), ['api m1 m2 note1 d1', 'Q2 e3', 'i1 i2 size']);
  const moved = render(src + 'layout {\n  s:api 40\n  s:m2 30\n  t:Q2 50\n  c:size 40 20\n}\n').layout;
  const size = (L: L, i: number) => [L.panels[i].box.w, L.panels[i].box.h];
  assert.deepEqual(size(moved, 0), [size(base, 0)[0] + 40, size(base, 0)[1] + 30]);
  assert.equal(size(moved, 1)[0], size(base, 1)[0] + 50);
  assert.deepEqual(size(moved, 2), [size(base, 2)[0] + 40, size(base, 2)[1] + 20]);
  // a lifeline never moves into its neighbour
  const squeezed = render(src + 'layout {\n  s:api -500\n}\n').layout;
  assert.ok(squeezed.panels[0].box.w > 100);
});

test('panels: wrap flows panels in rows under the graph', () => {
  const body = (n: number) =>
    Array.from(
      { length: n },
      (_, i) =>
        `chart c${i} [type: bar] {\n  ${'abcdefghij'
          .split('')
          .map((k, j) => `${k}${i}: ${j + 1}`)
          .join('\n  ')}\n}`,
    ).join('\n');
  const L = render(`panels: wrap\na -> b\n${body(6)}\n`).layout;
  const graphBottom = Math.max(...[...L.nodes.values()].map((n) => n.y + n.h));
  for (const p of L.panels) {
    assert.ok(p.box.y > graphBottom);
  }
  // source order, left to right, then a new row
  const ys = [...new Set(L.panels.map((p) => p.box.y))];
  assert.ok(ys.length >= 2);
  for (let i = 1; i < L.panels.length; i++) {
    const [a, b] = [L.panels[i - 1].box, L.panels[i].box];
    assert.ok(b.y > a.y || (b.y === a.y && b.x > a.x + a.w));
  }
});

test('panels: own theme, background and border', () => {
  const r = render(
    'chart c "X" [theme: midnight, background: lightyellow, border: orange, border-style: dashed, radius: 4] {\n  a: 1\n}\n',
  );
  assert.deepEqual(r.diagnostics, []);
  const frame = r.svg.match(/class="panel panel-chart"><rect [^>]*>/)?.[0] ?? '';
  assert.match(frame, /fill="lightyellow"/);
  assert.match(frame, /stroke-dasharray/);
  assert.match(frame, /rx="4"/);
  // midnight text colour
  assert.match(r.svg, /fill="#e6edf3"/);
  const bad = render('chart c [theme: midnite, border: wobbly] {\n  a: 1\n}\n').diagnostics.map((d) => d.message);
  assert.ok(bad.some((m) => m.includes('Unknown theme "midnite"')));
  assert.ok(bad.some((m) => m.includes('border takes a colour')));
});

test('sequence: message props, lifelines and restyle keep the rest', () => {
  const src =
    'sequence s [lifeline: #ff0000, lifeline-style: dotted] {\n  a -> b: hi [green, width: 3, style: dotted, head: open]\n  b -> a: ok [x]\n}\n';
  const r = render(src);
  assert.deepEqual(r.diagnostics, []);
  assert.match(r.svg, /<path d="M[^"]*V[^"]*" stroke="#ff0000"[^>]*stroke-dasharray="0\.1 /);
  assert.match(r.svg, /stroke-width="3" stroke-dasharray="0\.3 /);
  // an open head is a polyline, not a filled triangle
  assert.match(r.svg, /<path d="M[^"]*L[^"]*L[^"]*" fill="none"/);
  // a bracket that is not message props stays text
  assert.match(r.svg, />ok \[x\]</);
  assert.match(setPartTone(src, 's', 'm1', 'blue'), /hi \[blue, width: 3, style: dotted, head: open\]/);
});

describe('git: commit part ids', () => {
  const ids = (src: string) => gitKind.parts!(parse(src).panels[0].data as any).map((p) => p.id);

  test('a c<n> fallback never repeats an explicit id', () => {
    const src = 'git g {\n  commit "x" [id: c2]\n  commit "y"\n}';
    assert.deepEqual(ids(src), ['c2', 'c2-2']);
    assert.match(setPartTone(src, 'g', 'c2-2', 'red'), /commit "y" \[red\]/);
    assert.match(setPartTone(src, 'g', 'c2', 'red'), /commit "x" \[id: c2, red\]/);
    // an explicit id later in the list keeps its name too
    assert.deepEqual(ids('git g {\n  commit "x"\n  commit "y" [id: c1]\n}'), ['c1-2', 'c1']);
  });
});

test('panels skip #, %% and // comment lines alike', () => {
  const bodies: Record<string, string> = {
    sankey: 'A -> B: 3',
    venn: 'A: x',
    treemap: 'A: 3',
    packet: '0-7: Byte',
    ishikawa: 'Problem\n  Cause',
    chart: 'A: 3',
    'chart [type: radar]': 'axes: a, b, c\nS: 1, 2, 3',
    gantt: 'Task: 2024-01-01, 3d',
    timeline: '2024: Launch',
  };
  for (const [head, body] of Object.entries(bodies)) {
    const [kind, props = ''] = head.split(/ (.*)/);
    const plain = parse(`${kind} p ${props} {\n${body}\n}\n`);
    assert.deepEqual(plain.diagnostics, [], kind);
    const commented = parse(`${kind} p ${props} {\n# hash\n%% mermaid\n// slashes\n${body}\n}\n`);
    // the parser itself still flags `#` (comments start with //): only the panel's own warnings count
    assert.deepEqual(
      commented.diagnostics.filter((x) => x.message.startsWith(`${kind}:`)),
      [],
      kind,
    );
    // line numbers shift by the three comment lines
    const noLines = (d: unknown) => JSON.stringify(d, (k, v) => (k === 'line' || k === 'lines' ? undefined : v));
    assert.equal(noLines(commented.panels[0].data), noLines(plain.panels[0].data), kind);
  }
});
