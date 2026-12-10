/**
 * Vite plugin: `import diagram from './arch.yu'` gives the rendered SVG
 * string, for apps (React, Vue, Svelte ...) and Vite-based docs sites.
 *
 *   import yuhwa from 'yuhwa/vite';
 *   export default defineConfig({ plugins: [yuhwa({ theme: 'midnight' })] });
 *
 *   import svg, { source, darkSvg } from './arch.yu';
 *
 * Errors fail the build; imported .yu files are watched. `darkSvg` draws the
 * theme's dark side (no theme: midnight); a theme without a dark
 * side gives the same SVG twice.
 */
import { readFileSync } from 'node:fs';
import { diskResolve } from './node.ts';
import { isYuhwaPath, render, renderSides } from '../index.ts';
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
      // each import is read once, and watched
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
      const io = { theme: opts.theme, measure: opts.measure, file: path, resolve };
      // like the docs integrations: a theme without a dark side looks the same in both schemes
      const { light: r, dark: d } =
        opts.darkTheme === false ? { light: render(source, io), dark: undefined } : renderSides(source, io);
      const errors = r.diagnostics.filter((x) => x.severity === 'error');
      if (errors.length) {
        this.error(errorMessage(errors, { file: path }));
      }
      const darkErrors = d?.diagnostics.filter((x) => x.severity === 'error') ?? [];
      if (darkErrors.length) {
        this.error(errorMessage(darkErrors, { file: `${path} (dark)` }));
      }
      const dark = d?.svg ?? r.svg;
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
