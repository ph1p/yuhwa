import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

// the plugin registry is global, so each check runs in a fresh process
const run = (code: string) =>
  spawnSync(process.execPath, ['--conditions=yuhwa-source', '--input-type=module', '-e', code], {
    cwd: join(import.meta.dirname, '..'),
    encoding: 'utf8',
  });

test('yuhwa/slim registers no plugin; yuhwa/plugins adds them one by one; yuhwa adds all', () => {
  const r = run(`
    import { render, use, PANELS } from './src/slim.ts';
    const out = [PANELS.size, render('a -> b [shape: cylinder]').diagnostics.length];
    const { shapes, sequence } = await import('./src/plugins.ts');
    use(shapes, sequence);
    out.push(render('a -> b [shape: cylinder]\\nsequence s {\\n  a -> b: hi\\n}\\n').diagnostics.length, PANELS.size);
    // the full entry registers every built-in
    const { builtins } = await import('./src/index.ts');
    out.push(PANELS.size > 10, builtins.length > 10);
    console.log(JSON.stringify(out));
  `);
  assert.equal(r.stderr, '');
  assert.deepEqual(JSON.parse(r.stdout), [0, 1, 0, 1, true, true]);
});
