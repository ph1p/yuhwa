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
 * MDX takes it as JSX.
 * A fence with `no-render` (```yuhwa no-render) stays a code block.
 */
import { renderFigure, wantsRender, type YuhwaDocsOptions } from './figure.ts';
import { diskResolve } from './node.ts';

export type { YuhwaDocsOptions } from './figure.ts';

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)(.*)$/;

/** replaces every yuhwa fence in `md` with its rendered figure */
export function renderFences(md: string, opts: YuhwaDocsOptions = {}, file?: string): string {
  const lines = md.split('\n');
  const out: string[] = [];
  const jsx = /\.mdx$/i.test(file ?? '');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(FENCE);
    if (!m) {
      out.push(lines[i]);
      continue;
    }
    const [, fence, lang, meta] = m;
    // CommonMark: the closing fence uses the same char, at least as many
    const close = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}\\s*$`);
    let j = i + 1;
    while (j < lines.length && !close.test(lines[j])) j++;
    // other fences (```markdown showing a yuhwa block) and unclosed ones stay as written
    if (j >= lines.length || !wantsRender(lang, meta.trim(), opts.languages)) {
      out.push(...lines.slice(i, j + 1));
      i = j;
      continue;
    }
    const source = lines.slice(i + 1, j).join('\n');
    let { html } = renderFigure(source, { resolve: diskResolve, ...opts }, { file, line: i + 1 });
    // MDX keeps written JSX verbatim, so use the JSX attribute names there
    if (jsx)
      html = html.replace(/ (class|srcset)="/g, (_, a: string) => ` ${a === 'class' ? 'className' : 'srcSet'}="`);
    // an HTML block ends at a blank line: keep the figure on one block
    out.push('', html.replace(/\n\s*\n/g, '\n'), '');
    i = j;
  }
  return out.join('\n');
}

interface VitePlugin {
  name: string;
  enforce: 'pre';
  transform: (this: { error: (msg: string) => never }, code: string, id: string) => string | null;
}

/** Vite plugin for ironmark sites: renders yuhwa fences in `.md` and `.mdx` files */
export default function yuhwaIronmark(opts: YuhwaDocsOptions & { include?: RegExp } = {}): VitePlugin {
  const { include = /\.mdx?$/, ...docs } = opts;
  return {
    name: 'yuhwa-ironmark',
    enforce: 'pre',
    transform(code, id) {
      const [file] = id.split('?');
      if (!include.test(file)) return null;
      try {
        return renderFences(code, docs, file);
      } catch (e) {
        return this.error((e as Error).message);
      }
    },
  };
}

export { yuhwaIronmark };
