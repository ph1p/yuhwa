/**
 * Vite plugin: `import diagram from './arch.yu'` gives the rendered SVG
 * string, for apps (React, Vue, Svelte ...) and Vite-based docs sites.
 *
 *   import yuhwa from 'yuhwa/vite';
 *   export default defineConfig({ plugins: [yuhwa({ theme: 'midnight' })] });
 *
 *   import svg, { source, darkSvg } from './arch.yu';
 *
 * Errors fail the build; imported .yu files are watched. A diagram that sets
 * `theme:` itself gets the same SVG as `darkSvg`.
 */
import { readFileSync } from 'node:fs';
import { diskResolve } from './node.ts';
import { isYuhwaPath, render } from '../index.ts';
import { errorMessage, type YuhwaDocsOptions } from './figure.ts';

export type { YuhwaDocsOptions } from './figure.ts';

interface PluginContext {
  addWatchFile: (id: string) => void;
  error: (msg: string) => never;
}

export interface VitePlugin {
  name: string;
  enforce: 'pre';
  load: (this: PluginContext, id: string) => string | null;
}

export default function yuhwaVite(opts: Pick<YuhwaDocsOptions, 'theme' | 'darkTheme' | 'measure'> = {}): VitePlugin {
  return {
    name: 'yuhwa',
    enforce: 'pre',
    load(id) {
      const [path] = id.split('?');
      if (!isYuhwaPath(path)) {
        return null;
      }
      const source = readFileSync(path, 'utf8');
      // light and dark renders share one read per import
      const cache = new Map<string, string | undefined>();
      const resolve = (p: string) => {
        if (!cache.has(p)) {
          cache.set(p, diskResolve(p));
          if (cache.get(p) !== undefined) {
            this.addWatchFile(p);
          }
        }
        return cache.get(p);
      };
      const r = render(source, { theme: opts.theme, measure: opts.measure, file: path, resolve });
      const errors = r.diagnostics.filter((d) => d.severity === 'error');
      if (errors.length) {
        this.error(errorMessage(errors, { file: path }));
      }
      // like the docs integrations: a diagram with its own theme looks the same in both schemes
      let dark = r.svg;
      if (opts.darkTheme !== false && !('theme' in r.diagram.settings)) {
        const d = render(source, { theme: opts.darkTheme ?? 'midnight', measure: opts.measure, file: path, resolve });
        const darkErrors = d.diagnostics.filter((x) => x.severity === 'error');
        if (darkErrors.length) {
          this.error(errorMessage(darkErrors, { file: `${path} (dark)` }));
        }
        dark = d.svg;
      }
      return [
        `export default ${JSON.stringify(r.svg)};`,
        `export const darkSvg = ${JSON.stringify(dark)};`,
        `export const source = ${JSON.stringify(source)};`,
        `export const title = ${JSON.stringify(r.diagram.settings.title ?? '')};`,
      ].join('\n');
    },
  };
}

export { yuhwaVite };
