#!/usr/bin/env node
/**
 * `yuhwa-lsp`: the language server for editors. The transport comes from the
 * arguments, `--stdio` (the default), `--node-ipc`, `--socket=<port>` or
 * `--pipe=<name>`.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createConnection, ProposedFeatures } from 'vscode-languageserver/node';
import { startServer } from './server.ts';

const args = process.argv.slice(2);
if (args.includes('--version') || args.includes('-v')) {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
  console.log(pkg.version);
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
if (!args.some((a) => /^--(stdio|node-ipc|socket|pipe)(=|$)/.test(a))) process.argv.push('--stdio');

startServer(createConnection(ProposedFeatures.all), {
  readFile: (p) => {
    try {
      return readFileSync(p, 'utf8');
    } catch {
      return undefined;
    }
  },
  toPath: (uri) => (uri.startsWith('file:') ? fileURLToPath(uri) : uri),
  toUri: (p) => pathToFileURL(p).href,
});
