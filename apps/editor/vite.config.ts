import { defineConfig, defaultClientConditions, type UserConfig } from 'vite';

// relative base: the same build is served by `yuhwa edit` and from GitHub Pages
export default defineConfig({
  base: './',
  // yuhwa from its src: core changes hot-reload without a package build
  resolve: { conditions: ['yuhwa-source', ...defaultClientConditions] },
  // the language server worker imports modules
  worker: { format: 'es' },
  // the editor ships inside the npm package, next to the CLI that serves it
  build: { outDir: '../../packages/yuhwa/dist/editor', emptyOutDir: true },
}) as UserConfig;
