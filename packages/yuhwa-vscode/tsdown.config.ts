import { defineConfig, type UserConfig } from 'tsdown';

// read the language server and yuhwa from source, so a build needs no other build first
const resolve = { conditionNames: ['yuhwa-source', 'node', 'import', 'require', 'default'] };

export default defineConfig([
  // the extension: VS Code loads it with `require`
  {
    entry: { extension: 'src/extension.ts' },
    format: 'cjs',
    platform: 'node',
    dts: false,
    deps: { neverBundle: ['vscode'], onlyBundle: false },
    inputOptions: { resolve },
  },
  // the language server it starts, bundled with all it needs
  {
    entry: { server: 'node_modules/yuhwa-lsp/src/node.ts' },
    format: 'esm',
    platform: 'node',
    dts: false,
    clean: false,
    deps: { onlyBundle: false },
    inputOptions: { resolve },
  },
]) as UserConfig[];
