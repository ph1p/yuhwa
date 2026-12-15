/**
 * Astro integration, also for Starlight: renders ```yuhwa blocks in .md and
 * .mdx and adds the light/dark stylesheet. It plugs into whichever Markdown
 * processor the site uses: Sätteri (the Astro 7 default) or unified/remark.
 *
 *   // astro.config.mjs
 *   import yuhwa from 'yuhwa/astro';
 *   export default defineConfig({ integrations: [starlight({...}), yuhwa()] });
 *
 * `yuhwa({ zoom: true })` also loads the pan and zoom script. The canvas
 * script always loads, for `output=canvas` fences.
 */
import remarkYuhwa from './remark.ts';
import satteriYuhwa from './satteri.ts';
import { clientImports, type YuhwaDocsOptions } from './figure.ts';
import { onTrack, pagesUsing } from './node.ts';

export type { YuhwaDocsOptions } from './figure.ts';

// structural Vite types, so the package does not depend on Vite
interface Watcher {
  on: (event: 'change' | 'add', fn: (file: string) => void) => unknown;
  add: (files: string[]) => unknown;
  emit: (event: 'change', file: string) => unknown;
}
interface DevPlugin {
  name: string;
  apply: 'serve';
  configureServer: (server: { watcher: Watcher }) => void;
}

interface SetupParams {
  command?: string;
  // Astro 7: the processor is mutable, integrations add plugins to its options
  config?: {
    markdown?: { processor?: { name: string; options: { mdastPlugins?: unknown[]; remarkPlugins?: unknown[] } } };
  };
  updateConfig: (config: { markdown?: { remarkPlugins: unknown[] }; vite?: { plugins: DevPlugin[] } }) => unknown;
  injectScript: (stage: 'page-ssr' | 'page', content: string) => void;
}

/**
 * Dev only: when a diagram file a page read changes (`file="..."` or an
 * import), report its pages as changed, so Astro renders them again.
 */
function watchDiagrams(): DevPlugin {
  return {
    name: 'yuhwa-watch',
    apply: 'serve',
    configureServer({ watcher }) {
      // files outside the project root are not watched yet
      onTrack((files) => watcher.add(files));
      const changed = (file: string) => {
        for (const page of pagesUsing(file)) {
          watcher.emit('change', page);
        }
      };
      watcher.on('change', changed);
      watcher.on('add', changed);
    },
  };
}

export interface AstroIntegration {
  name: string;
  hooks: { 'astro:config:setup': (params: SetupParams) => void };
}

export default function yuhwa(opts: YuhwaDocsOptions = {}): AstroIntegration {
  // an inline script cannot go into MDX: the client script is injected below instead
  const docs: YuhwaDocsOptions = { ...opts, inlineScript: false };
  return {
    name: 'yuhwa',
    hooks: {
      'astro:config:setup': ({ command, config, updateConfig, injectScript }: SetupParams) => {
        const processor = config?.markdown?.processor;
        if (!processor) {
          // Astro 6 and older: no processor, plugins go to markdown.remarkPlugins
          updateConfig({ markdown: { remarkPlugins: [[remarkYuhwa, docs]] } });
        } else if (processor.name === 'satteri') {
          (processor.options.mdastPlugins ??= []).push(satteriYuhwa(docs));
        } else if (processor.name === 'unified') {
          (processor.options.remarkPlugins ??= []).push([remarkYuhwa, docs]);
        } else {
          console.warn(
            `yuhwa: the Markdown processor '${processor.name}' is not supported; yuhwa blocks are not rendered`,
          );
        }
        if (command === 'dev') {
          updateConfig({ vite: { plugins: [watchDiagrams()] } });
        }
        for (const specifier of clientImports(opts)) {
          injectScript(specifier.endsWith('.css') ? 'page-ssr' : 'page', `import '${specifier}';`);
        }
      },
    },
  };
}
