/**
 * markdown-it plugin: renders ```yuhwa fences at build time.
 * Works in VitePress, VuePress, Eleventy, Slidev, Marp and any markdown-it setup.
 *
 *   import yuhwa from 'yuhwa/markdown-it';
 *   md.use(yuhwa, { theme: 'sepia, ocean' });
 *
 * Add `yuhwa/style.css` to the site for the light/dark switch.
 * A fence with `no-render` (```yuhwa no-render) stays a code block.
 * ```yuhwa file="diagrams/arch.yu" renders that file instead of the block.
 */
import { toHtml, wantsRender, zoomTag, type YuhwaDocsOptions } from './figure.ts';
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
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token: Token = tokens[idx];
    const [lang, ...flags] = token.info.trim().split(/\s+/);
    const meta = flags.join(' ');
    if (!wantsRender(lang, meta, languages)) {
      // drop the flags, and name the block `yuhwa` for the highlighter
      if (lang && languages.includes(lang)) {
        token.info = 'yuhwa';
      }
      return fence(tokens, idx, options, env, self);
    }
    const file = fileOf(env);
    const { html, files } = renderBlock(token.content, meta, opts, { file, line: (token.map?.[0] ?? 0) + 1 });
    watchFiles(env, files);
    // the zoom script goes in once per page, after the first figure
    if (opts.zoom !== 'inline' || !env || env.yuhwaZoom) {
      return html;
    }
    env.yuhwaZoom = true;
    return html + toHtml(zoomTag());
  };
}

export { yuhwaMarkdownIt };
