/**
 * Astro integration, also for Starlight: renders ```yuhwa blocks in .md and
 * .mdx and adds the light/dark stylesheet.
 *
 *   // astro.config.mjs
 *   import yuhwa from 'yuhwa/astro';
 *   export default defineConfig({ integrations: [starlight({...}), yuhwa()] });
 *
 * `yuhwa({ zoom: true })` also loads the pan and zoom script.
 */
import remarkYuhwa from './remark.ts';
import type { YuhwaDocsOptions } from './figure.ts';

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
        injectScript('page-ssr', `import 'yuhwa/style.css';`);
        // `zoom: 'inline'` cannot go into MDX: load the client script instead
        if (opts.zoom) injectScript('page', `import 'yuhwa/zoom';`);
      },
    },
  };
}
