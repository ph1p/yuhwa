import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, render, setPartTone } from '../src/index.ts';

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

test('mindmap: renders every layout with branch colours', () => {
  for (const layout of ['both', 'vertical', 'right', 'left', 'down', 'up', 'radial']) {
    const r = render(SRC.replace('"Plan"', `"Plan" [layout: ${layout}]`));
    assert.deepEqual(r.diagnostics, [], layout);
    for (const t of ['Launch', 'Marketing', 'Newsletter', 'Beta', 'Sales']) {
      assert.ok(r.svg.includes(t), `${layout}: ${t}`);
    }
    assert.ok(r.layout.panels[0].box.w > 100);
  }
  // mono drops the palette for branches without a tone
  assert.notEqual(render(SRC.replace('"Plan"', '"Plan" [colors: mono]')).svg, render(SRC).svg);
});

test('mindmap: vertical layouts grow branches above and below the root', () => {
  const ys = (layout: string) => {
    const svg = render(SRC.replace('"Plan"', `"Plan" [layout: ${layout}]`)).svg;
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
  const h = render(SRC.replace('"Plan"', '"Plan" [layout: vertical]')).layout.panels[0].handles;
  assert.ok(h.every((x) => x.axis === 'x'));
});

test('mindmap: radial puts branches on a ring around the root', () => {
  const r = render(SRC.replace('"Plan"', '"Plan" [layout: radial]'));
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
  assert.deepEqual(r.layout.panels[0].handles, []);
});

test('mindmap: parts, tones and drag handles', () => {
  const r = render(SRC);
  const p = r.layout.panels[0];
  // a first child has nothing above it to make room from
  assert.deepEqual(
    p.handles.map((h) => h.part),
    ['Newsletter', 'Sales'],
  );
  assert.match(setPartTone(SRC, 'm', 'Blog', 'red'), /Blog \[red\]/);
  assert.match(setPartTone(SRC, 'm', 'Marketing', null), /\n {4}Marketing\n/);
  assert.match(setPartTone(SRC, 'm', 'n1', 'blue'), /\*\*Launch\*\* \[blue\]/);
  assert.match(setPartTone(SRC, 'm', 'Beta', 'red'), /Beta \[red\]\n/);
  const moved = render(SRC + 'layout {\n  m:Newsletter 40\n}\n').layout.panels[0];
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
    'mindmap m [font-size: 20] {\n  Root\n    A [text: #ff0000, font-size: 30, font-weight: 300]\n    B [font-size: big]\n}\n';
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
