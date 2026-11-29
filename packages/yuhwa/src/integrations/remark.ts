/**
 * remark plugin: replaces ```yuhwa code blocks with a rendered figure.
 * Works with MDX too (no raw HTML involved), so it fits Docusaurus, Vocs,
 * Nextra, Fumadocs, Rspress, Astro and Starlight.
 *
 *   import remarkYuhwa from 'yuhwa/remark';
 *   remarkPlugins: [[remarkYuhwa, { darkTheme: 'midnight' }]]
 *
 * Add `yuhwa/style.css` to the site for the light/dark switch.
 * A fence with `no-render` (```yuhwa no-render) stays a code block.
 */
import { renderFigure, wantsRender, type YuhwaDocsOptions } from './figure.ts';
import { diskResolve } from './node.ts';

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
    const walk = (node: Node) => {
      node.children?.forEach((child, i) => {
        if (child.type === 'code' && wantsRender(child.lang, child.meta, opts.languages)) {
          const { hast } = renderFigure(
            child.value ?? '',
            { resolve: diskResolve, ...opts },
            { file: path, line: child.position?.start.line },
          );
          // mdast-util-to-hast turns an unknown node with hName/hChildren into that element
          node.children![i] = {
            type: 'yuhwa',
            position: child.position,
            data: { hName: hast.tagName, hProperties: hast.properties, hChildren: hast.children },
          };
        } else walk(child);
      });
    };
    walk(tree);
  };
}

export { remarkYuhwa };
