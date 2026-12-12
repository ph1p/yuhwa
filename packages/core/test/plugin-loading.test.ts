import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runCli } from '../src/cli/index.ts';
import { guide, guideFor, guideKinds, render, use, verifyPanel } from '../src/index.ts';
import { unuse } from '../src/core/plugin.ts';
import { findProjectConfig, loadPlugins, usePluginsNear } from '../src/integrations/plugins.ts';

const PLUGIN = `
const badge = {
  name: 'badge',
  title: 'Badge',
  description: 'One word in a pill.',
  example: 'badge b {\\n  ok\\n}',
  parse: (body) => body.join(' '),
  measure: () => ({ w: 60, h: 20 }),
  render: (word, box) => \`<text x="\${box.x}" y="\${box.y + 14}" font-size="12">\${word}</text>\`,
  text: (word) => [word],
};
export default { name: 'badge-plugin', description: 'Adds badges.', panels: [badge] };
`;

function withProject(config: object, fn: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'yuhwa-plugins-'));
  try {
    writeFileSync(join(dir, 'badge.mjs'), PLUGIN);
    writeFileSync(join(dir, 'yuhwa.config.json'), JSON.stringify(config));
    mkdirSync(join(dir, 'sub'));
    fn(dir);
  } finally {
    unuse('badge-plugin');
    rmSync(dir, { recursive: true, force: true });
  }
}

test('plugins: the nearest yuhwa.config.json names them, paths against its folder', () => {
  withProject({ plugins: ['./badge.mjs'] }, (dir) => {
    assert.deepEqual(findProjectConfig(join(dir, 'sub')), {
      dir,
      file: join(dir, 'yuhwa.config.json'),
      specs: ['./badge.mjs'],
      shared: {},
    });
    const loaded = loadPlugins(join(dir, 'sub'));
    assert.deepEqual(
      loaded.map((plugin) => plugin.name),
      ['badge-plugin'],
    );
    assert.deepEqual(render('badge b {\n  ok\n}').diagnostics, []);
  });
});

test('plugins: a yuhwa.config.mjs names paths and holds plugins itself', () => {
  withProject({}, (dir) => {
    writeFileSync(
      join(dir, 'yuhwa.config.mjs'),
      "export default { plugins: ['./badge.mjs', { name: 'inline-plugin' }] };",
    );
    try {
      assert.deepEqual(
        loadPlugins(join(dir, 'sub')).map((plugin) => plugin.name),
        ['badge-plugin', 'inline-plugin'],
      );
      assert.deepEqual(render('badge b {\n  ok\n}').diagnostics, []);
    } finally {
      unuse('inline-plugin');
    }
  });
});

test('plugins: a use()d panel is in the guide, guideFor and guideKinds, and verifies', () => {
  withProject({ plugins: ['./badge.mjs'] }, (dir) => {
    assert.ok(!guide().includes('`badge`'));
    loadPlugins(dir);
    assert.match(guide(), /- `badge`: Badge: One word in a pill\./);
    assert.ok(guideKinds().includes('badge'));
    assert.match(guideFor('badge')!, /# yuhwa `badge` panel \(Badge\)\n\nOne word in a pill\./);
    assert.deepEqual(verifyPanel('badge'), []);
  });
});

test('plugins: a module that exports no plugin is an error naming it', () => {
  withProject({ plugins: [] }, (dir) => {
    writeFileSync(join(dir, 'empty.mjs'), 'export const nothing = 1;');
    assert.throws(() => loadPlugins(dir, ['./empty.mjs']), /plugin "\.\/empty\.mjs" exports no yuhwa plugin/);
    assert.throws(() => loadPlugins(dir, ['./missing.mjs']), /cannot load plugin "\.\/missing\.mjs"/);
  });
});

test('cli: plugins load from the config and --plugin; yuhwa plugins lists them', () => {
  withProject({ plugins: [] }, (dir) => {
    const listed = runCli(['plugins', '--plugin', './badge.mjs'], { cwd: dir });
    assert.equal(listed.code, 0, listed.stderr);
    assert.match(listed.stdout, /^badge-plugin: Adds badges; adds badge$/m);
    const page = runCli(['guide', 'badge'], { cwd: dir });
    assert.match(page.stdout, /One word in a pill/);
  });
});

test('use: the guide is live and lists plugin statements', () => {
  use({ name: 'statement-plugin', statements: [{ keyword: 'stamp', syntax: 'stamp <text>', parse() {} }] });
  try {
    assert.match(guide(), /## Plugin statements\n\n- `stamp <text>`/);
  } finally {
    unuse('statement-plugin');
  }
});

test('plugins: the docs integrations load the config nearest a page', () => {
  withProject({ plugins: ['./badge.mjs'] }, (dir) => {
    usePluginsNear(join(dir, 'sub', 'page.md'));
    assert.ok(guideKinds().includes('badge'));
  });
});

test('config: an edited config is read again, and its plugins follow it', () => {
  withProject({ plugins: ['./badge.mjs'] }, (dir) => {
    const page = join(dir, 'sub', 'page.md');
    usePluginsNear(page);
    assert.ok(guideKinds().includes('badge'));
    const config = join(dir, 'yuhwa.config.json');
    writeFileSync(config, JSON.stringify({ settings: { title: 'Edited' } }));
    // a later mtime, also on file systems that keep whole seconds
    utimesSync(config, new Date(), new Date(Date.now() + 2000));
    assert.deepEqual(findProjectConfig(join(dir, 'sub'))?.shared, { settings: { title: 'Edited' } });
    usePluginsNear(page);
    assert.ok(!guideKinds().includes('badge'));
  });
});

test('config: settings, vars, classes and themes are what every diagram starts with', () => {
  const config = {
    settings: { title: 'From config', bogus: 'x' },
    vars: { who: 'Ada' },
    classes: { svc: { fill: 'blue' } },
    themes: { brand: { base: 'midnight' } },
  };
  withProject(config, (dir) => {
    assert.deepEqual(findProjectConfig(join(dir, 'sub'))?.shared, config);
    writeFileSync(join(dir, 'a.yu'), 'theme: brand\na "$who" .svc\n');
    writeFileSync(join(dir, 'b.yu'), 'title: Own\nb\n');
    const checked = runCli(['check', 'a.yu', '--json'], { cwd: dir });
    assert.match(checked.stdout, /unknown setting \\"bogus\\"/);
    assert.doesNotMatch(checked.stdout, /theme|\$who|svc/);
    const own = runCli(['render', 'b.yu'], { cwd: dir });
    assert.match(own.stdout, />Own</);
    assert.doesNotMatch(own.stdout, /From config/);
    const given = runCli(['render', 'a.yu', '--var', 'who=Grace'], { cwd: dir });
    assert.match(given.stdout, /From config/);
    assert.match(given.stdout, />Grace</);
  });
});

test('config: a setting that is not an object is an error naming the file', () => {
  withProject({ settings: ['dark'] }, (dir) => {
    assert.throws(() => findProjectConfig(dir), /yuhwa\.config\.json: "settings" must be an object/);
  });
});

test('config: a yuhwa.config.ts names a kit in place of yuhwa.kit.yu', () => {
  withProject({}, (dir) => {
    rmSync(join(dir, 'yuhwa.config.json'));
    mkdirSync(join(dir, 'design'));
    writeFileSync(join(dir, 'design', 'brand.yu'), 'def svc(id) {\n  $id [rounded]\n}\n');
    writeFileSync(join(dir, 'yuhwa.kit.yu'), 'title: Unused kit\n');
    writeFileSync(
      join(dir, 'yuhwa.config.ts'),
      "const config: { kit: string } = { kit: './design/brand.yu' };\nexport default config;\n",
    );
    assert.deepEqual(findProjectConfig(dir)?.shared, { kit: [join(dir, 'design', 'brand.yu')] });
    writeFileSync(join(dir, 'sub', 'a.yu'), 'svc(api)\n');
    const drawn = runCli(['render', 'sub/a.yu'], { cwd: dir });
    assert.equal(drawn.code, 0, drawn.stderr);
    assert.match(drawn.stdout, />api</);
    assert.doesNotMatch(drawn.stdout, /Unused kit/);
    assert.doesNotMatch(runCli(['render', 'sub/a.yu', '--no-kit'], { cwd: dir }).stdout, />api</);
  });
});

test('config: a kit that is not a path is an error naming the file', () => {
  withProject({ kit: 3 }, (dir) => {
    assert.throws(() => findProjectConfig(dir), /yuhwa\.config\.json: "kit" must be a path, a list of paths or false/);
  });
});
