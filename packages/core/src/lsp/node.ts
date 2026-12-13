#!/usr/bin/env node
/**
 * `yuhwa-lsp`: the language server for editors. The transport comes from the
 * arguments, `--stdio` (the default), `--node-ipc`, `--socket=<port>` or
 * `--pipe=<name>`.
 */
import './require.ts';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createConnection, ProposedFeatures } from 'vscode-languageserver/node';
import { startServer } from './server.ts';
import { VERSION } from '../version.ts';
import { diskResolve, sharedFor } from '../integrations/node.ts';
import { forgetProjectConfigs, loadPlugins } from '../integrations/plugins.ts';
import { unuse, type YuhwaPlugin } from '../core/plugin.ts';

import { pathToUri, uriToPath } from './uri.ts';
import { openBrowser } from '../cli/open.ts';

/** the config plugins registered now, dropped when the config changes */
let loaded: YuhwaPlugin[] = [];

const args = process.argv.slice(2);
if (args.includes('--version') || args.includes('-v')) {
  console.log(VERSION);
  process.exit(0);
}
if (args.includes('--help') || args.includes('-h')) {
  console.log(`yuhwa-lsp: language server for yuhwa diagrams

Usage: yuhwa-lsp [--stdio | --node-ipc | --socket=<port> | --pipe=<name>]

  --stdio           talk over stdin and stdout (default)
  --node-ipc        talk over the Node IPC channel
  --socket=<port>   connect to a socket on <port>
  --pipe=<name>     connect to a named pipe
  --version         print the version
`);
  process.exit(0);
}
// no transport given: stdio, which is what most editors expect
if (!args.some((arg) => /^--(stdio|node-ipc|socket|pipe)(=|$)/.test(arg))) {
  process.argv.push('--stdio');
}

// the CLI next to this server: `dist/cli.js`, or the source when run from it;
// a bundle without it (the VS Code extension) offers no visual editor
const cli = fileURLToPath(new URL(import.meta.url.endsWith('.ts') ? '../cli/index.ts' : './cli.js', import.meta.url));

/** the `yuhwa edit` servers started, by file and block: asked again, the browser opens the running one */
const editors = new Map<string, { child: ChildProcess; url: Promise<string> }>();

/** Opens a file, or a Markdown page's block, in the visual editor that `yuhwa edit` serves. */
async function openEditor(path: string, block?: number): Promise<void> {
  const key = block === undefined ? path : `${path}#${block}`;
  const running = editors.get(key);
  if (running && running.child.exitCode === null) {
    openBrowser(await running.url);
    return;
  }
  const args = [cli, 'edit', path, ...(block === undefined ? [] : ['--block', String(block)])];
  // stdout stays off: it carries the protocol
  const child = spawn(process.execPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  const url = new Promise<string>((resolve, reject) => {
    let said = '';
    child.stderr!.on('data', (chunk: Buffer) => {
      said += chunk;
      const found = /http:\/\/127\.0\.0\.1:\d+\/\?server=1/.exec(said);
      if (found) {
        resolve(found[0]);
      }
    });
    child.on('error', reject);
    child.on('exit', () => {
      if (editors.get(key)?.child === child) {
        editors.delete(key);
      }
      reject(new Error(said.trim() || `yuhwa edit stopped (${path})`));
    });
  });
  editors.set(key, { child, url });
  await url;
}

// the editors go when the server goes, also when it is stopped by a signal
process.on('exit', () => {
  for (const { child } of editors.values()) {
    child.kill();
  }
});
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
  process.once(signal, () => process.exit());
}

startServer(createConnection(ProposedFeatures.all), {
  readFile: diskResolve,
  shared: (file) => sharedFor({}, file),
  toPath: (uri) => uriToPath(uri),
  toUri: (path) => pathToUri(path),
  openEditor: existsSync(cli) ? openEditor : undefined,
  loadPlugins: (root) => {
    // a changed config replaces the plugins it named; a changed module needs a restart (Node caches it)
    loaded.forEach((plugin) => unuse(plugin.name));
    forgetProjectConfigs();
    loaded = [];
    loaded = loadPlugins(root ?? process.cwd());
  },
});
