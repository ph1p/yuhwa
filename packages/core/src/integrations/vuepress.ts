/**
 * VuePress 2 plugin: renders ```yuhwa fences and adds the light/dark stylesheet.
 *
 *   // .vuepress/config.ts
 *   import { yuhwaPlugin } from 'yuhwa/vuepress';
 *   export default defineUserConfig({ plugins: [yuhwaPlugin()] });
 *
 * `yuhwaPlugin({ zoom: true })` also loads the pan and zoom script. The
 * canvas script always loads, for `output=canvas` fences.
 */
import yuhwaMarkdownIt from './markdown-it.ts';
import { clientImports, type YuhwaDocsOptions } from './figure.ts';

export type { YuhwaDocsOptions } from './figure.ts';

interface App {
  writeTemp: (file: string, content: string) => Promise<string>;
}

type Md = Parameters<typeof yuhwaMarkdownIt>[0];

export interface VuePressPlugin {
  name: string;
  extendsMarkdown: (md: Md) => void;
  clientConfigFile: (app: App) => Promise<string>;
}

export function yuhwaPlugin(opts: YuhwaDocsOptions = {}): VuePressPlugin {
  return {
    name: 'yuhwa',
    // an inline <script> would land in a Vue template: load the client script instead
    extendsMarkdown: (md) => yuhwaMarkdownIt(md, opts.zoom ? { ...opts, zoom: true } : opts),
    clientConfigFile: (app: App): Promise<string> =>
      app.writeTemp(
        'yuhwa/client.js',
        clientImports(opts)
          .map((specifier) => `import '${specifier}';\n`)
          .join('') + 'export default {};\n',
      ),
  };
}

export default yuhwaPlugin;
