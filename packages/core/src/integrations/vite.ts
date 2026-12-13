/**
 * Vite plugin: `import diagram from './arch.yu'` gives the rendered SVG
 * string, for apps (React, Vue, Svelte ...) and Vite-based docs sites.
 *
 *   import yuhwa from 'yuhwa/vite';
 *   export default defineConfig({ plugins: [yuhwa({ theme: 'midnight' })] });
 *
 *   import svg, { source, darkSvg } from './arch.yu';
 *
 * It takes the options of the docs integrations: theme, kit (the nearest
 * `yuhwa.kit.yu` by default), root, strict ... Errors fail the build unless
 * `strict: false`; imported .yu files and the kit are watched. `darkSvg` draws the
 * theme's dark side (no theme: midnight); a theme without a dark
 * side gives the same SVG twice.
 */
import { readFileSync } from 'node:fs';
import { diagramReader, outsideNote, sharedFor } from './node.ts';
import { projectConfigFor, usePluginsNear } from './plugins.ts';
import { isYuhwaPath, renderSides } from '../index.ts';
import { errorMessage, errorsOf, renderOptions, type YuhwaDocsOptions } from './figure.ts';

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

/**
 * Takes the options every integration takes. Those that shape a page figure
 * (`output`, `darkMode`, `zoom`, `inlineScript`, `png`, `languages`) do not
 * apply to an SVG string and are ignored.
 */
export default function yuhwaVite(opts: YuhwaDocsOptions = {}): VitePlugin {
  const strict = opts.strict ?? true;
  return {
    name: 'yuhwa',
    enforce: 'pre',
    load(id) {
      const [path] = id.split('?');
      if (!isYuhwaPath(path)) {
        return null;
      }
      const source = readFileSync(path, 'utf8');
      const { resolve, files, outside, root } = diagramReader(opts);
      usePluginsNear(path);
      const options = { ...renderOptions(sharedFor(opts, path), path), resolve };
      // like the docs integrations: a theme without a dark side looks the same in both schemes
      const { light, dark: darkResult } = renderSides(source, { ...options, darkTheme: opts.darkTheme });
      // imports and the kit, found or not: creating or editing one renders again
      const config = projectConfigFor(path)?.file;
      for (const file of config ? [...files, config] : files) {
        this.addWatchFile(file);
      }
      const report = (result: typeof light | undefined, file: string) => {
        const errors = errorsOf(result);
        if (!errors.length) {
          return;
        }
        const message = errorMessage(errors, { file }) + outsideNote(outside, root);
        if (strict) {
          this.error(message);
        } else {
          console.warn(message);
        }
      };
      report(light, path);
      report(darkResult, `${path} (dark)`);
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
