import { copyFileSync, writeFileSync } from 'node:fs';
import { defineConfig, type UserConfig } from 'tsdown';

export default defineConfig([
  // ES modules + types: `yuhwa` (platform neutral), `yuhwa/browser`, the docs
  // integrations, the language server and the two bins; one build so they share
  // the core (and its plugin registry) instead of each bundling a copy
  {
    entry: {
      index: 'src/index.ts',
      browser: 'src/browser.ts',
      files: 'src/files.ts',
      plugin: 'src/plugin.ts',
      slim: 'src/slim.ts',
      plugins: 'src/plugins.ts',
      'markdown-it': 'src/integrations/markdown-it.ts',
      remark: 'src/integrations/remark.ts',
      vocs: 'src/integrations/vocs.ts',
      satteri: 'src/integrations/satteri.ts',
      ironmark: 'src/integrations/ironmark.ts',
      astro: 'src/integrations/astro.ts',
      vuepress: 'src/integrations/vuepress.ts',
      slidev: 'src/integrations/slidev.ts',
      vite: 'src/integrations/vite.ts',
      grammar: 'src/integrations/grammar.ts',
      zoom: 'src/integrations/zoom.ts',
      canvas: 'src/integrations/canvas.ts',
      lsp: 'src/lsp/index.ts',
      'lsp-server': 'src/lsp/server.ts',
      'lsp-browser': 'src/lsp/browser.ts',
      'lsp-client': 'src/lsp/client.ts',
      cli: 'src/cli/index.ts',
      // a thread of `yuhwa serve`, loaded by file name (cli/render-pool.ts)
      'render-worker': 'src/cli/render-worker.ts',
      'lsp-node': 'src/lsp/node.ts',
    },
    format: 'esm',
    platform: 'neutral',
    // the node-only integrations (vite, markdown-it, …) read imports from disk;
    // vscode-languageserver is bundled, so the package has no runtime dependencies.
    // Its types are not: only `startServer` names them (`Connection`), and whoever
    // calls it has the package to create that connection (an optional peer)
    deps: { neverBundle: [/^node:/], onlyBundle: false, dts: { neverBundle: [/^vscode-languageserver/] } },
    // `vscode-languageserver/browser` and `/node` (and the protocol and jsonrpc
    // packages under them) only resolve under their own condition; nothing else
    // is bundled here
    inputOptions: { resolve: { conditionNames: ['browser', 'node', 'import', 'default'] } },
    dts: true,
    // language reference for AI tools, generated from the same lists as the linter
    hooks: {
      'build:done': async () => {
        const { guide } = await import('./src/core/guide.ts');
        writeFileSync('dist/llms.txt', guide());
        copyFileSync('src/integrations/style.css', 'dist/style.css');
      },
    },
  },
  // <script src="yuhwa.iife.js"> drop-in; exposes the page-rendering API as `Yuhwa`
  {
    entry: { yuhwa: 'src/script.ts' },
    format: 'iife',
    globalName: 'Yuhwa',
    platform: 'browser',
    minify: true,
    clean: false,
  },
]) as UserConfig[];
