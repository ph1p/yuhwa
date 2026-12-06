import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parse,
  render,
  use,
  themes,
  createTheme,
  getTheme,
  themeNames,
  THEME_KEYS,
  THEMES,
  THEME_NAMES,
  SCHEMES,
  fontStack,
} from '../src/index.ts';

const warnings = (src: string, opts = {}) => render(src, opts).diagnostics.map((d) => `${d.severity}: ${d.message}`);

test('every theme renders the graph and panels without errors, on its own background', () => {
  use(themes);
  const src = [
    'a [blue] -> b: go',
    'group g {\n  c\n}',
    'b -> c',
    'sequence s {\n  a -> b: hi\n  b --> a: ok\n}',
    'chart load [type: column] {\n  mon: 3\n  tue: 5\n}',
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
    // a light/dark pair draws both of its themes
    const drawn = SCHEMES[name] ? [SCHEMES[name].light, SCHEMES[name].dark] : [name];
    for (const t of drawn) {
      const bg = THEMES[t].background;
      assert.ok(bg === 'none' || r.svg.includes(bg), `${name}: background ${bg} of ${t} missing`);
    }
  }
  assert.equal(THEMES.ocean.dark, true);
  assert.equal(THEMES.sepia.dark, false);
});

test('a theme block defines a custom theme', () => {
  const r = render(
    'theme brand {\n  base: paper\n  background: #fffaf0\n  node-fill: #fde68a\n  edge-color: orange\n}\ntheme: brand\na -> b\n',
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
    'theme tiny [base: brand, radius: 0]\ntheme brand [base: midnight, accent: orange]\ntheme empty {}\ntheme: tiny\na\n',
  );
  assert.deepEqual(d.diagnostics, []);
  assert.deepEqual(Object.keys(d.themes!), ['tiny', 'brand', 'empty']);
  const t = getTheme('tiny', d.themes);
  assert.equal(t.name, 'tiny');
  assert.equal(t.radius, 0);
  assert.equal(t.dark, true, 'dark comes through brand from midnight');
  assert.equal(t.background, THEMES.midnight.background);
  // a cycle falls back instead of looping
  const loop = parse('theme a [base: b]\ntheme b [base: a]\ntheme: a\nx\n');
  assert.ok(getTheme('a', loop.themes).background);
});

test('a custom theme may override a built-in name', () => {
  const d = parse('theme midnight [background: #000000]\ntheme: midnight\na\n');
  assert.deepEqual(d.diagnostics, []);
  const t = getTheme('midnight', d.themes);
  assert.equal(t.background, '#000000');
  assert.equal(t.dark, true, 'base defaults to the built-in of the same name');
});

test('theme definitions warn on unknown keys, colours and bases', () => {
  const w = warnings('theme brand {\n  backgroud: red\n  node-fill: bleu\n  base: nightmid\n}\n');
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
  const r = render('theme brand [background: #102030]\nchart c [theme: brand] {\n  a: 1\n}\n');
  assert.deepEqual(r.diagnostics, []);
  assert.ok(r.svg.includes('#102030'));
  assert.ok(warnings('chart c [theme: brnad] {\n  a: 1\n}\n').some((m) => /Unknown theme "brnad"/.test(m)));
});

test('exported themes come through imports', () => {
  const fs: Record<string, string> = {
    'kit.yu': 'export theme brand {\n  accent: orange\n}\ntheme local [accent: red]\nk\n',
  };
  const resolve = (p: string) => fs[p];
  let d = parse('import "./kit.yu"\ntheme: brand\na\n', { resolve, file: 'main.yu' });
  assert.deepEqual(d.diagnostics, []);
  assert.ok(d.themes?.brand);
  assert.ok(d.themes?.local, 'themes travel like classes, exported or not');
  d = parse('import { brand } from "./kit.yu"\ntheme: brand\n', { resolve, file: 'main.yu' });
  assert.deepEqual(d.diagnostics, []);
  assert.ok(d.themes?.brand);
  // the importer's own definition wins
  d = parse('theme brand [accent: blue]\nimport "./kit.yu"\n', { resolve, file: 'main.yu' });
  assert.equal(d.themes?.brand.accent, 'blue');
});

test('createTheme builds a theme from the flat keys', () => {
  const t = createTheme('brand', { base: 'paper', dark: 'true', 'node-fill': 'blue', font: 'mono', shadow: 'none' });
  assert.equal(t.name, 'brand');
  assert.equal(t.dark, true);
  assert.equal(t.shadow, null);
  assert.equal(t.mono, true);
  assert.ok(t.node.fill.startsWith('#'));
  for (const k of ['base', 'background', 'node-fill', 'edge-color', 'accent']) {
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
