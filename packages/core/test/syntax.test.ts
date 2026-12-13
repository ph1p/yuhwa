import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, render, use, formatLayout, joinPath, type Diagnostic, type YuhwaPlugin } from '../src/index.ts';

const errors = (d: { diagnostics: Diagnostic[] }) => d.diagnostics.filter((x) => x.severity === 'error');

const files: Record<string, string> = {
  'styles.yu': '.svc [color: blue]\n.store [color: amber]\n.secret [color: red]\nexport .svc, .store\n',
  'svc.yu':
    'import .svc, .store from "./styles.yu"\nexport api, data, worker\napi "API" .svc\ndb "DB" .store\nhidden "Hidden"\nworker "W"\ngroup data "Data" {\n  pg .store\n  redis\n}\napi -> worker\napi -> hidden\n',
  'prefix.yu': 'export a "A"\nb "B"\nexport .x [color: green]\na -> b\n',
  'lib/base.yu': '.svc [color: blue]\ntitle: Base\napi "API" .svc\ndb "DB"\napi -> db\n',
  'lib/a.yu': 'import "./base.yu"\na "A"\n',
  'lib/b.yu': 'import "./base.yu"\nb "B"\n',
  'lib/loop1.yu': 'import "./loop2.yu"\n',
  'lib/loop2.yu': 'import "./loop1.yu"\n',
  'lib/bad.yu': 'x [shape: nope\n',
};
const resolve = (p: string) => files[p];

test('selective import takes only the named things', () => {
  const d = parse('import api, data from "./svc.yu"\n', { resolve, file: 'main.yu' });
  assert.deepEqual(errors(d), []);
  assert.deepEqual([...d.nodes.keys()].sort(), ['api', 'pg', 'redis']);
  assert.deepEqual([...d.groups.keys()], ['data']);
  // api -> worker is dropped: worker was not picked
  assert.equal(d.edges.length, 0);
  // classes come along because a picked node uses them
  assert.deepEqual(Object.keys(d.classes).sort(), ['store', 'svc']);
});

test('an import list takes no braces', () => {
  const braced = parse('import { api } from "./svc.yu"\n', { resolve });
  assert.match(errors(braced)[0].message, /takes no braces: import a, b as c/);
  // a node named `import` still works when no `from "path"` follows
  assert.deepEqual(errors(parse('import -> b\n', { resolve })), []);
});

test('import ... as renames ids, classes and edge keys', () => {
  const d = parse('import api as gateway, worker as jobs from "./svc.yu"\n', { resolve });
  assert.deepEqual(errors(d), []);
  assert.deepEqual([...d.nodes.keys()].sort(), ['gateway', 'jobs']);
  assert.equal(d.edges[0].key, 'gateway->jobs');
  const c = parse('import .svc as .service from "./styles.yu"\nx .service\n', { resolve });
  assert.deepEqual(c.diagnostics, []);
  assert.deepEqual(Object.keys(c.classes), ['service']);
});

test('import errors name the exports', () => {
  const hidden = errors(parse('import hidden from "./svc.yu"\n', { resolve }));
  assert.match(hidden[0].message, /"hidden" is not exported \(exports: api, data, worker\)/);
  const missing = errors(parse('import nope from "./svc.yu"\n', { resolve }));
  assert.match(missing[0].message, /no "nope" to import/);
  const secret = errors(parse('import .secret from "./styles.yu"\n', { resolve }));
  assert.match(secret[0].message, /not exported/);
});

test('a plain import of a file with exports takes only the exports', () => {
  const d = parse('import "./styles.yu"\n', { resolve });
  assert.deepEqual(Object.keys(d.classes).sort(), ['store', 'svc']);
});

test('export before a declaration', () => {
  const d = parse(files['prefix.yu']);
  assert.deepEqual(errors(d), []);
  assert.deepEqual(d.exports, ['a', '.x']);
  assert.equal(d.nodes.get('a')!.label, 'A');
  assert.deepEqual(d.classes.x, { color: 'green' });
  const imp = parse('import "./prefix.yu"\n', { resolve });
  assert.deepEqual([...imp.nodes.keys()], ['a']);
});

test('export of an unknown name warns; export is top level only', () => {
  assert.match(parse('a\nexport a, b\n').diagnostics[0].message, /"b" is not declared/);
  assert.equal(errors(parse('group g {\n  export a\n}\n'))[0].line, 2);
});

test('selective then full import of one file is not deduped away', () => {
  const d = parse('import api from "./svc.yu"\nimport worker from "./svc.yu"\n', { resolve });
  assert.deepEqual([...d.nodes.keys()].sort(), ['api', 'worker']);
  assert.equal(d.edges.length, 0);
});

test('joinPath resolves relative to the importing file', () => {
  assert.equal(joinPath('docs/a.yu', './b.yu'), 'docs/b.yu');
  assert.equal(joinPath('docs/sub/a.yu', '../b.yu'), 'docs/b.yu');
  assert.equal(joinPath('/abs/a.yu', 'b.yu'), '/abs/b.yu');
  assert.equal(joinPath(undefined, './b.yu'), 'b.yu');
  assert.equal(joinPath('docs/a.yu', 'https://x.dev/s.yu'), 'https://x.dev/s.yu');
});

test('import merges classes, nodes and edges; the importer wins', () => {
  const d = parse('import "./lib/base.yu"\ntitle: Mine\napi [color: red]\n', { resolve, file: 'main.yu' });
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
  d = parse('import theme, .svc from "./kit.yu"\n', { resolve: res, file: 'main.yu' });
  assert.deepEqual(errors(d), []);
  assert.deepEqual(d.settings, { theme: 'midnight' });
  assert.ok(!d.nodes.has('kit-node'));
  assert.match(
    errors(parse('import theme as t from "./kit.yu"\n', { resolve: res, file: 'm.yu' }))[0].message,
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

test('fetchImports loads nested imports once and skips missing files', async () => {
  const { fetchImports } = await import('../src/browser.ts');
  const web: Record<string, string> = {
    '/d/base.yu': 'import "./lib/x.yu"\nimport "../gone.yu"\n.svc [color: blue]\n',
    '/d/lib/x.yu': 'import "../../d/lib/y.yu"\nx "X"\n',
    '/d/lib/y.yu': '.y [color: red]\n',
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

test('tone shorthand and setting typos', () => {
  const d = parse('direction: down\na [blue]\nb [color: red, bold]\n');
  assert.equal(d.settings.direction, 'down');
  assert.equal(d.nodes.get('a')!.props.color, 'blue');
  assert.equal(d.nodes.get('b')!.props.bold, 'true');
  assert.match(parse('titel: x\n').diagnostics[0].message, /title/);
});

test('length stretches an edge over several ranks', () => {
  const xs = (src: string) => {
    const L = render(src).layout;
    return L.nodes.get('b')!.x - L.nodes.get('a')!.x;
  };
  // two extra rank gaps
  assert.ok(xs('a -> b: [length: 3]\n') - xs('a -> b\n') >= 2 * 72 - 1);
});

test('rank keeps nodes in one rank and round-trips through the layout block', () => {
  const src = 'direction: down\na -> b -> c\na -> d\n\nlayout {\n  rank: c, d\n}\n';
  const d = parse(src);
  assert.deepEqual(d.layout.ranks, [['c', 'd']]);
  const L = render(src).layout;
  assert.equal(L.nodes.get('c')!.y, L.nodes.get('d')!.y);
  assert.match(formatLayout(d.layout), /rank: c, d/);
  // a node called rank still works
  assert.deepEqual(parse('layout {\n  rank at 10 20\n}\n').layout.nodes.rank, { x: 10, y: 20 });
});

test('align parses a side and ids and round-trips through the layout block', () => {
  const d = parse('a\nb\nc\n\nlayout {\n  align: a, b\n  align left: b, c\n}\n');
  assert.deepEqual(d.layout.aligns, [
    { side: 'center', ids: ['a', 'b'] },
    { side: 'left', ids: ['b', 'c'] },
  ]);
  const out = formatLayout(d.layout);
  assert.match(out, /^ {2}align: a, b$/m);
  assert.match(out, /^ {2}align left: b, c$/m);
  // a single id warns, and a node called align still takes a position
  assert.equal(parse('a\nlayout {\n  align left: a\n}\n').diagnostics[0]?.severity, 'warning');
  assert.deepEqual(parse('layout {\n  align at 10 20\n}\n').layout.nodes.align, { x: 10, y: 20 });
});

test('align and merge props lint their values', () => {
  const msgs = (src: string) => parse(src).diagnostics.map((x) => x.message);
  assert.deepEqual(msgs('a [align: left b, merge: in]\nb\ngroup g [align: top, merge: out] {\n  c\n}\n'), []);
  assert.match(msgs('a [align: left bb]\nb\n')[0], /unknown node or group "bb".*did you mean/);
  assert.match(msgs('a [align: left]\n')[0], /needs an id/);
  assert.match(msgs('a [align: a]\n')[0], /itself/);
  assert.match(msgs('a [merge: sideways]\n')[0], /merge/);
});

test('wrap breaks long labels', () => {
  const label = 'a rather long label that should wrap onto several lines';
  const h = (src: string) => render(src).layout.nodes.get('a')!.h;
  const w = (src: string) => render(src).layout.nodes.get('a')!.w;
  assert.ok(h(`wrap: 120\na "${label}"\n`) > h(`a "${label}"\n`));
  assert.ok(w(`a "${label}" [max-width: 100]\n`) < w(`a "${label}"\n`));
});

test('plugins add statements, shapes, markers and hooks', () => {
  const calls: string[] = [];
  const plugin: YuhwaPlugin = {
    name: 'test-ext',
    statements: [
      {
        keyword: 'service',
        parse(args, d, { warn }) {
          const [id, ...rest] = args.trim().split(/\s+/);
          if (!id) {
            return warn('service: missing id');
          }
          d.nodes.set(id, { id, label: rest.join(' ') || id, props: { shape: 'star' }, classes: [], implicit: false });
        },
      },
    ],
    shapes: [
      {
        name: 'star',
        path: (b) => `M${b.x} ${b.y}h${b.w}v${b.h}h${-b.w}Z`,
        size: (cw, ch) => ({ w: cw + 40, h: ch + 40 }),
      },
    ],
    markers: [
      {
        name: 'tick',
        render: (at, _a, { color }) => `<circle class="tick" cx="${at.x}" cy="${at.y}" r="3" fill="${color}"/>`,
        inset: 2,
      },
    ],
    transform(d) {
      calls.push('transform');
      d.settings.title ??= 'from transform';
    },
    afterLayout(L) {
      calls.push('afterLayout');
      for (const n of L.nodes.values()) {
        n.x += 0;
      }
    },
    postRender(svg) {
      calls.push('postRender');
      return svg.replace('</svg>', '<!-- ext --></svg>');
    },
  };
  use(plugin);
  const r = render('service api Public API\napi -> db: [head: tick]\n');
  assert.deepEqual(errors(r), []);
  assert.ok(!r.diagnostics.some((x) => /tick|star|service/.test(x.message)), JSON.stringify(r.diagnostics));
  assert.equal(r.layout.nodes.get('api')!.decl.label, 'Public API');
  assert.equal(r.layout.nodes.get('api')!.shape, 'star');
  assert.match(r.svg, /class="tick"/);
  assert.match(r.svg, /<!-- ext -->/);
  assert.match(r.svg, /from transform/);
  assert.deepEqual(calls, ['transform', 'afterLayout', 'postRender']);
  assert.match(parse('service\n').diagnostics[0].message, /missing id/);
  // a node called like a statement keyword still works in an edge
  assert.deepEqual(errors(parse('service -> api\n')), []);
});

test('legend lists classes, tones and arrows under the diagram', () => {
  const r = render('legend: .svc Service | red Deprecated | --> async\n.svc [color: blue]\na .svc -> b\n');
  assert.deepEqual(r.diagnostics, []);
  assert.match(r.svg, /class="legend"/);
  for (const t of ['Service', 'Deprecated', 'async']) {
    assert.ok(r.svg.includes(t), t);
  }
  const legend = r.layout.decor.find((x) => x.name === 'legend')!;
  const bottom = Math.max(...[...r.layout.nodes.values()].map((n) => n.y + n.h));
  assert.ok(legend.area.y >= bottom);
});

test('a dotted arrow in the legend is an arrow, not a class', () => {
  const { svg } = render('legend: ..> writes back\na\n');
  const g = svg.slice(svg.indexOf('class="legend"'));
  assert.match(g, /^[^>]*>\s*<path [^>]*stroke-dasharray/);
});

test('variables substitute into labels, props and settings', () => {
  const d = parse(
    '$brand: violet\n$db: "Postgres 16"\ntitle: Shop $brand\na "$db" [color: $brand]\nb "${db}x"\nc "costs $$5"\n',
  );
  assert.deepEqual(d.diagnostics, []);
  assert.equal(d.settings.title, 'Shop violet');
  assert.equal(d.nodes.get('a')!.label, 'Postgres 16');
  assert.equal(d.nodes.get('a')!.props.color, 'violet');
  assert.equal(d.nodes.get('b')!.label, 'Postgres 16x');
  assert.equal(d.nodes.get('c')!.label, 'costs $5');
  // the line was rewritten, so edits must not splice into it
  assert.equal(d.nodes.get('a')!.ref!.generated, true);
  assert.match(parse('a "$brnd"\n$brand: x\n').diagnostics[0].message, /Unknown variable "\$brnd"/);
});

test('a class built on other classes', () => {
  const d = parse('.svc [color: blue, shape: rounded]\n.primary extends .svc [bold]\n.both extends .svc, .primary\n');
  assert.deepEqual(d.diagnostics, []);
  assert.deepEqual(d.classes.primary, { color: 'blue', shape: 'rounded', bold: 'true' });
  assert.deepEqual(d.classes.both, d.classes.primary);
  assert.match(parse('.a extends .nope [bold]\n').diagnostics[0].message, /Unknown class "\.nope"/);
  assert.match(parse('.a extends [bold]\n').diagnostics[0].message, /extends needs the class/);
});

test('a class that extends another takes its keys on indented lines', () => {
  const d = parse('.svc [bold]\n.legacy extends .svc\n  color: red\n  dashed: true\na .legacy\n');
  assert.deepEqual(d.diagnostics, []);
  assert.deepEqual(d.classes.legacy, { bold: 'true', color: 'red', dashed: 'true' });
});

test('.a .b without extends is an error', () => {
  const d = parse('.svc [bold]\n.primary .svc [red]\n');
  assert.equal(d.classes.primary, undefined);
  assert.equal(d.diagnostics.length, 1);
  assert.equal(d.diagnostics[0].severity, 'error');
  assert.match(d.diagnostics[0].message, /Write \.primary extends \.svc \[\.\.\.\]/);
});

test('the 1.x prop names point to their 2.0 name', () => {
  const d = parse('a [text: red, border: 2]\nb\na -> b: x [width: 3, label-bg: white]\n');
  assert.deepEqual(
    d.diagnostics.map((x) => x.message),
    [
      '"text" is now "text-color": write [text-color: red]',
      '"border" is now "stroke-width": write [stroke-width: 2]',
      '"width" is now "stroke-width": write [stroke-width: 3]',
      '"label-bg" is now "label-fill": write [label-fill: white]',
    ],
  );
});

test('a theme takes label-fill, not label-bg', () => {
  const d = parse('theme t\n  label-bg: #eee\ntheme: t\n');
  assert.match(d.diagnostics[0]?.message ?? '', /Unknown theme key "label-bg"/);
});

test('def components expand where they are called', () => {
  const src =
    '.svc [color: blue]\ndef service(id, label, lang: Go) {\n  $id "$label" .svc [sub: $lang]\n  ${id}_db [shape: cylinder]\n  $id -> ${id}_db\n}\nservice(orders, "Orders, EU")\nservice(pay, Payments, lang: Rust)\n';
  const d = parse(src);
  assert.deepEqual(d.diagnostics, []);
  assert.deepEqual([...d.nodes.keys()], ['orders', 'orders_db', 'pay', 'pay_db']);
  assert.equal(d.nodes.get('orders')!.label, 'Orders, EU');
  assert.equal(d.nodes.get('orders')!.props.sub, 'Go');
  assert.equal(d.nodes.get('pay')!.props.sub, 'Rust');
  assert.deepEqual(
    d.edges.map((e) => e.key),
    ['orders->orders_db', 'pay->pay_db'],
  );
  // messages point at the call
  assert.equal(d.nodes.get('pay')!.ref!.line, 7);
  const bad = parse('def a(x) {\n  $x\n}\na()\na(1, 2)\nb(1)\ndef r(x) {\n  r(x)\n}\nr(1)\n').diagnostics;
  assert.deepEqual(
    bad.map((x) => x.line),
    [4, 5, 6, 10],
  );
  assert.match(bad[0].message, /missing argument "x"/);
  assert.match(bad[2].message, /Unknown component "b"/);
  assert.match(bad[3].message, /nest too deep/);
});

test('variables and components export and import', () => {
  const kit: Record<string, string> = {
    'kit.yu':
      '$brand: violet\n$secret: x\n.svc [color: $brand]\ndef store(id) {\n  $id [shape: cylinder, color: $brand]\n}\nexport def service(id) {\n  $id .svc\n  store(${id}_db)\n  $id -> ${id}_db\n}\nexport $brand, .svc\n',
  };
  const r = (p: string) => kit[p];
  const d = parse('import service as svc, $brand as $main from "./kit.yu"\nsvc(b)\ny [color: $main]\n', {
    resolve: r,
  });
  assert.deepEqual(d.diagnostics, []);
  // store() was not imported, but service() still sees it; .svc comes along
  assert.equal(d.nodes.get('b_db')!.props.color, 'violet');
  assert.deepEqual(d.classes.svc, { color: 'violet' });
  assert.equal(d.nodes.get('y')!.props.color, 'violet');
  assert.match(errors(parse('import $secret from "./kit.yu"\n', { resolve: r }))[0].message, /not exported/);
  assert.deepEqual(parse(kit['kit.yu']).exports, ['service', '$brand', '.svc']);
});

test('setProp on a generated node adds a line instead of splicing', async () => {
  const { setProp } = await import('../src/index.ts');
  assert.equal(
    setProp('def s(id) {\n  $id\n}\ns(a)\n', { kind: 'node', id: 'a' }, 'color', 'red'),
    'def s(id) {\n  $id\n}\ns(a)\na [red]\n',
  );
});

test('indented key: value lines are props of the statement above', async () => {
  const { setProp } = await import('../src/index.ts');
  const src =
    '.svc [blue]\n  shape: pill\ngroup "Order service" {\n  color: green\n  api "API" .svc\n    sub: "Node 22, LTS"\n  db\n}\napi -> db: SQL\n  style: dashed\ntitle: T\n';
  const d = parse(src);
  assert.deepEqual(d.diagnostics, []);
  assert.deepEqual(d.classes.svc, { color: 'blue', shape: 'pill' });
  assert.deepEqual(d.groups.get('order-service')!.props, { color: 'green' });
  assert.equal(d.groups.get('order-service')!.label, 'Order service');
  assert.deepEqual(d.nodes.get('api')!.props, { sub: 'Node 22, LTS' });
  assert.deepEqual(d.edges[0].props, { style: 'dashed' });
  assert.equal(d.settings.title, 'T');
  // a class alone on its line, props below
  assert.deepEqual(parse('.svc\n  color: blue\n  shape: rounded\n').classes.svc, { color: 'blue', shape: 'rounded' });
  // the editor edits the prop line, and adds new keys in the same style
  let s = setProp(src, { kind: 'node', id: 'api' }, 'sub', 'Bun');
  s = setProp(s, { kind: 'node', id: 'api' }, 'color', 'red');
  assert.match(s, /  api "API" \.svc\n    sub: Bun\n    color: red\n  db/);
  s = setProp(s, { kind: 'edge', id: 'api->db' }, 'style', null);
  assert.match(s, /api -> db: SQL\ntitle: T/);
  // warnings point at the prop line
  assert.equal(parse('a\n  colour: red\n').diagnostics[0].line, 2);
});

test('a bare value names its key', () => {
  const d = parse('db [cylinder, amber]\nx -> y: [dotted, thick, orthogonal]\n');
  assert.deepEqual(d.nodes.get('db')!.props, { shape: 'cylinder', color: 'amber' });
  assert.deepEqual(d.edges[0].props, { dotted: 'true', thick: 'true', curve: 'orthogonal' });
  assert.deepEqual(d.diagnostics, []);
  // edge props on the target node: the warning says where they go
  assert.match(parse('a -> b [thick]\n').diagnostics[0].message, /edge prop.*a -> b: \[thick\]/);
});

test('svg carries a text description for screen readers', () => {
  const svg = render('subtitle: Checkout\nweb "Web" -> api "API": calls\n', { idPrefix: 'm' }).svg;
  assert.match(svg, /aria-describedby="m-desc"/);
  assert.match(svg, /<desc id="m-desc">Checkout\. 2 nodes, 1 edges: Web to API \(calls\)\.<\/desc>/);
});
