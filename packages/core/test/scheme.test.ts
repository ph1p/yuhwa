import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../src/index.ts';
import { mergeSchemes } from '../src/core/scheme.ts';
import { AFTER_LAYOUT } from '../src/core/extend.ts';

const SRC =
  'title: Auto\ngroup api [color: blue] {\n  web\n  db [shape: cylinder, color: green]\n}\nweb -> db: query\n';

test('theme: paper, midnight keeps the light colours and repaints them in a dark media block', () => {
  const r = render('theme: paper, midnight\n' + SRC);
  assert.deepEqual(r.diagnostics, []);
  const light = render(SRC, { theme: 'paper' }).svg;
  const id = r.svg.match(/^<svg id="([^"]+)"/)![1];
  assert.match(r.svg, /<style>@media \(prefers-color-scheme: dark\)\{/);
  assert.ok(r.svg.includes(`svg#${id} [fill="#fbfaf7"]{fill:#0d1117}`), 'paper background turns midnight');
  // with the style block and marks removed, the light drawing is untouched
  const bare = r.svg
    .replace(/<style>[\s\S]*?<\/style>/, '')
    .replace(/ id="[^"]+"/, '')
    .replace(/ data-yw-[\w-]+="\d+"/g, '')
    .replace(/yuhwa-\w+/g, 'X');
  assert.equal(bare, light.replace(/yuhwa-\w+/g, 'X'));
});

test('the theme option auto works like the setting', () => {
  assert.match(render(SRC, { theme: 'paper, midnight' }).svg, /prefers-color-scheme: dark/);
});

test('theme: paper, midnight lints clean and does not repeat layout warnings', () => {
  const plain = render(SRC);
  const auto = render('theme: paper, midnight\n' + SRC);
  assert.equal(auto.diagnostics.length, plain.diagnostics.length);
});

// an afterLayout hook turns the reuse of the light layout off, so this renders both sides from scratch
function relaid(src: string) {
  AFTER_LAYOUT.push(() => {});
  try {
    return render(src);
  } finally {
    AFTER_LAYOUT.pop();
  }
}

test('theme: paper, midnight draws the dark side from the light layout, as a second layout would', () => {
  const samples = [
    'theme: paper, midnight\n' + SRC,
    // panels compute their geometry while measuring; railroad anchors carry the panel id
    'theme: paper, midnight\nrailroad g "G" {\n  expr = term , { "+" , term } ;\n  term = "x" | "(" , expr , ")" ;\n}\n',
    'theme: paper, midnight\nsequence s "S" {\n  a -> b: hi\n  b --> a: ok\n}\n',
    // a dark side with other metrics is laid out again (and here, sized apart, falls back to light)
    'theme: paper, midnight\ntheme midnight extends paper\n  background: #111111\n  font-size: 18\n' + SRC,
  ];
  for (const src of samples) {
    const a = render(src);
    const b = relaid(src);
    assert.equal(a.svg, b.svg, src);
    assert.deepEqual(a.diagnostics, b.diagnostics, src);
    assert.deepEqual(
      a.diagnostics.filter((d) => d.severity === 'error'),
      [],
      src,
    );
  }
});

test('mergeSchemes marks a light colour that maps to several dark ones', () => {
  const light = '<svg><rect fill="#fff"/><rect fill="#fff"/><rect fill="#000"/></svg>';
  const dark = '<svg><rect fill="#111"/><rect fill="#222"/><rect fill="#eee"/></svg>';
  const { svg, ok } = mergeSchemes(light, dark, 'd');
  assert.ok(ok);
  assert.match(svg, /^<svg id="d">/);
  assert.match(svg, /fill="#fff" data-yw-fill="0"/);
  assert.match(svg, /fill="#fff" data-yw-fill="1"/);
  assert.ok(svg.includes('svg#d [data-yw-fill="0"]{fill:#111}'));
  assert.ok(svg.includes('svg#d [data-yw-fill="1"]{fill:#222}'));
  assert.ok(svg.includes('svg#d [fill="#000"]{fill:#eee}'));
});

test('mergeSchemes falls back to the light drawing when the shapes differ', () => {
  const light = '<svg><rect width="1" fill="#fff"/></svg>';
  const { svg, ok } = mergeSchemes(light, '<svg><rect width="2" fill="#000"/></svg>', 'd');
  assert.equal(ok, false);
  assert.equal(svg, light);
});

test('no theme means the pair paper, midnight', async () => {
  const { THEME_NAMES, hasDarkSide } = await import('../src/index.ts');
  assert.ok(!THEME_NAMES.includes('auto'));
  assert.ok(hasDarkSide(undefined));
  assert.ok(hasDarkSide('paper, midnight'));
  assert.equal(hasDarkSide('paper'), false);
  assert.deepEqual(render('theme: paper, midnight\n' + SRC).diagnostics, []);
});

test('the scheme option draws one side of a pair, or of a diagram without a theme', () => {
  const dark = render(SRC, { theme: 'midnight' }).svg;
  const light = render(SRC, { theme: 'paper' }).svg;
  const strip = (s: string) => s.replace(/yuhwa-\w+/g, 'X');
  assert.equal(strip(render('theme: paper, midnight\n' + SRC, { scheme: 'dark' }).svg), strip(dark));
  assert.equal(strip(render(SRC, { scheme: 'dark' }).svg), strip(dark));
  assert.equal(strip(render(SRC, { scheme: 'light', theme: 'paper, midnight' }).svg), strip(light));
  // a set theme stays
  assert.equal(
    strip(render('theme: paper\n' + SRC, { scheme: 'dark' }).svg),
    strip(render('theme: paper\n' + SRC).svg),
  );
  assert.doesNotMatch(render('theme: paper, midnight\n' + SRC, { scheme: 'light' }).svg, /prefers-color-scheme/);
});

test('completion offers theme names for the theme setting, not auto', async () => {
  const { settingValues, themeValues, propValues } = await import('../src/lsp/values.ts');
  const d = render(SRC).diagram;
  assert.ok(settingValues('theme', d).includes('midnight'));
  assert.ok(!settingValues('theme', d).includes('auto'));
  assert.deepEqual(themeValues('mode'), ['light', 'dark']);
  assert.ok(propValues('theme', 'sequence', d).includes('midnight'));
});
