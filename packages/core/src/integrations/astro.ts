/**
 * Astro integration, also for Starlight: renders ```yuhwa blocks in .md and
 * .mdx and adds the light/dark stylesheet.
 *
 *   // astro.config.mjs
 *   import yuhwa from 'yuhwa/astro';
 *   export default defineConfig({ integrations: [starlight({...}), yuhwa()] });
 */
import remarkYuhwa from './remark.ts';
import type { YuhwaDocsOptions } from './figure.ts';

export type { YuhwaDocsOptions } from './figure.ts';

interface SetupParams {
  updateConfig: (config: { markdown: { remarkPlugins: unknown[] } }) => unknown;
  injectScript: (stage: 'page-ssr', content: string) => void;
}

export interface AstroIntegration {
  name: string;
  hooks: { 'astro:config:setup': (params: SetupParams) => void };
}

export default function yuhwa(opts: YuhwaDocsOptions = {}): AstroIntegration {
  return {
    name: 'yuhwa',
    hooks: {
      'astro:config:setup': ({ updateConfig, injectScript }: SetupParams) => {
        updateConfig({ markdown: { remarkPlugins: [[remarkYuhwa, opts]] } });
        injectScript('page-ssr', `import 'yuhwa/style.css';`);
      },
    },
  };
}
