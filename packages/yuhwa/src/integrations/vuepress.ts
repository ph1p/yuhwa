/**
 * VuePress 2 plugin: renders ```yuhwa fences and adds the light/dark stylesheet.
 *
 *   // .vuepress/config.ts
 *   import { yuhwaPlugin } from 'yuhwa/vuepress';
 *   export default defineUserConfig({ plugins: [yuhwaPlugin()] });
 */
import yuhwaMarkdownIt from './markdown-it.ts';
import type { YuhwaDocsOptions } from './figure.ts';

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
    extendsMarkdown: (md) => yuhwaMarkdownIt(md, opts),
    clientConfigFile: (app: App): Promise<string> =>
      app.writeTemp('yuhwa/client.js', `import 'yuhwa/style.css';\nexport default {};\n`),
  };
}

export default yuhwaPlugin;
