/**
 * markdown-it plugin: renders ```yuhwa fences at build time.
 * Works in VitePress, VuePress, Eleventy, Slidev, Marp and any markdown-it setup.
 *
 *   import yuhwa from 'yuhwa/markdown-it';
 *   md.use(yuhwa, { theme: 'sepia, ocean' });
 *
 * Add `yuhwa/style.css` to the site for the light/dark switch.
 * A fence with `no-render` (```yuhwa no-render) stays a code block, handed
 * to the site's highlighter as `sourceLang` (default `text`).
 * ```yuhwa file="diagrams/arch.yu" renders that file instead of the block.
 */
import {
  fenceInfo,
  fenceLine,
  forVue,
  sourceFence,
  sourceHtml,
  toHtml,
  wantsRender,
  zoomTag,
  type YuhwaDocsOptions,
} from './figure.ts';
import { MD_LANGUAGES } from '../markdown.ts';
import { renderBlock } from './node.ts';

export type { YuhwaDocsOptions } from './figure.ts';

// structural types, so the package does not depend on markdown-it
interface Token {
  info: string;
  content: string;
  map: [number, number] | null;
}
type Rule = (tokens: any[], idx: number, options: any, env: any, self: any) => string | Promise<string>;
interface MarkdownIt {
  renderer: { rules: { fence?: Rule } };
}

/** the markdown file being rendered, as the known hosts pass it in `env` */
function fileOf(env: any): string | undefined {
  // VitePress: path; VuePress: filePath; Eleventy: page.inputPath
  return env?.path ?? env?.filePath ?? env?.page?.inputPath ?? undefined;
}

/** Eleventy passes its data object as `env` */
const isEleventy = (env: any): boolean => env?.eleventy !== undefined || env?.page?.inputPath !== undefined;

/**
 * Hands the diagram files a block read to the host, so its dev server
 * re-renders the page when one changes: VitePress watches `env.includes`,
 * VuePress turns `env.importedFiles` into page dependencies.
 */
function watchFiles(env: any, files: string[] = []): void {
  if (!env || !files.length) {
    return;
  }
  if (Array.isArray(env.includes)) {
    env.includes.push(...files);
  } else if (env.filePath !== undefined || Array.isArray(env.importedFiles)) {
    (env.importedFiles ??= []).push(...files);
  }
}

export default function yuhwaMarkdownIt(md: MarkdownIt, opts: YuhwaDocsOptions = {}): void {
  const fence = md.renderer.rules.fence!;
  const languages = opts.languages ?? MD_LANGUAGES;
  let vueDocs: YuhwaDocsOptions | undefined;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token: Token = tokens[idx];
    const { lang, meta, suffix } = fenceInfo(token.info);
    if (!wantsRender(lang, meta, languages)) {
      const source = sourceFence(lang, meta, opts);
      if (source) {
        // Eleventy's Prism plugin puts a language it has no grammar for (`text`
        // included) into the page unescaped: the block is escaped here instead
        if (!opts.sourceLang && isEleventy(env)) {
          return sourceHtml(token.content, source.lang);
        }
        token.info = fenceLine(source.lang + suffix, source.meta);
      }
      return fence(tokens, idx, options, env, self);
    }
    const file = fileOf(env);
    // VitePress compiles the page as a Vue template
    const docs = Array.isArray(env?.includes) ? (vueDocs ??= forVue(opts)) : opts;
    const { html, files } = renderBlock(token.content, meta, docs, { file, line: (token.map?.[0] ?? 0) + 1 });
    watchFiles(env, files);
    // the zoom script goes in once per page, after the first figure
    if (!opts.inlineScript || !env || env.yuhwaZoom) {
      return html;
    }
    env.yuhwaZoom = true;
    return html + toHtml(zoomTag());
  };
}

export { yuhwaMarkdownIt };
