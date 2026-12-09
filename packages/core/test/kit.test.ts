import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  render,
  use,
  unuse,
  createTheme,
  getScheme,
  getTheme,
  THEME_NAMES,
  THEME_KEYS,
  PLAIN_THEMES,
  themeKeys,
  themeSource,
  nearestKit,
  KIT_FILE,
} from '../src/index.ts';
import { processMarkdown } from '../src/markdown.ts';
import { renderFigure } from '../src/integrations/figure.ts';
import { findKit } from '../src/integrations/node.ts';
import { runCli } from '../src/cli/index.ts';
import { YuhwaService } from '../src/lsp/service.ts';

const files: Record<string, string> = {
  '/p/brand.yu': 'theme brand [base: paper, accent: #fb923c]\n',
  '/p/two.yu': 'theme one [accent: red]\ntheme two [accent: blue]\ntheme: one\n',
  '/p/none.yu': 'a -> b\n',
  '/p/pair.yu':
    'theme day [accent: orange]\ntheme night [base: midnight, accent: orange]\ntheme duo [light: day, dark: night]\n',
  '/p/yuhwa.kit.yu': [
    '$brand: violet',
    '.svc [$brand]',
    'theme corp [base: paper, accent: #7c3aed]',
    'theme: corp',
    'direction: down',
    'def svc(id) {',
    '  $id .svc',
    '}',
  ].join('\n'),
  '/p/drawn.yu': '$x: 1\na -> b\n',
  '/p/sub.yu': 'export x "$brand" .svc\n',
};
const resolve = (path: string) => files[path];
const opts = { resolve, file: '/p/x.yu' };
const messages = (r: { diagnostics: { message: string }[] }) => r.diagnostics.map((d) => d.message);
const DARK_QUERY = 'prefers-color-scheme';

describe('light/dark pairs', () => {
  const PAIR =
    'theme day [accent: orange]\ntheme night [base: midnight, accent: orange]\ntheme duo [light: day, dark: night]\n';

  test('a theme with light and dark names is a pair and draws like auto', () => {
    const r = render(`${PAIR}theme: duo\na -> b`);
    assert.deepEqual(messages(r), []);
    assert.ok(r.svg.includes(DARK_QUERY));
    assert.deepEqual(getScheme('duo', r.diagram.themes), { light: 'day', dark: 'night' });
  });

  test('scheme picks one side of a pair', () => {
    const light = render(`${PAIR}theme: duo\na -> b`, { scheme: 'light' });
    const dark = render(`${PAIR}theme: duo\na -> b`, { scheme: 'dark' });
    assert.equal(light.layout.theme.name, 'day');
    assert.equal(dark.layout.theme.name, 'night');
    assert.ok(!light.svg.includes(DARK_QUERY));
  });

  test('a missing side is paper or midnight', () => {
    const r = render('theme deep [dark: ocean]\ntheme: deep\na', { scheme: 'light' });
    assert.equal(r.layout.theme.name, 'paper');
    assert.equal(render('theme deep [dark: ocean]\ntheme: deep\na', { scheme: 'dark' }).layout.theme.name, 'ocean');
  });

  test('dark: true is still a dark theme, not a pair', () => {
    const r = render('theme ink [dark: true, background: #000]\ntheme: ink\na');
    assert.ok(!r.svg.includes(DARK_QUERY));
    assert.equal(getScheme('ink', r.diagram.themes), undefined);
  });

  test('a pair warns on base, pairs as sides and unknown sides', () => {
    const r = render('theme a [light: paper, base: ocean]\ntheme b [light: a]\ntheme c [dark: nope]\nx');
    const text = messages(r).join('\n');
    assert.match(text, /names its light and dark sides: base is not used/);
    assert.match(text, /light side of "b" must be a plain theme/);
    assert.match(text, /Unknown dark theme/);
  });

  test('a plugin adds a pair with schemes, and unuse takes it back', () => {
    const names = [...THEME_NAMES];
    use({
      name: 't-pair',
      themes: [createTheme('tday', { accent: 'violet' }), createTheme('tnight', { base: 'midnight' })],
      schemes: { tduo: { light: 'tday', dark: 'tnight' } },
    });
    assert.ok(THEME_NAMES.includes('tduo'));
    assert.equal(render('theme: tduo\na', { scheme: 'dark' }).layout.theme.name, 'tnight');
    assert.equal(unuse('t-pair'), true);
    assert.deepEqual(THEME_NAMES, names);
    assert.equal(getScheme('tduo'), undefined);
  });
});

describe('one-line themes that follow dark mode', () => {
  test('a theme built on a pair is a pair: its keys style both sides', () => {
    const src = 'theme brand [base: auto, accent: violet]\ntheme: brand\na -> b';
    const r = render(src);
    assert.deepEqual(messages(r), []);
    assert.ok(r.svg.includes(DARK_QUERY));
    const light = render(src, { scheme: 'light' }).layout.theme;
    const dark = render(src, { scheme: 'dark' }).layout.theme;
    assert.equal(light.dark, false);
    assert.equal(dark.dark, true);
    // the palette colour picks a shade per side
    assert.notEqual(light.accent, dark.accent);
    assert.equal(dark.background, render('a', { theme: 'midnight' }).layout.theme.background);
  });

  test('theme: auto [keys] tweaks auto in one line', () => {
    const r = render('theme: auto [accent: violet]\na -> b');
    assert.deepEqual(messages(r), []);
    assert.ok(r.svg.includes(DARK_QUERY));
    assert.deepEqual(r.diagram.themes?.auto, { accent: 'violet' });
    assert.equal(render('theme: auto [accent: violet]\na', { scheme: 'dark' }).layout.theme.dark, true);
  });

  test('theme: name [keys] tweaks a plain theme, and checks the keys', () => {
    const r = render('theme: midnight [accent: red]\na');
    assert.ok(!r.svg.includes(DARK_QUERY));
    assert.equal(r.layout.theme.dark, true);
    assert.notEqual(r.layout.theme.accent, render('a', { theme: 'midnight' }).layout.theme.accent);
    assert.match(messages(render('theme: auto [acent: red]\na')).join(), /did you mean "accent"/);
    assert.match(messages(render('theme: brnd [accent: red]\na')).join(), /Unknown theme "brnd"/);
  });

  test('keys next to light and dark style both sides; pairs build on pairs', () => {
    const r = render('theme duo [light: paper, dark: ocean, radius: 2]\ntheme: duo\na', { scheme: 'dark' });
    assert.equal(r.layout.theme.dark, true);
    assert.equal(r.layout.theme.radius, 2);
    const nested =
      'theme brand [base: auto, accent: violet]\ntheme sea [base: brand, edge-color: teal]\ntheme: sea\na -> b';
    const dark = render(nested, { scheme: 'dark' }).layout.theme;
    assert.equal(dark.dark, true);
    assert.equal(dark.accent, render('theme: auto [accent: violet]\na', { scheme: 'dark' }).layout.theme.accent);
  });

  test('tone in a theme is not read as color: themes have keys of their own', () => {
    const warning = messages(render('theme: auto [tone: blue]\na')).join();
    assert.match(warning, /Unknown theme key "tone"/);
  });

  test('a base cycle falls back to paper without hanging', () => {
    const r = render('theme a1 [base: b1]\ntheme b1 [base: a1]\ntheme: a1\nx');
    assert.ok(!r.svg.includes(DARK_QUERY));
  });

  test('theme: ./file works without the .yu', () => {
    const r = render('theme: ./brand\na', opts);
    assert.deepEqual(messages(r), []);
    assert.equal(r.layout.theme.name, 'brand');
  });

  test('the language service offers theme keys in theme: auto [ ]', () => {
    const svc = new YuhwaService({ resolve });
    const text = 'theme: auto [acc';
    const labels = svc.completion(text, { line: 0, character: text.length }).map((i) => i.label);
    assert.ok(labels.includes('accent'));
  });
});

describe('theme files', () => {
  test('theme: ./file.yu uses the theme the file defines', () => {
    const r = render('theme: ./brand.yu\na -> b', opts);
    assert.deepEqual(messages(r), []);
    assert.equal(r.layout.theme.name, 'brand');
    assert.equal(r.layout.theme.accent, '#fb923c');
    assert.deepEqual(r.diagram.imports, ['/p/brand.yu']);
  });

  test('the file’s theme: setting picks among its themes, else its last', () => {
    assert.equal(render('theme: ./two.yu\na', opts).layout.theme.name, 'one');
    assert.equal(render('theme: ./two.yu\na', { ...opts, file: '/q/x.yu' }).layout.theme.name, 'paper');
  });

  test('the theme option takes a file and wins over the setting', () => {
    const r = render('theme: ocean\na', { ...opts, theme: '/p/brand.yu' });
    assert.equal(r.layout.theme.name, 'brand');
  });

  test('a file with a pair is used as that pair', () => {
    const r = render('theme: ./pair.yu\na', opts);
    assert.ok(r.svg.includes(DARK_QUERY));
    assert.equal(render('theme: ./pair.yu\na', { ...opts, scheme: 'dark' }).layout.theme.name, 'night');
  });

  test('only themes come along', () => {
    const r = render('theme: ./none.yu\nc', opts);
    assert.match(messages(r).join('\n'), /defines no theme/);
    assert.equal(r.diagram.nodes.size, 1);
  });

  test('a missing theme file is an error', () => {
    assert.match(messages(render('theme: ./gone.yu\na', opts)).join('\n'), /file not found/);
  });
});

describe('kit and global variables', () => {
  const KIT = { ...opts, kit: '/p/yuhwa.kit.yu' };

  test('a kit shares themes, settings, classes, variables and components', () => {
    const r = render('svc(api)\nb "$brand"\napi -> b', KIT);
    assert.deepEqual(messages(r), []);
    assert.equal(r.layout.theme.name, 'corp');
    assert.equal(r.diagram.settings.direction, 'down');
    assert.deepEqual(r.diagram.nodes.get('api')?.classes, ['svc']);
    assert.equal(r.diagram.nodes.get('b')?.label, 'violet');
  });

  test('the file’s own definitions and settings win over the kit', () => {
    const r = render('$brand: teal\ntheme: ocean\nb "$brand"', KIT);
    assert.equal(r.layout.theme.name, 'ocean');
    assert.equal(r.diagram.nodes.get('b')?.label, 'teal');
  });

  test('a kit is read once while its files stay the same, and again when one changes', () => {
    const texts: Record<string, string> = { '/k/yuhwa.kit.yu': '$tint: violet\nnode one' };
    const reads: string[] = [];
    const resolve = (path: string) => (reads.push(path), texts[path]);
    const kitOpts = { resolve, file: '/k/a.yu', kit: '/k/yuhwa.kit.yu' };
    const first = render('b "$tint"', kitOpts);
    const second = render('b "$tint"', kitOpts);
    assert.equal(second.diagram.nodes.get('b')?.label, 'violet');
    // the kit's warning comes back on every parse, though the kit is parsed once
    assert.deepEqual(messages(second), messages(first));
    assert.match(messages(second).join(), /only shares definitions/);
    texts['/k/yuhwa.kit.yu'] = '$tint: teal';
    const third = render('b "$tint"', kitOpts);
    assert.equal(third.diagram.nodes.get('b')?.label, 'teal');
    assert.deepEqual(messages(third), []);
    assert.equal(reads.length, 4);
  });

  test('imported files see the kit too', () => {
    const r = render('import "./sub.yu"', KIT);
    assert.deepEqual(messages(r), []);
    assert.equal(r.diagram.nodes.get('x')?.label, 'violet');
  });

  test('vars are global variables; they win over the kit, not over the file', () => {
    assert.equal(render('b "$env"', { vars: { env: 'prod' } }).diagram.nodes.get('b')?.label, 'prod');
    assert.equal(render('b "$brand"', { ...KIT, vars: { brand: 'teal' } }).diagram.nodes.get('b')?.label, 'teal');
    assert.equal(render('$env: dev\nb "$env"', { vars: { env: 'prod' } }).diagram.nodes.get('b')?.label, 'dev');
  });

  test('a kit with drawn things warns and draws none of them', () => {
    const r = render('c', { ...opts, kit: '/p/drawn.yu' });
    assert.match(messages(r).join('\n'), /only shares definitions/);
    assert.deepEqual([...r.diagram.nodes.keys()], ['c']);
  });

  test('Markdown and site figures draw each side of a pair', () => {
    const md = processMarkdown('```yuhwa\ntheme: ./pair.yu\na\n```\n', { ...opts, dark: true });
    assert.equal(md.files.length, 2);
    assert.ok(md.files.every((f) => !f.svg.includes(DARK_QUERY)));
    assert.notEqual(md.files[0].svg, md.files[1].svg);
    const figure = renderFigure('theme: ./pair.yu\na', { resolve }, { file: '/p/page.md' });
    assert.equal((figure.html.match(/<img/g) ?? []).length, 2);
  });

  test('the language service reads the kit it is given', () => {
    const plain = new YuhwaService({ resolve });
    const kitted = new YuhwaService({ resolve, kit: () => '/p/yuhwa.kit.yu' });
    const text = 'svc(api)\nb "$brand"';
    assert.ok(plain.diagnostics(text, '/p/x.yu').length > 0);
    assert.deepEqual(kitted.diagnostics(text, '/p/x.yu'), []);
  });
});

describe('the CLI finds the kit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yuhwa-kit-'));
  mkdirSync(join(dir, '.git'));
  mkdirSync(join(dir, 'docs/deep'), { recursive: true });
  writeFileSync(join(dir, 'yuhwa.kit.yu'), '$brand: violet\ndef svc(id) {\n  $id [$brand]\n}\n');
  writeFileSync(join(dir, 'docs/deep/a.yu'), 'svc(api)\nb "$brand $env"\napi -> b\n');
  writeFileSync(join(dir, 'brand.yu'), 'theme brand [accent: #fb923c]\n');
  const file = join(dir, 'docs/deep/a.yu');

  test('findKit looks up to the repository root, and the kit has none', () => {
    assert.equal(findKit(file), join(dir, 'yuhwa.kit.yu'));
    assert.equal(findKit(join(dir, 'yuhwa.kit.yu')), undefined);
    assert.equal(findKit(join(tmpdir(), 'nowhere/x.yu')), undefined);
  });

  test('check, --no-kit and --var', () => {
    const r = runCli(['check', file, '--var', 'env=prod']);
    assert.equal(r.code, 0, r.stderr);
    const bare = runCli(['check', file, '--no-kit']);
    assert.equal(bare.code, 1);
    assert.match(bare.stderr, /Unknown component "svc"/);
    const eq = runCli(['render', '-e', 'a "$x"', '--var=x=a=b', '--no-kit', '--text']);
    assert.match(eq.stdout, /a=b/);
  });

  test('--kit picks a kit and --theme takes a file from the current folder', () => {
    const r = runCli(['check', '-e', 'svc(a)', '--kit', 'yuhwa.kit.yu'], { cwd: dir });
    assert.equal(r.code, 0, r.stderr);
    const branded = runCli(['render', file, '--theme', './brand.yu', '--var', 'env=x'], { cwd: dir });
    assert.equal(branded.code, 0, branded.stderr);
    assert.notEqual(branded.stdout, runCli(['render', file, '--var', 'env=x'], { cwd: dir }).stdout);
    const missing = runCli(['render', file, '--theme', './gone.yu'], { cwd: dir });
    assert.match(missing.stderr, /gone\.yu/);
  });

  after(() => rmSync(dir, { recursive: true, force: true }));
});

test('fetchImports also loads theme files', async () => {
  const { fetchImports } = await import('../src/browser.ts');
  const web: Record<string, string> = { '/d/brand.yu': 'theme brand [accent: red]\n' };
  const got = await fetchImports('theme: ./brand.yu\na', '/d/x.yu', async (p) => web[p]);
  assert.deepEqual(Object.keys(got), ['/d/brand.yu']);
});

describe('built-in themes are theme blocks', () => {
  test('every theme survives themeKeys and themeSource unchanged', () => {
    for (const name of PLAIN_THEMES) {
      const source = themeSource(name, undefined, 'copy');
      const copy = render(`${source}theme: copy\na -> b [blue]\ngroup g {\n  c [red]\n}`, { idPrefix: 't' });
      assert.deepEqual(messages(copy), [], name);
      const original = render(`theme: ${name}\na -> b [blue]\ngroup g {\n  c [red]\n}`, { idPrefix: 't' });
      assert.equal(copy.svg, original.svg, name);
    }
  });

  test('a pair prints its two sides', () => {
    assert.match(themeSource('auto'), /^theme auto \{\n {2}light: paper\n {2}dark: midnight\n\}/);
  });

  test('themeKeys lists every theme key a theme sets', () => {
    const keys = themeKeys(getTheme('blueprint'));
    assert.equal(keys['node-tone'], '#0f3460 300 100');
    assert.ok(Object.keys(keys).every((key) => key in THEME_KEYS));
  });

  test('a theme named paper replaces paper, also with no theme: setting', () => {
    const own = render('theme paper [background: #ffe0e0]\na');
    assert.match(own.svg, /#ffe0e0/);
  });

  test('tone keys take shade levels and warn on anything else', () => {
    const soft = render('theme soft {\n  node-tone: 100 400 #123456\n  edge-tone: 600\n}\ntheme: soft\na -> b [blue]');
    assert.deepEqual(messages(soft), []);
    assert.match(soft.svg, /#123456/);
    const bad = render('theme soft {\n  node-tone: 1 2\n  edge-tone: 600 700\n}\ntheme: soft\na');
    assert.equal(bad.diagnostics.length, 2);
    assert.match(messages(bad)[0], /three shade levels/);
    assert.match(messages(bad)[1], /one shade level/);
  });

  test('group-border takes a dash pattern', () => {
    const dashed = render('theme t [group-border: 3 5]\ntheme: t\ngroup g {\n  a\n}');
    assert.deepEqual(messages(dashed), []);
    assert.match(dashed.svg, /stroke-dasharray="3 5"/);
  });
});

test('nearestKit looks up the folders among known paths', () => {
  const known = new Set(['/a/yuhwa.kit.yu', 'yuhwa.kit.yu']);
  const has = (path: string) => known.has(path);
  assert.equal(nearestKit('/a/b/c/x.yu', has), '/a/yuhwa.kit.yu');
  assert.equal(nearestKit('/a/yuhwa.kit.yu', has), undefined);
  assert.equal(nearestKit('/z/x.yu', has), undefined);
  assert.equal(nearestKit('main.yu', has), 'yuhwa.kit.yu');
  assert.equal(nearestKit('sub/main.yu', has), 'yuhwa.kit.yu');
  assert.equal(KIT_FILE, 'yuhwa.kit.yu');
});

test('yuhwa themes prints a theme to copy, and lists the kit’s', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yuhwa-themes-'));
  mkdirSync(join(dir, '.git'));
  writeFileSync(join(dir, 'yuhwa.kit.yu'), 'theme corp [accent: red]\n');
  try {
    const one = runCli(['themes', 'midnight']);
    assert.equal(one.code, 0, one.stderr);
    assert.match(one.stdout, /^theme midnight \{\n {2}dark: true\n/);
    assert.match(runCli(['themes'], { cwd: dir }).stdout, /^corp$/m);
    assert.match(runCli(['themes', 'corp'], { cwd: dir }).stdout, /^theme corp \{\n[^]*accent: #/);
    assert.equal(runCli(['themes', 'nope']).code, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the language server shares a kit among the open documents', () => {
  const docs: Record<string, string> = { '/w/yuhwa.kit.yu': 'def svc(id) {\n  $id [violet]\n}\n' };
  const service = new YuhwaService({
    resolve: (path) => docs[path],
    kit: (file) => nearestKit(file, (path) => path in docs),
  });
  assert.deepEqual(service.diagnostics('svc(api)\n', '/w/a.yu'), []);
  assert.notDeepEqual(service.diagnostics('svc(api)\n', '/elsewhere/a.yu'), []);
});
