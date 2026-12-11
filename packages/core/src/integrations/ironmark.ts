/**
 * ironmark support: renders ```yuhwa fences before ironmark parses the file.
 *
 *   // runtime
 *   import ironmark from 'ironmark';
 *   import { renderFences } from 'yuhwa/ironmark';
 *   ironmark.parse(renderFences(md, {}, 'docs/page.md')).html();
 *
 *   // Vite: list yuhwa before ironmark; both run as `pre` plugins, in order
 *   import ironmark from 'ironmark/vite';
 *   import yuhwa from 'yuhwa/ironmark';
 *   export default defineConfig({ plugins: [yuhwa(), ironmark()] });
 *
 * Each block becomes the same `<figure class="yuhwa">` as in the other docs
 * integrations; void tags are self-closed and `.mdx` files get `className`, so
 * MDX takes it as JSX. `.mdx` files always get images (`output: 'img'`).
 * A fence with `no-render` (```yuhwa no-render) stays a code block.
 * ```yuhwa file="diagrams/arch.yu" renders that file instead of the block.
 * `zoom: 'inline'` adds the zoom script to `.md` output only; in `.mdx`, import `yuhwa/zoom`.
 */
import { toHtml, wantsRender, zoomTag, type YuhwaDocsOptions } from './figure.ts';
import { renderBlock } from './node.ts';

export type { YuhwaDocsOptions } from './figure.ts';

const JSX_ATTR: Record<string, string> = { class: 'className', srcset: 'srcSet' };
const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)(.*)$/;

/**
 * replaces every yuhwa fence in `md` with its rendered figure; `files`, when
 * given, collects the diagram files the blocks read (`file="..."` and imports)
 */
export function renderFences(md: string, opts: YuhwaDocsOptions = {}, file?: string, files?: Set<string>): string {
  const lines = md.split('\n');
  const out: string[] = [];
  const jsx = /\.mdx$/i.test(file ?? '');
  let script = opts.zoom === 'inline' && !jsx;
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(FENCE);
    if (!match) {
      out.push(lines[i]);
      continue;
    }
    const [, fence, lang, meta] = match;
    // CommonMark: the closing fence uses the same char, at least as many
    const close = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}\\s*$`);
    let j = i + 1;
    while (j < lines.length && !close.test(lines[j])) {
      j++;
    }
    // other fences (```markdown showing a yuhwa block) and unclosed ones stay as written
    if (j >= lines.length || !wantsRender(lang, meta.trim(), opts.languages)) {
      out.push(...lines.slice(i, j + 1));
      i = j;
      continue;
    }
    const source = lines.slice(i + 1, j).join('\n');
    // MDX reads an inline SVG's `<style>` and attributes as JSX, so it always gets images
    const figure = renderBlock(source, meta.trim(), jsx ? { ...opts, output: 'img' } : opts, { file, line: i + 1 });
    let { html } = figure;
    for (const diagramFile of figure.files) {
      files?.add(diagramFile);
    }
    // MDX keeps written JSX verbatim, so use the JSX attribute names there, and
    // braces (in titles or error text) would start a JS expression
    if (jsx) {
      html = html
        .replace(/ (class|srcset)="/g, (_, attribute: string) => ` ${JSX_ATTR[attribute]}="`)
        .replace(/[{}]/g, (brace) => (brace === '{' ? '&#123;' : '&#125;'));
    }
    if (script) {
      html += toHtml(zoomTag());
      script = false;
    }
    // an HTML block ends at a blank line: keep the figure on one block
    out.push('', html.replace(/\n\s*\n/g, '\n'), '');
    i = j;
  }
  return out.join('\n');
}

interface VitePlugin {
  name: string;
  enforce: 'pre';
  transform: (
    this: { addWatchFile?: (id: string) => void; error: (message: string) => never },
    code: string,
    id: string,
  ) => string | null;
}

/** Vite plugin for ironmark sites: renders yuhwa fences in `.md` and `.mdx` files */
export default function yuhwaIronmark(opts: YuhwaDocsOptions & { include?: RegExp } = {}): VitePlugin {
  const { include = /\.mdx?$/, ...docs } = opts;
  return {
    name: 'yuhwa-ironmark',
    enforce: 'pre',
    transform(code, id) {
      const [file] = id.split('?');
      if (!include.test(file)) {
        return null;
      }
      try {
        const files = new Set<string>();
        const out = renderFences(code, docs, file, files);
        // the dev server reloads the page when a diagram file it read changes
        for (const diagramFile of files) {
          this.addWatchFile?.(diagramFile);
        }
        return out;
      } catch (error) {
        return this.error((error as Error).message);
      }
    },
  };
}

export { yuhwaIronmark };
