import { copyFileSync, writeFileSync } from 'node:fs';
import { defineConfig, type UserConfig } from 'tsdown';

export default defineConfig([
  // ES modules + types: `yuhwa` (platform neutral), `yuhwa/browser`, the docs
  // integrations and the language server; one build so they share the core (and
  // its plugin registry)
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
      satteri: 'src/integrations/satteri.ts',
      ironmark: 'src/integrations/ironmark.ts',
      astro: 'src/integrations/astro.ts',
      vuepress: 'src/integrations/vuepress.ts',
      slidev: 'src/integrations/slidev.ts',
      vite: 'src/integrations/vite.ts',
      zoom: 'src/integrations/zoom.ts',
      canvas: 'src/integrations/canvas.ts',
      lsp: 'src/lsp/index.ts',
      'lsp-server': 'src/lsp/server.ts',
      'lsp-browser': 'src/lsp/browser.ts',
      'lsp-client': 'src/lsp/client.ts',
    },
    format: 'esm',
    platform: 'neutral',
    // the node-only integrations (vite, markdown-it, …) read imports from disk;
    // vscode-languageserver is bundled, so the package has no runtime dependencies
    deps: { neverBundle: [/^node:/], onlyBundle: false },
    // `vscode-languageserver/browser` (and the protocol and jsonrpc packages under
    // it) only resolve under the browser condition; nothing else is bundled here
    inputOptions: { resolve: { conditionNames: ['browser', 'import', 'default'] } },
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
  // <script src="yuhwa.js"> drop-in; exposes the browser module as `Yuhwa`
  {
    entry: { yuhwa: 'src/browser.ts' },
    format: 'iife',
    globalName: 'Yuhwa',
    platform: 'browser',
    minify: true,
    clean: false,
  },
  {
    entry: { cli: 'src/cli/index.ts', 'lsp-node': 'src/lsp/node.ts' },
    // the core both share
    outputOptions: { chunkFileNames: 'shared-[hash].js' },
    format: 'esm',
    platform: 'node',
    fixedExtension: false,
    dts: false,
    clean: false,
    deps: { onlyBundle: false },
  },
]) as UserConfig[];
