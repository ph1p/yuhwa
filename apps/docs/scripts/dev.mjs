// `vitepress dev` with yuhwa loaded from packages/core/src (see source.mjs),
// restarted whenever the core source changes: the docs render in the config's
// process, and Node keeps imported modules cached across VitePress's own
// restarts, so only a fresh process picks up new core code. The open page
// reloads by itself once the new server is up.
import { spawn } from 'node:child_process';
import { watch } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// the bin is not in vitepress's exports; resolve it next to its package.json
const vitepress = join(dirname(createRequire(import.meta.url).resolve('vitepress/package.json')), 'bin/vitepress.js');
const hooks = fileURLToPath(new URL('source.mjs', import.meta.url));
const src = fileURLToPath(new URL('../../../packages/core/src/', import.meta.url));

let child;
let restarting = false;
let stopping = false;

function start() {
  child = spawn(process.execPath, ['--import', hooks, vitepress, 'dev', ...process.argv.slice(2)], {
    stdio: 'inherit',
    // the config resolves `yuhwa` for the browser through the source condition too
    env: { ...process.env, YUHWA_SOURCE: '1' },
  });
  child.on('exit', (code) => {
    if (stopping) {
      process.exit(code ?? 0);
    }
    if (restarting) {
      restarting = false;
      start();
    } else {
      process.exit(code ?? 1);
    }
  });
}

let timer;
// the CLI and the language server never take part in rendering the docs
const unused = /^(cli|lsp)[/\\]/;
watch(src, { recursive: true }, (_event, file) => {
  if (!file || unused.test(file) || !/\.(ts|css)$/.test(file)) {
    return;
  }
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (restarting) {
      return;
    }
    console.log(`\n  yuhwa: ${file} changed, restarting the docs server…\n`);
    restarting = true;
    child.kill();
  }, 150);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    stopping = true;
    child.kill(signal);
  });
}

start();
