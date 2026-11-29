import { copyFileSync, writeFileSync } from 'node:fs';
import { defineConfig, type UserConfig } from 'tsdown';

export default defineConfig([
  // ES modules + types: `yuhwa` (platform neutral), `yuhwa/browser` and the
  // docs integrations; one build so they share the core (and its plugin registry)
  {
    entry: {
      index: 'src/index.ts',
      browser: 'src/browser.ts',
      'markdown-it': 'src/integrations/markdown-it.ts',
      remark: 'src/integrations/remark.ts',
      ironmark: 'src/integrations/ironmark.ts',
      astro: 'src/integrations/astro.ts',
      vuepress: 'src/integrations/vuepress.ts',
      vite: 'src/integrations/vite.ts',
    },
    format: 'esm',
    platform: 'neutral',
    // the node-only integrations (vite, markdown-it, …) read imports from disk
    deps: { neverBundle: [/^node:/] },
    dts: true,
    // language reference for AI tools, generated from the same lists as the linter
    hooks: {
      'build:done': async () => {
        const { GUIDE } = await import('./src/core/guide.ts');
        writeFileSync('dist/llms.txt', GUIDE);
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
    entry: { cli: 'src/cli/index.ts' },
    format: 'esm',
    platform: 'node',
    fixedExtension: false,
    dts: false,
    clean: false,
  },
]) as UserConfig[];
