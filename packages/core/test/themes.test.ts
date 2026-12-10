import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parse,
  render,
  renderSides,
  use,
  themes,
  createTheme,
  getTheme,
  themeNames,
  THEME_KEYS,
  THEMES,
  THEME_NAMES,
  fontStack,
  ramp,
  themeKeys,
} from '../src/index.ts';

const warnings = (src: string, opts = {}) => render(src, opts).diagnostics.map((d) => `${d.severity}: ${d.message}`);

test('every theme renders the graph and panels without errors, on its own background', () => {
  use(themes);
  const src = [
    'a [blue] -> b: go',
    'group g {\n  c\n}',
    'b -> c',
    'sequence s {\n  a -> b: hi\n  b --> a: ok\n}',
    'chart load {\n  type: column\n  mon: 3\n  tue: 5\n}',
    'timeline t {\n  2025: beta\n  2026: launch\n}',
  ].join('\n');
  assert.ok(THEME_NAMES.length > 8);
  for (const name of THEME_NAMES) {
    const r = render(src, { theme: name });
    assert.deepEqual(
      r.diagnostics.filter((d) => d.severity === 'error'),
      [],
      name,
    );
    assert.ok(!/NaN|undefined/.test(r.svg), name);
    // a theme with a dark side draws both
    const drawn = [THEMES[name], ...(THEMES[name].darkSide ? [THEMES[name].darkSide] : [])];
    for (const t of drawn) {
      const bg = t.background;
      assert.ok(bg === 'none' || r.svg.includes(bg), `${name}: background ${bg} of ${t.name} missing`);
    }
  }
  assert.equal(THEMES.ocean.dark, true);
  assert.equal(THEMES.sepia.dark, false);
});

test('a theme defines a custom theme', () => {
  const r = render(
    'theme brand extends paper\n  background: #fffaf0\n  node-fill: #fde68a\n  edge-color: orange\ntheme: brand\na -> b\n',
  );
  assert.deepEqual(r.diagnostics, []);
  assert.deepEqual(r.diagram.themes?.brand, {
    base: 'paper',
    background: '#fffaf0',
    'node-fill': '#fde68a',
    'edge-color': 'orange',
  });
  assert.ok(r.svg.includes('#fffaf0'));
  assert.ok(r.svg.includes('#fde68a'));
});

test('one-line themes, empty blocks and base chains', () => {
  const d = parse(
    'theme tiny extends brand [radius: 0]\ntheme brand extends midnight [accent: orange]\ntheme empty\ntheme: tiny\na\n',
  );
  assert.deepEqual(d.diagnostics, []);
  assert.deepEqual(Object.keys(d.themes!), ['tiny', 'brand', 'empty']);
  const t = getTheme('tiny', d.themes);
  assert.equal(t.name, 'tiny');
  assert.equal(t.radius, 0);
  assert.equal(t.dark, true, 'dark comes through brand from midnight');
  assert.equal(t.background, THEMES.midnight.background);
  // a cycle falls back instead of looping
  const loop = parse('theme a extends b\ntheme b extends a\ntheme: a\nx\n');
  assert.ok(getTheme('a', loop.themes).background);
});

test('a custom theme may override a built-in name', () => {
  const d = parse('theme midnight [background: #000000]\ntheme: midnight\na\n');
  assert.deepEqual(d.diagnostics, []);
  const t = getTheme('midnight', d.themes);
  assert.equal(t.background, '#000000');
  assert.equal(t.dark, true, 'base defaults to the built-in of the same name');
});

test('theme definitions warn on unknown keys, colors and bases', () => {
  const w = warnings('theme brand extends nightmid\n  backgroud: red\n  node-fill: bleu\n');
  assert.ok(
    w.some((m) => /Unknown theme key "backgroud".*background/.test(m)),
    w.join('\n'),
  );
  assert.ok(
    w.some((m) => /Unknown color "bleu" for node-fill.*blue/.test(m)),
    w.join('\n'),
  );
  assert.ok(
    w.some((m) => /Unknown base theme "nightmid"/.test(m)),
    w.join('\n'),
  );
  assert.ok(warnings('theme a [radius: 1]\ntheme a [radius: 2]\n').some((m) => /defined twice/.test(m)));
  assert.ok(warnings('theme a {\n  radius: 2\n').some((m) => m.startsWith('error:')));
});

test('extends names the theme to start from; base: is no key', () => {
  const themeOf = (src: string) => getTheme('brand', parse(src).themes);
  assert.equal(themeOf('theme brand extends midnight\n').dark, true, 'bare: no props');
  assert.equal(themeOf('theme brand extends midnight [radius: 0]\n').radius, 0);
  assert.equal(themeOf('theme brand extends midnight\n  radius: 0\n').dark, true);
  assert.deepEqual(warnings('theme brand extends midnight\ntheme: brand\na\n'), []);
  assert.ok(warnings('theme brand extends [radius: 0]\n').some((m) => /error: extends needs the theme/.test(m)));
  assert.ok(warnings('theme brand\n  base: midnight\n').some((m) => /Unknown theme key "base"/.test(m)));
});

test('a theme takes its keys on indented lines, without braces', () => {
  const src =
    'theme brand extends paper [accent: #8b5cf6]\n  background: #fffaf0\n  font: Lora, Georgia, serif\n  series: blue, teal\n\ntheme: brand\na\n';
  const d = parse(src);
  assert.deepEqual(d.diagnostics, []);
  assert.deepEqual(d.themes?.brand, {
    base: 'paper',
    accent: '#8b5cf6',
    background: '#fffaf0',
    font: 'Lora, Georgia, serif',
    series: 'blue, teal',
  });
  // the keys end at the first line that is not indented: `a` is a node
  assert.ok(d.nodes.has('a'));
  // no extends: the theme starts from paper
  assert.equal(parse('theme bare\n  radius: 0\n').themes?.bare.radius, '0');
  const w = warnings('theme brand\n  accent red\n  backgroud: red\n');
  assert.ok(
    w.some((m) => m.startsWith('error: Expected "key: value" or "color NAME: VALUE" in theme brand')),
    w.join('\n'),
  );
  assert.ok(
    w.some((m) => /Unknown theme key "backgroud"/.test(m)),
    w.join('\n'),
  );
  // braces are an error that says how to write it
  const braced = parse('theme brand extends midnight {\n  accent: red\n}\n');
  assert.equal(braced.diagnostics[0].severity, 'error');
  assert.match(braced.diagnostics[0].message, /A theme takes no braces: theme brand extends midnight/);
  // one error only: the theme is still read and its closing brace swallowed
  assert.equal(braced.diagnostics.filter((x) => x.severity === 'error').length, 1);
  assert.equal(braced.themes?.brand.accent, 'red');
});

test('an exported theme and node keep their indented keys', () => {
  const d = parse('export theme brand extends paper\n  accent: orange\nexport db "DB"\n  fill: #ffffff\n');
  assert.deepEqual(d.diagnostics, []);
  assert.equal(d.themes?.brand.accent, 'orange');
  assert.equal(d.nodes.get('db')?.props.fill, '#ffffff');
});

test('a theme is dark when its background is, unless mode says otherwise', () => {
  const themeOf = (src: string) => getTheme('brand', parse(src).themes);
  assert.equal(themeOf('theme brand [background: #16161d]\n').dark, true);
  assert.equal(themeOf('theme brand extends midnight [background: #fffaf0]\n').dark, false);
  assert.equal(themeOf('theme brand [background: #16161d, mode: light]\n').dark, false);
  assert.equal(themeOf('theme brand extends midnight [background: none]\n').dark, true, 'unreadable: the base decides');
});

test('the theme setting sees themes defined later and lists custom names', () => {
  assert.deepEqual(warnings('theme: brand\na\ntheme brand [accent: red]\n'), []);
  const w = warnings('theme brand [accent: red]\ntheme: brnad\na\n');
  assert.ok(
    w.some((m) => /Unknown theme "brnad".*brand/.test(m)),
    w.join('\n'),
  );
  assert.ok(themeNames({ brand: {} }).includes('brand'));
  assert.ok(themeNames().includes('paper'));
});

test('panels take a custom theme', () => {
  const r = render('theme brand [background: #102030]\nchart c {\n  theme: brand\n  a: 1\n}\n');
  assert.deepEqual(r.diagnostics, []);
  assert.ok(r.svg.includes('#102030'));
  assert.ok(warnings('chart c {\n  theme: brnad\n  a: 1\n}\n').some((m) => /Unknown theme "brnad"/.test(m)));
});

test('exported themes come through imports', () => {
  const fs: Record<string, string> = {
    'kit.yu': 'export theme brand\n  accent: orange\ntheme local [accent: red]\nk\n',
  };
  const resolve = (p: string) => fs[p];
  let d = parse('import "./kit.yu"\ntheme: brand\na\n', { resolve, file: 'main.yu' });
  assert.deepEqual(d.diagnostics, []);
  assert.equal(d.themes?.brand.accent, 'orange');
  assert.ok(d.themes?.local, 'themes travel like classes, exported or not');
  d = parse('import brand from "./kit.yu"\ntheme: brand\n', { resolve, file: 'main.yu' });
  assert.deepEqual(d.diagnostics, []);
  assert.ok(d.themes?.brand);
  // the importer's own definition wins
  d = parse('theme brand [accent: blue]\nimport "./kit.yu"\n', { resolve, file: 'main.yu' });
  assert.equal(d.themes?.brand.accent, 'blue');
});

test('createTheme builds a theme from the flat keys', () => {
  const t = createTheme('brand', { base: 'paper', mode: 'dark', 'node-fill': 'blue', font: 'mono', shadow: 'none' });
  assert.equal(t.name, 'brand');
  assert.equal(t.dark, true);
  assert.equal(t.shadow, null);
  assert.equal(t.mono, true);
  assert.ok(t.node.fill.startsWith('#'));
  for (const k of ['mode', 'background', 'node-fill', 'edge-color', 'accent']) {
    assert.ok(k in THEME_KEYS, k);
  }
  use({ name: 'brand-theme', themes: [t] });
  assert.deepEqual(render('theme: brand\na\n').diagnostics, []);
});

test('font takes a fallback list; sans, serif and mono expand; a generic ending stops the default one', () => {
  assert.equal(fontStack('Lora, serif').font, "Lora, ui-serif, Georgia, Cambria, 'Times New Roman', Times, serif");
  assert.equal(fontStack('Lora, Georgia, cursive').font, 'Lora, Georgia, cursive');
  assert.equal(fontStack('Inter').font, 'Inter, ui-sans-serif, system-ui, sans-serif');
  assert.deepEqual(fontStack('"Fira Code", Menlo'), {
    font: '"Fira Code", Menlo, ui-monospace, monospace',
    mono: true,
  });
  assert.equal(fontStack('Inter, Fira Code').mono, false);
});

test('series sets the series colors in a theme; palette is no key', () => {
  const pie = 'chart c {\n  type: pie\n  a: 1\n  b: 2\n  c: 3\n}\n';
  const red = ramp('red', 500)!;
  const orange = ramp('orange', 500)!;
  const { svg, diagnostics } = render(`theme t extends paper [series: red orange]\ntheme: t\n${pie}`);
  assert.deepEqual(diagnostics, []);
  assert.ok(svg.includes(red) && svg.includes(orange));
  assert.ok(!svg.includes(ramp('blue', 500)!), 'the default series is gone');
  const old = render(`theme t extends paper [palette: red orange]\ntheme: t\n${pie}`);
  assert.match(old.diagnostics.map((d) => d.message).join(), /Unknown theme key "palette"/);
  assert.deepEqual(warnings('theme t [series: red bogus]\na -> b'), [
    'warning: series takes colors such as blue, teal, #f59e0b, not "bogus"',
  ]);
  const custom = parse('theme t\n  series: red, orange\n').themes;
  assert.equal(themeKeys(getTheme('t', custom)).series, 'red, orange');
});

test('renderSides: the sides that render draws, parsed once; no dark for a theme of one side', () => {
  const source = 'a -> b';
  const sides = renderSides(source);
  assert.equal(sides.light.svg, render(source, { scheme: 'light' }).svg);
  assert.equal(sides.dark?.svg, render(source, { scheme: 'dark' }).svg);
  assert.equal(sides.light.diagnostics.length, 0);
  assert.equal(renderSides('theme: blueprint\na -> b').dark, undefined);
  assert.equal(renderSides(source, { theme: 'blueprint' }).dark, undefined);
});

test('series takes every color name, the aliases too', () => {
  assert.deepEqual(warnings('theme t [series: violet rose sky emerald]\na -> b'), []);
});

test('the dark theme of a pair can build on the light one', () => {
  const themes = {
    brand: { base: 'paper', radius: '3', shadow: 'none' },
    'brand-night': { base: 'brand', mode: 'dark', background: '#000000' },
  };
  const night = getTheme('brand, brand-night', themes).darkSide!;
  assert.equal(night.name, 'brand-night');
  assert.equal(night.radius, 3, 'the light theme is its base, not paper');
  assert.equal(night.shadow, null, 'a mode flip keeps no shadow as none');
  assert.equal(night.background, '#000000');
  assert.equal(night.darkSide, undefined);
});

test('series aliases draw their color', () => {
  const { svg } = render('theme t [series: violet rose]\ntheme: t\nchart c {\n  type: pie\n  a: 1\n  b: 2\n}\n');
  assert.ok(svg.includes(ramp('violet', 500)!) && svg.includes(ramp('rose', 500)!));
});

const BRAND = 'theme brand extends paper\n  color brand: #f97316\n';

test('a shade of a color name colors a node: [red-600], color: red-600', () => {
  for (const src of ['a [red-600]\n', 'a [color: red-600]\n']) {
    const { svg, diagnostics } = render(src);
    assert.deepEqual(diagnostics, []);
    assert.ok(svg.includes(ramp('red', 600)!), src);
  }
});

test('color NAME: VALUE in a theme names a color of its own', () => {
  const d = parse(`${BRAND}theme: brand\na [brand]\nb [color: brand]\nc [fill: brand-100]\n`);
  assert.deepEqual(d.diagnostics, []);
  assert.equal(d.themes?.brand['color brand'], '#f97316');
  assert.equal(d.nodes.get('a')?.props.color, 'brand', '[brand] is the color, not a flag');
  const palette = getTheme('brand', d.themes).palette!;
  assert.equal(palette.brand.shades.length, 11);
  assert.equal(palette.brand.shades[5], '#f97316', 'the color itself is the 500 shade');
  const { svg, diagnostics } = render(`${BRAND}theme: brand\na [brand]\n`);
  assert.deepEqual(diagnostics, []);
  assert.ok(svg.includes(palette.brand.shades[3]), 'paper draws the border from shade 300');
});

test('a theme color can copy a ramp, list eleven shades or replace a built-in one', () => {
  const shades = [
    '#fff7ed',
    '#ffedd5',
    '#fed7aa',
    '#fdba74',
    '#fb923c',
    '#f97316',
    '#ea580c',
    '#c2410c',
    '#9a3412',
    '#7c2d12',
    '#431407',
  ];
  const src = `theme t extends paper\n  color ink: slate\n  color fire: ${shades.join(' ')}\n  color blue: #1d4ed8\ntheme: t\n`;
  assert.deepEqual(parse(`${src}a\n`).diagnostics, []);
  const palette = getTheme('t', parse(src).themes).palette!;
  assert.equal(palette.ink.shades[5], ramp('slate', 500));
  assert.deepEqual(palette.fire.shades, shades);
  assert.equal(palette.blue.shades[5], '#1d4ed8');
  assert.ok(render(`${src}a [stroke: blue]\n`).svg.includes('#1d4ed8'));
});

test('theme keys take a theme color, and it round-trips', () => {
  const d = parse(`${BRAND}  accent: brand-600\n  series: brand, teal\ntheme: brand\na\n`);
  assert.deepEqual(d.diagnostics, []);
  const theme = getTheme('brand', d.themes);
  assert.equal(theme.accent, theme.palette!.brand.shades[6]);
  assert.equal(themeKeys(theme)['color brand'], '#f97316');
});

test('the dark side of a pair knows the colors of the light one', () => {
  const d = parse(`${BRAND}theme: brand, midnight\na [brand]\n`);
  const night = getTheme('brand, midnight', d.themes).darkSide!;
  assert.ok(night.tone('brand'), 'midnight draws [brand] too');
  assert.notEqual(night.tone('brand')!.fill, getTheme('brand', d.themes).tone('brand')!.fill);
});

test('a bad theme color warns', () => {
  const has = (src: string, re: RegExp) =>
    assert.ok(
      warnings(src).some((m) => re.test(m)),
      warnings(src).join('\n'),
    );
  has('theme t\n  color brand-600: red\n', /Unknown color "brand"/);
  has('theme t\n  color red-650: #000\n', /650 is no shade level/);
  has('theme t\n  color brand: nope\n', /color brand takes one color/);
  has('theme t\n  accent: brnd\n', /Unknown color "brnd"/);
  has('theme t\n  series: brand teal\n', /brand/);
  assert.deepEqual(warnings(`${BRAND}  series: brand teal\n`), []);
  has('a [bleu]\n', /bleu/);
});

test('color NAME-LEVEL sets one shade of a theme color or a built-in one', () => {
  const src = `${BRAND}  color brand-700: #9a3412\n  color red-50: #fff0f0\ntheme: brand\n`;
  const d = parse(`${src}a [brand]\n`);
  assert.deepEqual(d.diagnostics, []);
  const theme = getTheme('brand', d.themes);
  assert.equal(theme.palette!.brand.shades[7], '#9a3412');
  assert.equal(theme.palette!.brand.shades[5], '#f97316', 'the other shades stay');
  assert.equal(theme.palette!.red.shades[0], '#fff0f0');
  assert.equal(theme.palette!.red.shades[5], ramp('red', 500));
  assert.equal(themeKeys(theme)['color brand-700'], '#9a3412');
  assert.ok(render(`${src}a [fill: red-50]\n`).svg.includes('#fff0f0'));
  const has = (text: string, re: RegExp) =>
    assert.ok(
      warnings(text).some((m) => re.test(m)),
      warnings(text).join('\n'),
    );
  has('theme t\n  color nope-700: #000\n', /Unknown color "nope"/);
  has(`${BRAND}  color brand-700: nope\n`, /takes one color/);
});

test('a fill of its own keeps the text readable', () => {
  const textOf = (theme: string, props: string) =>
    render(`theme: ${theme}\na [${props}]\n`).svg.match(/<text[^>]*fill="([^"]+)"/)![1];
  const dark = (hex: string) => parseInt(hex.slice(1, 3), 16) < 100;
  assert.ok(dark(textOf('midnight', 'fill: amber-200')), 'light fill, dark theme: dark text');
  assert.ok(dark(textOf('midnight', 'blue, fill: amber-100')), 'a tone keeps its hue but reads');
  assert.ok(!dark(textOf('paper', 'fill: #111111')), 'dark fill, light theme: light text');
  assert.equal(textOf('midnight', 'fill: amber-200, text-color: #ffffff'), '#ffffff', 'text-color wins');
  const label = render('theme: midnight\na -> b: hi [label-fill: amber-100]\n').svg.match(
    /fill="(#[0-9a-f]{6})"[^>]*>(?:<tspan[^>]*>)?hi</,
  )![1];
  assert.ok(dark(label), 'an edge label on a light label-fill reads too');
});

test('spans take a theme color; an unknown span word stays text', () => {
  const src = `${BRAND}  color brand-300: #fdba74\ntheme: brand\na "{brand | x} {brand-300, bold | y} {text-color: brand | z}"\n`;
  const { svg, diagnostics } = render(src);
  assert.deepEqual(diagnostics, []);
  const shades = getTheme('brand', parse(src).themes).palette?.brand.shades;
  assert.ok(shades);
  assert.ok(svg.includes(`fill="${shades[6]}"`), 'brand at 600');
  assert.ok(svg.includes('fill="#fdba74"'), 'the set brand-300');
  // without the theme, brand is no color: the span stays as written
  assert.match(warnings('a "{brand | x}"').join('\n'), /Unknown span style "brand"/);
  assert.ok(render('a "{brand | x}"').svg.includes('{brand | x}'));
});

test('a group fill of its own keeps the title readable', () => {
  const svg = render('theme: midnight\ng "Title" [fill: amber-200] {\n  a\n}\nh "Plain" {\n  b\n}\n').svg;
  const titleFill = (label: string) => svg.match(new RegExp(`<text[^>]*fill="([^"]*)"[^>]*>${label}`))?.[1];
  assert.ok(titleFill('Plain'));
  assert.notEqual(titleFill('Title'), titleFill('Plain'), 'light title ink on a light fill gets darker');
});

test('[red-600] keeps the tone of red with that shade as the border', () => {
  for (const name of ['paper', 'midnight']) {
    const theme = getTheme(name);
    const svg = render(`theme: ${name}\na [red-600]\nb [red]\n`).svg;
    const red = theme.tone('red')!;
    assert.ok(svg.includes(`stroke="${ramp('red', 600)}"`), name);
    assert.equal(svg.split(`fill="${red.fill}"`).length - 1 >= 2, true, `${name}: both share the fill`);
  }
  const brand = parse(`${BRAND}theme: brand\na [brand-700]\n`);
  assert.deepEqual(brand.diagnostics, []);
});
