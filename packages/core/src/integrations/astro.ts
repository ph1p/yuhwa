/**
 * Astro integration, also for Starlight: renders ```yuhwa blocks in .md and
 * .mdx and adds the light/dark stylesheet.
 *
 *   // astro.config.mjs
 *   import yuhwa from 'yuhwa/astro';
 *   export default defineConfig({ integrations: [starlight({...}), yuhwa()] });
 *
 * `yuhwa({ zoom: true })` also loads the pan and zoom script. The canvas
 * script always loads, for `output=canvas` fences.
 */
import remarkYuhwa from './remark.ts';
import { clientImports, type YuhwaDocsOptions } from './figure.ts';

export type { YuhwaDocsOptions } from './figure.ts';

interface SetupParams {
  updateConfig: (config: { markdown: { remarkPlugins: unknown[] } }) => unknown;
  injectScript: (stage: 'page-ssr' | 'page', content: string) => void;
}

export interface AstroIntegration {
  name: string;
  hooks: { 'astro:config:setup': (params: SetupParams) => void };
}

export default function yuhwa(opts: YuhwaDocsOptions = {}): AstroIntegration {
  const docs: YuhwaDocsOptions = opts.zoom ? { ...opts, zoom: true } : opts;
  return {
    name: 'yuhwa',
    hooks: {
      'astro:config:setup': ({ updateConfig, injectScript }: SetupParams) => {
        updateConfig({ markdown: { remarkPlugins: [[remarkYuhwa, docs]] } });
        // `zoom: 'inline'` cannot go into MDX: load the client script instead
        for (const m of clientImports(opts)) injectScript(m.endsWith('.css') ? 'page-ssr' : 'page', `import '${m}';`);
      },
    },
  };
}
