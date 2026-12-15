/**
 * Slidev codeblock transformer: renders ```yuhwa fences in slides at build time.
 *
 *   // setup/transformers.ts
 *   import { defineTransformersSetup } from '@slidev/types';
 *   import { yuhwaCodeblock } from 'yuhwa/slidev';
 *   export default defineTransformersSetup(() => ({
 *     codeblocks: [yuhwaCodeblock()],
 *   }));
 *
 *   // styles/index.ts
 *   import 'yuhwa/style.css';
 *
 * It runs before Slidev's own code blocks (Shiki, Mermaid, Monaco), so a
 * yuhwa fence becomes a figure instead of highlighted code. A fence with
 * `no-render` stays a code block, highlighted as `sourceLang` (default
 * `text`; Slidev's Shiki has no `yuhwa` and would fail the slide). Imports and `file="..."` resolve against
 * the slide's markdown file. In `slidev dev`, editing a `.yu` file a slide
 * reads (`file="..."` or an import) renders that slide again.
 */
import { fenceInfo, fenceLine, forVue, sourceFence, wantsRender, type YuhwaDocsOptions } from './figure.ts';
import { MD_LANGUAGES } from '../markdown.ts';
import { renderBlock } from './node.ts';

export type { YuhwaDocsOptions } from './figure.ts';

// structural Slidev types, so the package does not depend on Slidev
export interface SlidevCodeblockContext {
  /** the text after the opening fence: language and meta */
  info: string;
  code: string;
  /** the slide in the presentation; `index` is what Slidev reloads */
  slide?: { index?: number; source?: { filepath?: string } } | null;
  /** Slidev's options; `data.watchFiles` maps a file to the slides that read it */
  options?: { data?: { watchFiles?: Record<string, Set<number>> } };
}

export type SlidevCodeblockTransformer = (ctx: SlidevCodeblockContext) => string | undefined;

/**
 * A transformer for the `codeblocks` list of `setup/transformers.ts`. Returns
 * the figure HTML for a yuhwa fence and `undefined` for every other block,
 * which Slidev then renders as usual.
 */
export function yuhwaCodeblock(opts: YuhwaDocsOptions = {}): SlidevCodeblockTransformer {
  const languages = opts.languages ?? MD_LANGUAGES;
  // a slide is a Vue template
  const docs = forVue(opts);
  return (ctx) => {
    const { info, code, slide, options } = ctx;
    const { lang, meta, suffix } = fenceInfo(info);
    if (!wantsRender(lang, meta, languages)) {
      const source = sourceFence(lang, meta, opts);
      // the transformers share `ctx`: Slidev's own code block reads the new info
      if (source) {
        ctx.info = fenceLine(source.lang + suffix, source.meta);
      }
      return undefined;
    }
    const { html, files } = renderBlock(code, meta, docs, { file: slide?.source?.filepath });
    // as Slidev does for snippet imports: editing a file the block read
    // renders the slides that use it again
    const watched = options?.data?.watchFiles;
    if (slide?.index !== undefined && watched) {
      for (const file of files) {
        (watched[file] ??= new Set()).add(slide.index);
      }
    }
    return html;
  };
}

/**
 * The whole `setup/transformers.ts` default export, for decks that add no
 * other transformers:
 *
 *   // setup/transformers.ts
 *   export { default } from 'yuhwa/slidev';
 */
const transformersSetup: () => { codeblocks: SlidevCodeblockTransformer[] } = () => ({
  codeblocks: [yuhwaCodeblock()],
});
export default transformersSetup;
