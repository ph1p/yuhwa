import { defineConfig, type UserConfig } from 'tsdown';

export default defineConfig([
  // the language service and the transport-free server: run anywhere
  {
    entry: {
      index: 'src/index.ts',
      server: 'src/server.ts',
      browser: 'src/browser.ts',
      client: 'src/client.ts',
    },
    format: 'esm',
    platform: 'neutral',
    dts: true,
    external: [/^@ph1p\/yuhwa/, /^vscode-languageserver/],
  },
  // `yuhwa-lsp --stdio` for editors
  {
    entry: { node: 'src/node.ts' },
    format: 'esm',
    platform: 'node',
    fixedExtension: false,
    dts: false,
    clean: false,
    external: [/^@ph1p\/yuhwa/, /^vscode-languageserver/],
  },
]) as UserConfig[];
