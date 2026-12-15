/**
 * Sätteri plugin (Astro 7's default Markdown processor): replaces ```yuhwa
 * code blocks with a rendered figure, in .md and .mdx alike. The Astro
 * integration registers it by itself; use this for a hand-built pipeline.
 *
 *   import { satteri } from '@astrojs/markdown-satteri';
 *   import satteriYuhwa from 'yuhwa/satteri';
 *   markdown: { processor: satteri({ mdastPlugins: [satteriYuhwa()] }) }
 */
import { fileURLToPath } from 'node:url';
import { mdastElement, sourceFence, wantsRender, zoomTag, type YuhwaDocsOptions } from './figure.ts';
import { renderBlock, trackPage } from './node.ts';

export type { YuhwaDocsOptions } from './figure.ts';

// structural Sätteri types, so the package does not depend on satteri
interface Code {
  type: 'code';
  lang?: string | null;
  meta?: string | null;
  value: string;
  position?: { start: { line: number } };
}
interface Root {
  type: 'root';
}
interface Context {
  replaceNode: (node: Code, replacement: unknown) => void;
  setProperty: (node: Code, key: 'lang' | 'meta', value: string | null) => void;
  appendChild: (node: Root, child: unknown) => void;
}
interface FactoryContext {
  fileURL?: URL;
}
export interface SatteriPlugin {
  name: string;
  options: { position: boolean };
  code: (node: Code, ctx: Context) => void;
  after: (root: Root, ctx: Context) => void;
}

export default function satteriYuhwa(opts: YuhwaDocsOptions = {}): (ctx: FactoryContext) => SatteriPlugin {
  return ({ fileURL }) => {
    const path = fileURL?.protocol === 'file:' ? fileURLToPath(fileURL) : undefined;
    const files = new Set<string>();
    let rendered = false;
    return {
      name: 'yuhwa',
      options: { position: true },
      code(node, ctx) {
        if (!wantsRender(node.lang, node.meta, opts.languages)) {
          // a no-render block goes to the highlighter as `sourceLang`
          const source = sourceFence(node.lang, node.meta, opts);
          if (source) {
            ctx.setProperty(node, 'lang', source.lang);
            ctx.setProperty(node, 'meta', source.meta);
          }
          return;
        }
        const figure = renderBlock(node.value, node.meta, opts, { file: path, line: node.position?.start.line });
        for (const diagramFile of figure.files) {
          files.add(diagramFile);
        }
        rendered = true;
        // raw HTML keeps an inline SVG intact; braces in it are not MDX expressions
        ctx.replaceNode(node, { raw: figure.html, mdxExpressions: false });
      },
      after(root, ctx) {
        if (path) {
          trackPage(path, files);
        }
        if (rendered && opts.inlineScript) {
          ctx.appendChild(root, mdastElement('yuhwaZoom', zoomTag()));
        }
      },
    };
  };
}

export { satteriYuhwa };
