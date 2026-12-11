import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  render,
  renderSides,
  use,
  unuse,
  createTheme,
  hasDarkSide,
  getTheme,
  THEME_NAMES,
  THEME_KEYS,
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
  '/p/brand.yu': 'theme brand extends paper [accent: #fb923c]\n',
  '/p/two.yu': 'theme one [accent: red]\ntheme two [accent: blue]\ntheme: one\n',
  '/p/none.yu': 'a -> b\n',
  '/p/pair.yu': 'theme night extends midnight [accent: orange]\ntheme duo [accent: orange]\ntheme: duo, night\n',
  '/p/yuhwa.kit.yu': [
    '$brand: violet',
    '.svc [$brand]',
    'theme corp extends paper [accent: #7c3aed]',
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

describe('a theme pair', () => {
  const DUO = 'theme night extends midnight [accent: orange]\ntheme duo [accent: orange]\n';

  test('theme: light, dark draws the second theme in dark mode, and the diagram follows dark mode', () => {
    const r = render(`${DUO}theme: duo, night\na -> b`);
    assert.deepEqual(messages(r), []);
    assert.ok(r.svg.includes(DARK_QUERY));
    assert.equal(render(`${DUO}theme: duo, night\na`, { scheme: 'light' }).layout.theme.name, 'duo');
    assert.equal(render(`${DUO}theme: duo, night\na`, { scheme: 'dark' }).layout.theme.name, 'night');
    assert.ok(!render(`${DUO}theme: duo, night\na`, { scheme: 'light' }).svg.includes(DARK_QUERY));
  });

  test('a pair takes built-in themes too; one theme draws in both modes', () => {
    const src = 'theme deep [accent: red]\ntheme: deep, ocean\na';
    assert.equal(render('theme: sepia\na', { scheme: 'dark' }).layout.theme.name, 'sepia');
    assert.ok(!render('theme: sepia\na').svg.includes(DARK_QUERY));
    assert.equal(render(src, { scheme: 'light' }).layout.theme.name, 'deep');
    assert.equal(render(src, { scheme: 'dark' }).layout.theme.name, 'ocean');
  });

  test('mode: dark makes a dark theme of one side', () => {
    const r = render('theme ink [mode: dark, background: #000]\ntheme: ink\na');
    assert.deepEqual(messages(r), []);
    assert.ok(!r.svg.includes(DARK_QUERY));
    assert.equal(r.layout.theme.dark, true);
  });

  test('light: and dark: in a theme warn: the diagram picks the pair', () => {
    const text = messages(render('theme a [light: paper]\ntheme c [dark: ocean]\nx')).join('\n');
    assert.match(text, /no longer names its light side/);
    assert.match(text, /no longer names its dark side/);
  });

  test('more than two themes, and unknown ones, warn', () => {
    assert.match(messages(render('theme: paper, ocean, sepia\na')).join(), /takes one theme, or two/);
    assert.match(messages(render('theme: paper, nope\na')).join(), /Unknown theme "nope"/);
  });

  test('a plugin theme with a dark side follows dark mode, and unuse takes it back', () => {
    const names = [...THEME_NAMES];
    const night = createTheme('tnight', { base: 'midnight' });
    use({ name: 't-pair', themes: [createTheme('tduo', { accent: 'violet' }, undefined, night)] });
    assert.ok(THEME_NAMES.includes('tduo'));
    assert.ok(hasDarkSide('tduo'));
    assert.equal(render('theme: tduo\na', { scheme: 'dark' }).layout.theme.name, 'tnight');
    assert.equal(unuse('t-pair'), true);
    assert.deepEqual(THEME_NAMES, names);
    assert.equal(hasDarkSide('tduo'), false);
  });
});

describe('the default pair, and quick tweaks as settings', () => {
  test('auto is no theme: the pair is written theme: paper, midnight', () => {
    assert.match(messages(render('theme: auto\na -> b')).join(), /Unknown theme "auto"/);
    assert.ok(!THEME_NAMES.includes('auto'));
  });

  test('quick tweaks are settings: they style both themes of the pair', () => {
    const src = 'theme: paper, midnight\naccent: violet\na -> b';
    const r = render(src);
    assert.deepEqual(messages(r), []);
    assert.ok(r.svg.includes(DARK_QUERY));
    const light = render(src, { scheme: 'light' }).layout.theme;
    const dark = render(src, { scheme: 'dark' }).layout.theme;
    assert.equal(dark.dark, true);
    // the color name picks a shade per side
    assert.notEqual(light.accent, dark.accent);
    assert.equal(dark.background, render('a', { theme: 'midnight' }).layout.theme.background);
    const midnight = render('theme: midnight\naccent: red\na');
    assert.ok(!midnight.svg.includes(DARK_QUERY));
    assert.notEqual(midnight.layout.theme.accent, render('a', { theme: 'midnight' }).layout.theme.accent);
  });

  test('dark: and other theme keys as settings warn and do nothing', () => {
    const r = render('theme: paper\ndark: ocean\na', { scheme: 'dark' });
    assert.deepEqual(messages(r), ['Name the light and the dark theme in theme:, e.g. theme: paper, ocean']);
    assert.equal(r.layout.theme.name, 'paper');
    assert.match(messages(render('node-fill: red\na')).join(), /node-fill is a theme key: set it in a theme,/);
  });

  test('theme: name [keys] is an error and is not applied', () => {
    const r = render('theme: paper, midnight [accent: violet]\na', { scheme: 'dark' });
    assert.match(messages(r).join(), /theme: takes theme names only/);
    assert.equal(r.diagnostics[0].severity, 'error');
  });

  test('themes build on themes, and a pair joins any two', () => {
    const nested =
      'theme brand extends paper [accent: violet]\ntheme sea extends brand [edge-color: teal]\ntheme: sea, midnight\na -> b';
    const light = render(nested, { scheme: 'light' }).layout.theme;
    assert.equal(light.accent, render('theme: paper\naccent: violet\na').layout.theme.accent);
    assert.equal(render(nested, { scheme: 'dark' }).layout.theme.name, 'midnight');
  });

  test('tone in a theme is not read as color: themes have keys of their own', () => {
    assert.match(messages(render('theme t [tone: blue]\na')).join(), /Unknown theme key "tone"/);
  });

  test('a base cycle falls back to paper without hanging', () => {
    const r = render('theme a1 extends b1\ntheme b1 extends a1\ntheme: a1\nx');
    assert.ok(!r.svg.includes(DARK_QUERY));
  });

  test('theme: ./file works without the .yu', () => {
    const r = render('theme: ./brand\na', opts);
    assert.deepEqual(messages(r), []);
    assert.equal(r.layout.theme.name, 'brand');
  });

  test('the language service offers theme keys as settings', () => {
    const svc = new YuhwaService({ resolve });
    const text = 'acc';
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

  test('a file whose theme: is a pair stands for the pair', () => {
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

describe('built-in themes are theme definitions', () => {
  test('every theme survives themeKeys and themeSource unchanged', () => {
    for (const name of THEME_NAMES) {
      const source = themeSource(name, undefined, 'copy');
      const copy = render(`${source}theme: copy\na -> b [blue]\ngroup g {\n  c [red]\n}`, { idPrefix: 't' });
      assert.deepEqual(messages(copy), [], name);
      const original = render(`theme: ${name}\na -> b [blue]\ngroup g {\n  c [red]\n}`, { idPrefix: 't' });
      const sameId = (svg: string) => svg.replace(/yuhwa-\w+/g, 'yuhwa-id');
      assert.equal(sameId(copy.svg), sameId(original.svg), name);
    }
  });

  test('a pair prints its light theme', () => {
    assert.equal(themeSource('paper, midnight', undefined, 'x'), themeSource('paper', undefined, 'x'));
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
    const soft = render('theme soft\n  node-tone: 100 400 #123456\n  edge-tone: 600\ntheme: soft\na -> b [blue]');
    assert.deepEqual(messages(soft), []);
    assert.match(soft.svg, /#123456/);
    const bad = render('theme soft\n  node-tone: 1 2\n  edge-tone: 600 700\ntheme: soft\na');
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
    assert.match(one.stdout, /^theme midnight\n {2}mode: dark\n/);
    assert.match(runCli(['themes'], { cwd: dir }).stdout, /^corp$/m);
    assert.match(runCli(['themes', 'corp'], { cwd: dir }).stdout, /^theme corp\n[^]*accent: #/);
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

test('docs integrations find the nearest kit, and kit: false turns it off', async () => {
  const { renderBlock } = await import('../src/integrations/node.ts');
  const dir = mkdtempSync(join(tmpdir(), 'yuhwa-kit-'));
  try {
    mkdirSync(join(dir, '.git'));
    mkdirSync(join(dir, 'docs'));
    writeFileSync(join(dir, 'yuhwa.kit.yu'), 'theme corp [accent: #7c3aed, background: #fff0ff]\ntheme: corp\n');
    const page = { file: join(dir, 'docs', 'page.md'), line: 1 };
    const found = renderBlock('a -> b', '', { output: 'svg' }, page);
    assert.match(found.html, /#fff0ff/);
    const none = renderBlock('a -> b', '', { output: 'svg', kit: false }, page);
    assert.doesNotMatch(none.html, /#fff0ff/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('kit from options: settings, classes and themes as JavaScript objects', () => {
  const themes = {
    brand: {
      base: 'paper',
      accent: '#f97316',
      'edge-color': '#f97316',
    },
    'brand-night': {
      base: 'brand',
      background: '#0b1020',
    },
  };

  test('themes are picked like kit themes', () => {
    const own = render('theme: brand\na -> b', { themes });
    assert.deepEqual(own.diagnostics, []);
    assert.match(own.svg, /#f97316/);
    const pair = renderSides('a -> b', {
      themes,
      theme: 'brand, brand-night',
    });
    assert.match(pair.dark!.svg, /#0b1020/);
    assert.match(render('theme: nope\na -> b', { themes }).diagnostics[0].message, /brand-night/);
  });

  test("the diagram's own theme of that name wins", () => {
    const local = render('theme brand extends paper [accent: #22c55e]\ntheme: brand\na -> b', { themes });
    assert.doesNotMatch(local.svg, /#f97316/);
  });

  test('settings and classes apply without a kit file', () => {
    const result = render('a.service -> b', {
      settings: {
        direction: 'down',
        title: 'From JS',
      },
      classes: {
        service: {
          fill: '#fde68a',
        },
      },
    });
    assert.deepEqual(result.diagnostics, []);
    assert.equal(result.diagram.settings.direction, 'down');
    assert.match(result.svg, /From JS/);
    assert.match(result.svg, /#fde68a/);
  });

  test("the diagram's own settings win, unknown ones warn", () => {
    const result = render('direction: right\na -> b', {
      settings: {
        direction: 'down',
        titel: 'Typo',
      },
    });
    assert.equal(result.diagram.settings.direction, 'right');
    assert.match(result.diagnostics[0].message, /unknown setting "titel"/);
  });

  test('numbers and booleans become text', () => {
    const result = render('theme: round\na -> b', {
      themes: {
        round: {
          base: 'paper',
          radius: 12,
          shadow: false,
        },
      },
    });
    assert.deepEqual(result.diagnostics, []);
  });
});
