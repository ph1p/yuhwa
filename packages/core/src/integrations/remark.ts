/**
 * remark plugin: replaces ```yuhwa code blocks with a rendered figure.
 * Works with MDX too (no raw HTML involved), so it fits Docusaurus, Vocs,
 * Nextra, Fumadocs, Rspress, Astro and Starlight.
 *
 *   import remarkYuhwa from 'yuhwa/remark';
 *   remarkPlugins: [[remarkYuhwa, { theme: 'sepia, ocean' }]]
 *
 * Add `yuhwa/style.css` to the site for the light/dark switch.
 * A fence with `no-render` (```yuhwa no-render) stays a code block, handed
 * to the site's highlighter as `sourceLang` (default `text`).
 * ```yuhwa file="diagrams/arch.yu" renders that file instead of the block.
 */
import { mdastElement, sourceFence, wantsRender, zoomTag, type YuhwaDocsOptions } from './figure.ts';
import { renderBlock, trackPage } from './node.ts';

export type { YuhwaDocsOptions } from './figure.ts';

// structural mdast / vfile types, so the package does not depend on unified
interface Node {
  type: string;
  lang?: string | null;
  meta?: string | null;
  value?: string;
  position?: { start: { line: number } };
  children?: Node[];
  data?: Record<string, unknown>;
}
interface VFileLike {
  path?: string;
  history?: string[];
}

// `any` in the signature: unified's own Node and VFile types must be assignable
export default function remarkYuhwa(opts: YuhwaDocsOptions = {}): (tree: any, file?: any) => void {
  return (tree: Node, file?: VFileLike): void => {
    const path = file?.path ?? file?.history?.at(-1);
    let rendered = false;
    const files = new Set<string>();
    const walk = (node: Node) => {
      node.children?.forEach((child, i) => {
        if (child.type !== 'code') {
          walk(child);
        } else if (wantsRender(child.lang, child.meta, opts.languages)) {
          const figure = renderBlock(child.value ?? '', child.meta, opts, {
            file: path,
            line: child.position?.start.line,
          });
          for (const diagramFile of figure.files) {
            files.add(diagramFile);
          }
          rendered = true;
          node.children![i] = { ...mdastElement('yuhwa', figure.hast), position: child.position };
        } else {
          const source = sourceFence(child.lang, child.meta, opts);
          if (source) {
            child.lang = source.lang;
            child.meta = source.meta;
          }
        }
      });
    };
    walk(tree);
    // remark has no way to report dependencies; the Astro integration reads this
    if (path) {
      trackPage(path, files);
    }
    if (rendered && opts.inlineScript) {
      tree.children?.push(mdastElement('yuhwaZoom', zoomTag()));
    }
  };
}

export { remarkYuhwa };
