import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runCli } from '../src/cli/index.ts';
import { guide, guideFor, guideKinds, render, use, verifyPanel } from '../src/index.ts';
import { unuse } from '../src/core/plugin.ts';
import { findPluginConfig, loadPlugins, usePluginsNear } from '../src/integrations/plugins.ts';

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
    assert.deepEqual(findPluginConfig(join(dir, 'sub')), { dir, specs: ['./badge.mjs'] });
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
