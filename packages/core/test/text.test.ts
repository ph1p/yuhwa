import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInline, parseSpanStyle, segsW, splitWords } from '../src/core/inline.ts';
import { layout, parse, render } from '../src/index.ts';
import { approxMeasure, FALLBACK_SLACK, startMeasure } from '../src/core/measure.ts';
import { getTheme } from '../src/core/theme.ts';

test('parseSpanStyle reads keys, bare colors and flags', () => {
  assert.deepEqual(parseSpanStyle('color: red, font-size: 18, font-weight: 700, italic'), {
    color: 'red',
    size: 18,
    weight: 700,
    italic: true,
  });
  assert.deepEqual(parseSpanStyle('green, bold'), { color: 'green', weight: 700 });
  assert.deepEqual(parseSpanStyle('font-size: 12, text-color: #f97316'), { size: 12, color: '#f97316' });
  assert.equal(parseSpanStyle('nope: 1'), undefined);
  assert.equal(parseSpanStyle('font-size: big'), undefined);
  assert.equal(parseSpanStyle('size: 18'), undefined);
  assert.deepEqual(parseSpanStyle('font-size: 18px'), { size: 18 });
});

test('keyed spans parse; a color span keeps later bars', () => {
  const [s] = parseInline('{font-size: 18, red | big}');
  assert.equal(s.text, 'big');
  assert.equal(s.size, 18);
  assert.equal(s.color, 'red');
  assert.equal(parseInline('{red | x}')[0].color, 'red');
  const barred = parseInline('{red | a | b}')[0];
  assert.equal(barred.color, 'red');
  assert.equal(barred.text, 'a | b');
  assert.equal(parseInline('{red: x}')[0].kind, 'text');
  assert.equal(parseInline('[[x]]')[0].kind, 'text');
  assert.equal(
    parseInline('{nope | x}')
      .map((x) => x.text)
      .join(''),
    '{nope | x}',
  );
});

test('splitWords never breaks inside markup', () => {
  assert.deepEqual(splitWords('a {font-size: 18 | b c} **d e** f'), ['a', '{font-size: 18 | b c}', '**d e**', 'f']);
});

test('spans style node labels, edge labels and group titles', () => {
  const { svg, diagnostics } = render(
    `group g "{italic | Team} A" {\n  a "{font-size: 20 | Big} a"\n}\nb\na -> b: "{font-weight: 800 | go}"`,
  );
  assert.deepEqual(diagnostics, []);
  assert.match(svg, /font-style="italic"[^>]*>Team</);
  assert.match(svg, /font-size="20"[^>]*>Big</);
  assert.match(svg, /font-weight="800"[^>]*>go</);
});

test('caps labels upper-case text, not markup', () => {
  const { svg } = render(`a "{red | ok} now" [caps]`);
  assert.match(svg, />OK</);
  assert.match(svg, /> NOW</);
});

test('edges, groups and panels take the text props', () => {
  const { svg, diagnostics } = render(
    `group g "G" [font-size: 17, font-weight: 800, italic, text-color: red] {\n  a\n}\nb\na -> b: "hi" [font-size: 15, font-weight: 300, italic]\nsequence s "Seq" {\n  font-size: 19\n  font-weight: 900\n  x -> y: m\n}`,
  );
  assert.deepEqual(diagnostics, []);
  assert.match(svg, /font-size="17"[^>]*font-weight="800"[^>]*>G</);
  assert.match(svg, /font-size="15"[^>]*font-weight="300"[^>]*font-style="italic"[^>]*><tspan[^>]*>hi</);
  assert.match(svg, /font-size="19\.95"[^>]*font-weight="900"[^>]*><tspan[^>]*>Seq</);
});

test('a zero or negative node font-size or font-weight falls back', () => {
  const plain = render('a "A"\n').svg;
  const bad = render('a "A" [font-size: 0, font-weight: -1]\n').svg;
  const label = (svg: string) => svg.match(/<text[^>]*>(?:<tspan[^>]*>)?A</)?.[0].replace(/ x="[^"]*"| y="[^"]*"/g, '');
  assert.ok(label(plain));
  assert.equal(label(bad), label(plain));
});

test("the font prop and span set a text's font family", () => {
  const { svg, diagnostics } = render(
    `group g "G" [font: serif] {\n  a "{font: mono | code} A" [font: "Georgia, serif"]\n}\nb\na -> b: "hi" [font: mono]\nsequence s "Seq" {\n  font: serif\n  x -> y: m\n}`,
  );
  assert.deepEqual(diagnostics, []);
  assert.match(svg, /font-family="ui-serif[^"]*"[^>]*>G</);
  assert.match(svg, /font-family="Georgia, ui-serif[^"]*"[^>]*>(<tspan[^>]*>)*/);
  assert.match(svg, /<tspan[^>]*font-family="'JetBrains Mono'[^"]*"[^>]*>code</);
  assert.match(svg, /font-family="'JetBrains Mono'[^"]*"[^>]*><tspan[^>]*>hi</);
  assert.match(svg, /font-family="ui-serif[^"]*"[^>]*><tspan[^>]*>Seq</);
  assert.equal(parseSpanStyle('font: serif')?.mono, false);
  assert.equal(parseSpanStyle('font: <x>'), undefined);
});

test('a mono font widens the label it measures', () => {
  const w = (src: string) => layout(parse(src)).nodes.get('a')!.w;
  assert.ok(w('a "a wide label here and more" [font: mono]') > w('a "a wide label here and more"'));
});

test('text baselines are baked into y, so viewers without dominant-baseline centre it', () => {
  const { svg, layout: L } = render('D -> B');
  assert.doesNotMatch(svg, /dominant-baseline/);
  // the label sits at the node's centre, its baseline 0.35em below the middle
  for (const id of ['D', 'B']) {
    const n = L.nodes.get(id)!;
    const [, x, y] = svg.match(new RegExp(`<tspan x="([\\d.-]+)" y="([\\d.-]+)">${id}<`))!.map(Number);
    assert.ok(Math.abs(x - (n.x + n.w / 2)) < 0.05, `${id} x ${x}`);
    assert.ok(Math.abs(y - (n.y + n.h / 2 + 0.35 * L.theme.fontSize)) < 0.05, `${id} y ${y}`);
  }
});

test('startMeasure reserves fallback-font room only for the approximation', () => {
  const w = approxMeasure('Annotation text', 14, 400, false);
  assert.equal(startMeasure(approxMeasure)('Annotation text', 14, 400, false), w * FALLBACK_SLACK);
  const real = () => 42;
  assert.equal(startMeasure(real), real);
  // a title frame sized with the approximation holds the wider fallback font
  const title = 'A fairly long diagram title that sets the frame width';
  const svg = render(`title: ${title}\na -> b`).svg;
  const width = Number(svg.match(/viewBox="[^ ]+ [^ ]+ ([\d.]+)/)![1]);
  const size = getTheme('default').fontSize * 1.3;
  assert.ok(width >= 48 + segsW(parseInline(title), size, false, approxMeasure, 650) * FALLBACK_SLACK);
});

test('a weighted chip span writes one font-weight', () => {
  const svg = render('a "{chip, bold | x} y"').svg;
  const chip = svg.match(/<tspan[^>]*>x<\/tspan>/)![0];
  assert.equal(chip.match(/font-weight=/g)?.length, 1);
  assert.match(chip, /font-weight="700"/);
});
