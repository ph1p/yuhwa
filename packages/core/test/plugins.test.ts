import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render, use, registry, portOn, SHAPES, type RowKind, type Box } from '../src/index.ts';
import { approxMeasure } from '../src/core/measure.ts';
import { parseInline, segsW, splitBars, splitHead } from '../src/core/inline.ts';
import { getTheme } from '../src/core/theme.ts';

const noNaN = (svg: string) => assert.ok(!/NaN|Infinity/.test(svg), 'svg has NaN or Infinity');

const errors = (r: ReturnType<typeof render>) => r.diagnostics.filter((d) => d.severity === 'error');

test('built-in plugins are registered once', () => {
  const names = registry.plugins.map((p) => p.name);
  for (const n of ['themes', 'charts', 'tables', 'frames', 'footer']) {
    assert.equal(names.filter((x) => x === n).length, 1);
  }
  use(...registry.plugins);
  assert.equal(registry.plugins.length, names.length);
});

test('chart rows render without warnings', () => {
  const r = render(
    'a "A" {\n  spark blue: 3 5 4 8\n  progress green: 72% tests\n  progress: 9/12 deploys\n  stat: 99.9% uptime | 42ms p95\n  bars: 1 2 3\n}',
  );
  assert.deepEqual(r.diagnostics, []);
  assert.match(r.svg, /72%|tests/);
  assert.match(r.svg, /uptime/);
});

test('frames draw chrome and are linted', () => {
  const r = render('app "Shop" [frame: browser shop.example.com] {\n  hi\n}');
  assert.deepEqual(r.diagnostics, []);
  assert.match(r.svg, /class="frame"/);
  assert.match(r.svg, /shop\.example\.com/);
  const bad = render('app "Shop" [frame: tablet]');
  assert.ok(bad.diagnostics.some((d) => /frame/.test(d.message)));
});

test('footer and title take inline markup', () => {
  const r = render('title: Release **v2**\nfooter: **left** | `mid` | right\na -> b');
  assert.deepEqual(errors(r), []);
  assert.match(r.svg, /class="footer"/);
  assert.match(r.svg, /font-weight="700"[^>]*>v2|>v2</);
  assert.ok(!r.svg.includes('**'));
  const foot = r.layout.decor.find((d) => d.name === 'footer')!;
  assert.ok(foot.area.y >= Math.max(...[...r.layout.nodes.values()].map((n) => n.y + n.h)));
});

test('a custom row plugin claims its lines', () => {
  const dots: RowKind<{ kind: 'dots'; on: number; of: number }> = {
    kind: 'dots',
    parse(line) {
      const m = line.match(/^dots:\s*(\d+)\s*\/\s*(\d+)$/);
      return m ? { kind: 'dots', on: +m[1], of: +m[2] } : null;
    },
    measure: (r, { fs }) => ({ w: r.of * fs, h: fs * 1.2 }),
    render: (r, box, { fs }) =>
      Array.from({ length: r.of }, (_, i) => `<circle class="dot" cx="${box.x + fs * i}" cy="${box.y}" r="2"/>`).join(
        '',
      ),
  };
  use({ name: 'test-dots', rows: [dots] });
  const r = render('x "Rating" {\n  dots: 3/5\n}');
  assert.equal(r.svg.match(/class="dot"/g)?.length, 5);
});

test('built-in shapes and markers come from plugins', () => {
  const byName = (n: string) => registry.plugins.find((p) => p.name === n);
  assert.ok(byName('shapes')?.shapes?.some((s) => s.name === 'cylinder' && s.aliases?.includes('db')));
  assert.ok(byName('markers')?.markers?.some((m) => m.name === 'dot'));
  const r = render('a "A" [shape: cylinder]\nb "B" [ellipse]\na -> b: [tail: dot]');
  assert.deepEqual(r.diagnostics, []);
  assert.equal(r.layout.nodes.get('a')?.shape, 'cylinder');
  assert.equal(r.layout.nodes.get('b')?.shape, 'ellipse');
  assert.match(r.svg, /<circle /);
});

test("another tool's shape name is not accepted: the warning names the shape", () => {
  const r = render('a "A" [shape: db]\nb "B" [oval]');
  assert.deepEqual(
    r.diagnostics.map((d) => d.message),
    ['Unknown shape "db": write shape: cylinder', 'Unknown node prop "oval": write [ellipse]'],
  );
  assert.equal(r.layout.nodes.get('a')?.shape, 'rounded');
});

test('a plugin shape gets its own ports, and its aliases are hints', () => {
  use({
    name: 'test-lens',
    shapes: [
      {
        name: 'lens',
        aliases: ['eye'],
        textOffset: 3,
        path: (b) => `M${b.x},${b.y}h${b.w}v${b.h}h${-b.w}Z`,
        port: (b, side, t) => portOn(b, side, t, 0.5, (horiz) => (horiz ? b.h / 4 : b.w / 2)),
      },
    ],
  });
  assert.ok(SHAPES.includes('lens'));
  assert.deepEqual(
    render('a [shape: eye]').diagnostics.map((d) => d.message),
    ['Unknown shape "eye": write shape: lens'],
  );
  const r = render('direction: down\na "A" [shape: lens]\nb "B"\na -> b');
  assert.deepEqual(r.diagnostics, []);
  const a = r.layout.nodes.get('a')!;
  assert.equal(a.shape, 'lens');
  // the edge leaves a quarter of the height below the centre, not at the box's bottom
  const start = r.layout.edges[0].start;
  assert.ok(Math.abs(start.y - (a.y + a.h * 0.75)) < 1, `edge starts at ${start.y}`);
});

test('yuhwa/plugin is enough to write a panel', async () => {
  const kit = await import('../src/plugin.ts');
  const p = kit.definePlugin({
    name: 'kit-badge',
    panels: [
      {
        name: 'badge',
        parse: (body: string[]) => body.join(' '),
        measure: (t: string, { fs, measure }) => ({ w: measure(t, fs, 400, false) + 16, h: fs * 2 }),
        render: (t: string, b: Box, { fs, theme }) =>
          kit.textEl(b.x + 8, b.y + b.h / 2, fs, kit.resolveColor('blue', theme, 600) ?? '', kit.esc(t)),
      },
    ],
  });
  use(p);
  const r = render('badge b {\n  a < b\n}');
  assert.deepEqual(errors(r), []);
  assert.match(r.svg, /a &lt; b/);
});

test('footer places items by their widths so they do not overlap', () => {
  const items = ['a very long footer item number one here', 'b', 'c'];
  const r = render(`a -> b\nfooter: ${items.join(' | ')}\n`);
  noNaN(r.svg);
  const g = r.svg.match(/<g class="footer">(.*?)<\/g>/)![1];
  const xs = [...g.matchAll(/<text x="([\d.-]+)"/g)].map((m) => Number(m[1]));
  assert.equal(xs.length, 3);
  const theme = getTheme(undefined);
  const fs = theme.fontSize * 0.82;
  for (let i = 1; i < xs.length; i++) {
    const w = segsW(parseInline(items[i - 1]), fs, theme.mono, approxMeasure);
    assert.ok(xs[i] >= xs[i - 1] + w, `item ${i} starts inside item ${i - 1}`);
  }
});

test('browser frame pill falls back to the node fill when the background is none', () => {
  const r = render('theme brand\n  background: none\ntheme: brand\napp "A" [frame: browser x.com]\n');
  assert.deepEqual(r.diagnostics, []);
  const pill = r.svg.match(/<g class="frame">.*?<rect [^>]*>/)![0];
  assert.doesNotMatch(pill, /<rect [^>]*fill="none"/);
});

test('bar lists keep spans and code whole', () => {
  assert.deepEqual(splitBars('a | {#10b981 | 2 min ago} | `x|y` | '), ['a', '{#10b981 | 2 min ago}', '`x|y`', '']);
  assert.deepEqual(splitHead(' {green | 99.9 %} up time '), ['{green | 99.9 %}', 'up time']);
  assert.deepEqual(splitHead('41ms'), ['41ms', '']);
  const { svg, diagnostics } = render(
    'footer: v2 | updated {#10b981 | 2 min ago}\napi {\n  stat: {green | 99.9%} up | 41ms p95\n}',
  );
  assert.deepEqual(diagnostics, []);
  assert.ok(!svg.includes('{#10b981'), 'span is drawn, not left as text');
  assert.ok(!svg.includes('99.9%}'));
});
