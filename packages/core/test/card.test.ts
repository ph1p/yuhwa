import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/core/parse.ts';
import { cardBlock, parseInline, parseBody } from '../src/core/card.ts';
import { render, getTheme } from '../src/index.ts';
import { fromJSON } from '../src/convert/json.ts';

test('a node line ending in { collects a dedented body', () => {
  const diagram = parse('a "A" [caps: true] {\n    ✓ one\n      two\n}\nb\na -> b');
  assert.deepEqual(
    diagram.diagnostics.filter((d) => d.severity === 'error'),
    [],
  );
  const a = diagram.nodes.get('a')!;
  assert.deepEqual(a.body, ['✓ one', '  two']);
  assert.deepEqual(a.bodyLines, [0, 3]);
  assert.ok(diagram.nodes.has('b'));
  assert.equal(diagram.edges.length, 1);
});

test('an unclosed body is an error', () => {
  const { diagnostics } = parse('a {\n  x');
  assert.ok(diagnostics.some((d) => d.severity === 'error' && /missing a closing "}"/.test(d.message)));
});

test('inline markup splits into styled segments', () => {
  const segs = parseInline('**b** {muted | m} ~~s~~ `c` {chip, green | ok} {red | r} {nope: x}');
  const kinds = segs.filter((s) => s.text.trim()).map((s) => [s.kind, s.text]);
  assert.deepEqual(kinds.slice(0, 5), [
    ['bold', 'b'],
    ['muted', 'm'],
    ['strike', 's'],
    ['accent', 'c'],
    ['chip', 'ok'],
  ]);
  assert.ok(segs.some((s) => s.text === 'r' && s.color));
  assert.ok(
    segs.some((s) => s.text.includes('{nope: x}')),
    'unknown tone stays literal',
  );
});

test('body rows: right split, rule, gap, bars and tables', () => {
  const rows = parseBody(['a || b', '---', '', 'bars [green]: 1, 2, 3', '| k | v |', '|---|---|', '| x | 1 |']);
  assert.deepEqual(
    rows.map((r) => r.kind),
    ['text', 'rule', 'gap', 'bars', 'table'],
  );
});

test('cards, captions and the terminal theme render', () => {
  const src =
    'theme: terminal\nsubtitle: sub line\ntitle: T\na "A" [meta: m, caps: true] {\n  ✓ `x` || [[ok]]\n  bars: 1 2 3\n}\na -> b: go [caption: below, rotate: true]';
  const { svg, diagnostics } = render(src);
  assert.deepEqual(diagnostics, []);
  assert.match(svg, /sub line/);
  assert.match(svg, />A</i);
  assert.match(svg, />below</);
  assert.match(svg, /rotate\(-90/);
  assert.ok(svg.includes(getTheme('terminal').background));
});

test('JSON node body becomes a { } block', () => {
  const { source, errors } = fromJSON({ nodes: [{ id: 'a', body: ['x', 'y'] }] });
  assert.deepEqual(errors, []);
  assert.equal(source, 'a {\n  x\n  y\n}\n');
});

test('setting a prop on a card keeps its body', async () => {
  const { setProp } = await import('../src/core/edit.ts');
  const out = setProp('a "A" {\n  x\n}\n', { kind: 'node', id: 'a' }, 'color', 'green');
  assert.equal(out, 'a "A" [green] {\n  x\n}\n');
});

test('two-way flow animates both directions with seamless loops', () => {
  const { svg } = render('a <-> b: [flow]');
  assert.match(svg, /animation-direction:reverse/);
  for (const m of svg.matchAll(/stroke-dasharray="([\d. ]+)"[^>]*--mf:(-[\d.]+)px/g)) {
    const period = m[1].split(' ').reduce((x, y) => x + Number(y), 0);
    const turns = -Number(m[2]) / period;
    assert.ok(Math.abs(turns - Math.round(turns)) < 1e-6, `shift ${m[2]} is not a multiple of ${period}`);
  }
});

test('body-size, body-color, body-weight and line-height style the card body', () => {
  const src = (props: string) => `a "A" [${props}] {\n  one\n  {green: two}\n}`;
  const plain = render(src('meta: x'));
  const styled = render(src('body-size: 16, body-color: #ff0000, body-weight: 600, line-height: 2'));
  assert.deepEqual(styled.diagnostics, []);
  const body = styled.svg.match(/<g class="body".*?<\/g>/)![0];
  assert.match(body, /font-size="16" fill="#ff0000"[^>]*font-weight="600">one</);
  // inline colors still win over body-color
  assert.doesNotMatch(body, /fill="#ff0000"[^>]*>two</);
  // the header keeps the node text color
  assert.match(styled.svg, /font-weight="500"[^>]*>A</);
  const ys = [...body.matchAll(/y="([\d.]+)"/g)].map((m) => Number(m[1]));
  assert.equal(ys[1] - ys[0], 32);
  const h = (svg: string) => Number(svg.match(/<svg[^>]*height="([\d.]+)"/)![1]);
  assert.ok(h(styled.svg) > h(plain.svg));
});

test('card body props are known to the linter', () => {
  const { diagnostics } = render('a [body-size: big, body-color: blue] {\n  x\n}');
  assert.ok(diagnostics.some((d) => /body-size/.test(d.message)));
  assert.ok(!diagnostics.some((d) => /unknown/i.test(d.message) && /body-color/.test(d.message)));
});

test('card: the meta text widens only the first row it sits on', () => {
  const theme = getTheme('default');
  const measure = (text: string, size: number) => text.length * size * 0.6;
  const base = {
    caps: false,
    mono: false,
    frameless: true,
    fontSize: 14,
    weight: 600,
    bodySize: 13,
    bodyWeight: 400,
    lineHeight: 1.4,
  };
  const longSub = 'a much longer second line under it';
  const plain = cardBlock({ ...base, label: 'A', sub: longSub }, theme, measure);
  const withMeta = cardBlock({ ...base, label: 'A', sub: longSub, meta: '3' }, theme, measure);
  assert.equal(withMeta.w, plain.w);
  // without a label the sub lines still count
  const noLabel = cardBlock({ ...base, label: '', sub: longSub, meta: '3' }, theme, measure);
  assert.ok(noLabel.w >= measure(longSub, noLabel.subSize));
});
