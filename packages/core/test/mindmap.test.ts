import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, parse, render, setPartTone, renderText } from '../src/index.ts';
import { mindmapEditing, mindmapKind } from '../src/plugins/mindmap.ts';
import { panelHandles } from '../src/core/edit/editing.ts';

type MNode = { text: string; tone?: string; children: MNode[] };

const SRC = `mindmap m "Plan" {
  **Launch**
    Marketing [pink]
      Blog
      - Newsletter
    Product
      Beta [#16a34a]
    Sales
}
`;

test('mindmap: indentation builds one tree, bullets are optional', () => {
  const d = parse(SRC);
  assert.deepEqual(d.diagnostics, []);
  const root = d.panels.find((x) => x.id === 'm')!.data as MNode;
  assert.equal(root.text, '**Launch**');
  assert.deepEqual(
    root.children.map((c) => c.text),
    ['Marketing', 'Product', 'Sales'],
  );
  assert.deepEqual(
    root.children[0].children.map((c) => c.text),
    ['Blog', 'Newsletter'],
  );
  assert.equal(root.children[0].tone, 'pink');
  assert.equal(root.children[1].children[0].tone, '#16a34a');
});

test('mindmap: warns about a second root and a bad shape', () => {
  const d = parse('mindmap m {\n  A\n  B\n    C [shape: blob]\n}\n');
  const msgs = d.diagnostics.map((x) => x.message).join('\n');
  assert.match(msgs, /not indented under the root "A"/);
  assert.match(msgs, /unknown shape "blob"/);
});

test('mindmap: a line as shallow as the root goes under it', () => {
  // unlike ishikawa, the line counts as one level in: a deeper line after it
  // nests under it, a line one space in is its sibling
  const d = parse('mindmap m {\n  A\n  B\n    C\n   D\n}\n');
  const root = d.panels[0].data as MNode;
  assert.deepEqual(
    root.children.map((c) => [c.text, c.children.map((k) => k.text)]),
    [
      ['B', ['C']],
      ['D', []],
    ],
  );
});

test('mindmap: renders every layout with branch colors', () => {
  for (const layout of ['both', 'vertical', 'right', 'left', 'down', 'up', 'radial']) {
    const r = render(SRC.replace('"Plan" {', `"Plan" {\n  sides: ${layout}`));
    assert.deepEqual(r.diagnostics, [], layout);
    for (const t of ['Launch', 'Marketing', 'Newsletter', 'Beta', 'Sales']) {
      assert.ok(r.svg.includes(t), `${layout}: ${t}`);
    }
    assert.ok(r.layout.panels[0].box.w > 100);
  }
  // mono drops the palette for branches without a tone
  assert.notEqual(render(SRC.replace('"Plan" {', '"Plan" {\n  colors: mono')).svg, render(SRC).svg);
});

test('mindmap: vertical layouts grow branches above and below the root', () => {
  const ys = (layout: string) => {
    const svg = render(SRC.replace('"Plan" {', `"Plan" {\n  sides: ${layout}`)).svg;
    const texts = [...svg.matchAll(/<text x="[\d.]+" y="([\d.]+)"[^>]*>(?:<tspan[^>]*>)?([^<]+)/g)].map(
      (m) => [m[2], Number(m[1])] as const,
    );
    const at = (t: string) => texts.find(([s]) => s.includes(t))![1];
    return { root: at('Launch'), marketing: at('Marketing'), sales: at('Sales') };
  };
  const down = ys('down');
  assert.ok(down.marketing > down.root && down.sales > down.root);
  const up = ys('up');
  assert.ok(up.marketing < up.root && up.sales < up.root);
  // the first branches go on top, the rest below
  const v = ys('vertical');
  assert.ok(v.marketing < v.root && v.sales > v.root);
  // drag handles move branches sideways
  const h = panelHandles(render(SRC.replace('"Plan" {', '"Plan" {\n  sides: vertical')).layout.panels[0]);
  assert.ok(h.every((x) => x.axis === 'x'));
});

test('mindmap: radial puts branches on a ring around the root', () => {
  const r = render(SRC.replace('"Plan" {', '"Plan" {\n  sides: radial'));
  assert.deepEqual(r.diagnostics, []);
  const at = (t: string) => {
    const m = r.svg.match(new RegExp(`<text x="([\\d.]+)" y="([\\d.]+)"[^>]*>(?:<tspan[^>]*>)?[^<]*${t}`))!;
    return [Number(m[1]), Number(m[2])];
  };
  const [rx, ry] = at('Launch');
  const dist = (t: string) => Math.hypot(at(t)[0] - rx, at(t)[1] - ry);
  // the first branch starts at the top; leaves sit further out than branches
  assert.ok(at('Marketing')[1] < ry);
  assert.ok(dist('Newsletter') > dist('Marketing'));
  assert.ok(dist('Beta') > dist('Product'));
  // no drag handles: slices follow leaf counts
  assert.deepEqual(panelHandles(r.layout.panels[0]), []);
});

test('mindmap: parts, tones and drag handles', () => {
  const r = render(SRC);
  const p = r.layout.panels[0];
  // a first child has nothing above it to make room from
  assert.deepEqual(
    panelHandles(p).map((h) => h.part),
    ['Newsletter', 'Sales'],
  );
  assert.match(setPartTone(SRC, 'm', 'Blog', 'red'), /Blog \[red\]/);
  assert.match(setPartTone(SRC, 'm', 'Marketing', null), /\n {4}Marketing\n/);
  assert.match(setPartTone(SRC, 'm', 'n1', 'blue'), /\*\*Launch\*\* \[blue\]/);
  assert.match(setPartTone(SRC, 'm', 'Beta', 'red'), /Beta \[red\]\n/);
  const moved = render(SRC + 'layout {\n  m Newsletter by 40\n}\n').layout.panels[0];
  assert.ok(moved.box.h > p.box.h);
});

test('mindmap: thousands of levels deep render without overflowing the stack', () => {
  const lines = Array.from({ length: 3000 }, (_, i) => ' '.repeat(i + 2) + `n${i}`);
  const r = render(`mindmap m {\n${lines.join('\n')}\n}\n`);
  assert.deepEqual(r.diagnostics, []);
  assert.ok(r.svg.includes('n2999'));
});

test('mindmap: a bracket that is not props stays part of the text', () => {
  const src = 'mindmap m {\n  Root\n    See RFC [draft]\n    Beta [green, shape: pill]\n}\n';
  const root = parse(src).panels[0].data as { children: (MNode & { shape?: string })[] };
  assert.deepEqual(
    root.children.map((c) => [c.text, c.tone, c.shape]),
    [
      ['See RFC [draft]', undefined, undefined],
      ['Beta', 'green', 'pill'],
    ],
  );
  assert.match(setPartTone(src, 'm', 'n2', 'red'), /See RFC \[draft\] \[red\]\n/);
  assert.match(setPartTone(src, 'm', 'Beta', null), /Beta \[shape: pill\]\n/);
});

test('mindmap: node text props and a header font-size', () => {
  const src =
    'mindmap m {\n  font-size: 20\n  Root\n    A [text-color: #ff0000, font-size: 30, font-weight: 300]\n    B [font-size: big]\n}\n';
  const { svg, diagnostics } = render(src);
  assert.deepEqual(diagnostics, []);
  assert.match(svg, /font-size="24" font-weight="700"[^>]*><tspan[^>]*>Root</);
  assert.match(svg, /font-size="30" font-weight="300"[^>]*><tspan fill="#ff0000"[^>]*>A</);
  // a bracket with a value that is not a number stays text
  assert.match(svg, /font-size="20" font-weight="600"[^>]*><tspan[^>]*>B \[font-size: big\]</);
});

test('mindmap: a second panel with the same id is reported', () => {
  const d = parse('mindmap m {\n  A\n}\nmindmap m {\n  B\n}\n');
  assert.deepEqual(
    d.diagnostics.map((x) => [x.line, x.severity]),
    [[4, 'warning']],
  );
  assert.match(d.diagnostics[0].message, /panel id "m" is already used on line 1/);
});

const ed = (edit: Parameters<typeof editPart>[2], src = SRC) => editPart(src, 'm', edit);
/** the body lines of an edited map */
const lines = (src: string) => src.split('\n').slice(1, src.split('\n').indexOf('}'));

test('mindmap: parts carry depth, fields, values and actions', () => {
  const parts = mindmapEditing.parts!(parse(SRC).panels[0].data as any);
  assert.deepEqual(
    parts.map((p) => [p.id, p.kind, p.depth]),
    [
      ['n1', 'root', 0],
      ['Marketing', 'branch', 1],
      ['Blog', 'node', 2],
      ['Newsletter', 'node', 2],
      ['Product', 'branch', 1],
      ['Beta', 'node', 2],
      ['Sales', 'branch', 1],
    ],
  );
  assert.deepEqual(parts[0].actions, ['add']);
  assert.equal(parts[0].adds, 'branch');
  assert.deepEqual(parts[2].actions, ['up', 'down', 'remove', 'add']);
  assert.deepEqual(Object.keys(parts[0].fields!), ['text', 'shape', 'text-color', 'font-size', 'font-weight']);
  const styled = `mindmap m {\n  Root\n    Leaf [red, shape: pill, text-color: white, font-size: 18, font-weight: 300]\n}\n`;
  assert.deepEqual(mindmapEditing.parts!(parse(styled).panels[0].data as any)[1].values, {
    text: 'Leaf',
    shape: 'pill',
    'text-color': 'white',
    'font-size': '18',
    'font-weight': '300',
  });
  assert.equal(mindmapEditing.adds, 'branch');
  assert.ok(mindmapKind.help?.sides && mindmapKind.help.colors);
});

test('mindmap: sets text and tail props, keeping the rest of the line', () => {
  let r = ed({ op: 'set', id: 'Beta', key: 'text', value: 'Open beta' });
  assert.deepEqual(lines(r.source)[5], '      Open beta [#16a34a]');
  assert.equal(r.id, 'n6');
  r = ed({ op: 'set', id: 'Newsletter', key: 'text', value: 'Mail' });
  assert.equal(lines(r.source)[3], '      - Mail');
  assert.equal(r.id, 'Mail');
  r = ed({ op: 'set', id: 'Beta', key: 'shape', value: 'pill' });
  assert.equal(lines(r.source)[5], '      Beta [#16a34a, shape: pill]');
  r = editPart(r.source, 'm', { op: 'set', id: 'Beta', key: 'text-color', value: 'white' });
  r = editPart(r.source, 'm', { op: 'set', id: 'Beta', key: 'font-size', value: '18' });
  r = editPart(r.source, 'm', { op: 'set', id: 'Beta', key: 'font-weight', value: '700' });
  assert.equal(
    lines(r.source)[5],
    '      Beta [#16a34a, shape: pill, text-color: white, font-size: 18, font-weight: 700]',
  );
  r = editPart(r.source, 'm', { op: 'set', id: 'Beta', key: 'shape', value: '' });
  r = editPart(r.source, 'm', { op: 'set', id: 'Beta', key: 'color', value: null });
  assert.equal(lines(r.source)[5], '      Beta [text-color: white, font-size: 18, font-weight: 700]');
  assert.equal(render(r.source).diagnostics.length, 0);
  // a bracket that is text stays text
  const rfc = `mindmap m {\n  Root\n    See RFC [draft]\n}\n`;
  r = editPart(rfc, 'm', { op: 'set', id: 'n2', key: 'shape', value: 'box' });
  assert.match(r.source, /See RFC \[draft\] \[shape: box\]/);
});

test('mindmap: refuses values that do not fit or would not read back', () => {
  for (const [key, value] of [
    ['shape', 'hexagon'],
    ['font-size', 'big'],
    ['text-color', 'notacolor'],
    ['text', ''],
    ['text', '- bullet'],
    ['nope', 'x'],
  ] as const) {
    assert.equal(ed({ op: 'set', id: 'Beta', key, value }).source, SRC, `${key}: ${value}`);
  }
  // a bracket on a line without props would read as the props tail
  assert.equal(ed({ op: 'set', id: 'Blog', key: 'text', value: 'Tail [red]' }).source, SRC);
});

test('mindmap: moves, removes and adds nodes with their subtrees', () => {
  let r = ed({ op: 'up', id: 'Product' });
  assert.deepEqual(lines(r.source), [
    '  **Launch**',
    '    Product',
    '      Beta [#16a34a]',
    '    Marketing [pink]',
    '      Blog',
    '      - Newsletter',
    '    Sales',
  ]);
  assert.equal(r.id, 'Product');
  r = ed({ op: 'down', id: 'Marketing' });
  assert.equal(lines(r.source)[1], '    Product');
  assert.equal(r.id, 'Marketing');
  assert.equal(ed({ op: 'up', id: 'Marketing' }).source, SRC);
  assert.equal(ed({ op: 'down', id: 'Newsletter' }).source, SRC);
  assert.equal(ed({ op: 'up', id: 'n1' }).source, SRC);
  r = ed({ op: 'remove', id: 'Marketing' });
  assert.deepEqual(lines(r.source), ['  **Launch**', '    Product', '      Beta [#16a34a]', '    Sales']);
  assert.equal(ed({ op: 'remove', id: 'n1' }).source, SRC);
  // a child goes last, in its siblings' indentation and bullet
  r = ed({ op: 'add', id: 'Marketing' });
  assert.equal(lines(r.source)[4], '      - New idea');
  assert.equal(r.id, 'n5');
  r = ed({ op: 'add', id: 'Newsletter' });
  assert.equal(lines(r.source)[4], '        - New idea');
  r = ed({ op: 'add', id: 'Sales' });
  assert.equal(lines(r.source)[7], '      New idea');
  r = ed({ op: 'add' });
  assert.equal(lines(r.source)[7], '    New branch');
  r = editPart(r.source, 'm', { op: 'add' });
  assert.equal(lines(r.source)[8], '    New branch 2');
  assert.equal(render(r.source).diagnostics.length, 0);
  r = editPart('mindmap m {\n}\n', 'm', { op: 'add' });
  assert.match(r.source, /Central idea/);
});

test('mindmap: text form is an indented tree', () => {
  const src = `mindmap m "Plan" {
  **Launch**
    Marketing [pink]
      Blog
    Sales
}`;
  assert.deepEqual(renderText(src).text.trimEnd().split('\n'), [
    'Plan',
    'Launch',
    '├── Marketing',
    '│   └── Blog',
    '└── Sales',
  ]);
  assert.deepEqual(renderText(src, { ascii: true }).text.trimEnd().split('\n').slice(1), [
    'Launch',
    '|-- Marketing',
    '|   `-- Blog',
    '`-- Sales',
  ]);
});
