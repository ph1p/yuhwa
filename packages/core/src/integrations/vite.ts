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
  error: (message: string) => never;
}

export interface VitePlugin {
  name: string;
  enforce: 'pre';
  load: (this: PluginContext, id: string) => string | null;
}

export default function yuhwaVite(
  opts: Pick<YuhwaDocsOptions, 'theme' | 'darkTheme' | 'measure' | 'vars' | 'settings' | 'classes' | 'themes'> = {},
): VitePlugin {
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
      const resolve = (importPath: string) => {
        if (!cache.has(importPath)) {
          cache.set(importPath, diskResolve(importPath));
          if (cache.get(importPath) !== undefined) {
            this.addWatchFile(importPath);
          }
        }
        return cache.get(importPath);
      };
      const renderOptions = {
        theme: opts.theme,
        vars: opts.vars,
        settings: opts.settings,
        classes: opts.classes,
        themes: opts.themes,
        measure: opts.measure,
        file: path,
        resolve,
      };
      // like the docs integrations: a theme without a dark side looks the same in both schemes
      const { light, dark: darkResult } =
        opts.darkTheme === false
          ? { light: render(source, renderOptions), dark: undefined }
          : renderSides(source, renderOptions);
      const errors = light.diagnostics.filter((diagnostic) => diagnostic.severity === 'error');
      if (errors.length) {
        this.error(errorMessage(errors, { file: path }));
      }
      const darkErrors = darkResult?.diagnostics.filter((diagnostic) => diagnostic.severity === 'error') ?? [];
      if (darkErrors.length) {
        this.error(errorMessage(darkErrors, { file: `${path} (dark)` }));
      }
      const dark = darkResult?.svg ?? light.svg;
      return [
        `export default ${JSON.stringify(light.svg)};`,
        `export const darkSvg = ${JSON.stringify(dark)};`,
        `export const source = ${JSON.stringify(source)};`,
        `export const title = ${JSON.stringify(light.diagram.settings.title ?? '')};`,
      ].join('\n');
    },
  };
}

export { yuhwaVite };
