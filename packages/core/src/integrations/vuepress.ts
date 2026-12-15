/**
 * VuePress 2 plugin: renders ```yuhwa fences and adds the light/dark stylesheet.
 *
 *   // .vuepress/config.ts
 *   import { yuhwaPlugin } from 'yuhwa/vuepress';
 *   export default defineUserConfig({ plugins: [yuhwaPlugin()] });
 *
 * `yuhwaPlugin({ zoom: true })` also loads the pan and zoom script. The
 * canvas script always loads, for `output=canvas` fences. List it after a
 * highlighter plugin (`shikiPlugin`, `prismjsPlugin`) you add yourself, so
 * yuhwa sees the fences first.
 */
import yuhwaMarkdownIt from './markdown-it.ts';
import { clientImports, forVue, type YuhwaDocsOptions } from './figure.ts';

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
    // the page is a Vue template: no inline <script> (the client script loads
    // instead), no inline SVG
    extendsMarkdown: (md) => yuhwaMarkdownIt(md, { ...forVue(opts), inlineScript: false }),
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
