// `vscode-languageserver/node` is CommonJS and requires Node built-ins. The
// package's ESM build is platform neutral and has no `require`, so give it
// Node's before that code runs. Import this module first.
import { createRequire } from 'node:module';

globalThis.require ??= createRequire(import.meta.url);
