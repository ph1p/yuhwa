/**
 * Docs integration: every ```yuhwa fence is rendered to SVG at build time
 * (light + dark variant), followed by its highlighted source and an
 * "Open in editor" link. Flags after the language:
 *
 *   ```yuhwa no-code     diagram only
 *   ```yuhwa no-render   source only (for fragments and broken examples)
 *   ```yuhwa zoom        pan and zoom viewer (`zoom=420` sets its height)
 *
 * A block with errors fails the build, so the docs cannot drift from the parser.
 */
import type { MarkdownRenderer } from 'vitepress';
import { zoomHeight } from 'yuhwa/zoom';
import { readFileSync } from 'node:fs';
import { MD_LANGUAGES, isYuhwaPath, renderSides } from 'yuhwa';

export function yuhwaFence(md: MarkdownRenderer, base: string): void {
  const fence = md.renderer.rules.fence!;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const [lang, ...flags] = token.info.trim().split(/\s+/);
    if (!MD_LANGUAGES.includes(lang)) {
      return fence(tokens, idx, options, env, self);
    }
    token.info = 'yuhwa';
    const code = flags.includes('no-code') ? '' : fence(tokens, idx, options, env, self);
    if (flags.includes('no-render')) {
      return code;
    }

    const where = `${env.relativePath ?? 'docs'}:${(token.map?.[0] ?? 0) + 1}`;
    const zoomFlag = flags.find((flag) => flag === 'zoom' || flag.startsWith('zoom='));
    const zoom = zoomFlag === undefined ? undefined : zoomFlag.slice(5);
    // `includes` makes VitePress watch the imported files and re-render the page when one changes
    return yuhwaFigure(token.content, base, {
      file: env.path as string | undefined,
      where,
      code,
      zoom,
      includes: env.includes as string[] | undefined,
    });
  };
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!);

/**
 * Render yuhwa source to the docs figure: light + dark <img>, an "Edit" link
 * and the optional highlighted source below. Throws on parse errors.
 */
export function yuhwaFigure(
  source: string,
  base: string,
  opts: { file?: string; where?: string; code?: string; zoom?: string; includes?: string[] } = {},
): string {
  const code = opts.code ?? '';
  // imports resolve against the markdown file at build time
  const io = {
    file: opts.file,
    resolve: (path: string) => {
      if (isYuhwaPath(path)) {
        opts.includes?.push(path);
      }
      try {
        return readFileSync(path, 'utf8');
      } catch {
        return undefined;
      }
    },
  };
  // no theme draws auto: paper here, midnight in the dark image
  const { light, dark } = renderSides(source, io);
  const errors = light.diagnostics.filter((diagnostic) => diagnostic.severity === 'error');
  if (errors.length) {
    throw new Error(
      `yuhwa block at ${opts.where ?? 'docs'}:\n${errors.map((diagnostic) => `  line ${diagnostic.line}: ${diagnostic.message}`).join('\n')}`,
    );
  }
  const alt = escapeHtml(light.diagram.settings.title ?? 'yuhwa diagram');
  // <img> instead of inline SVG: Vue strips the SVG's <style> (flow animation),
  // and diagram text would otherwise pollute the local search index
  const img = (svg: string, cls: string) =>
    `<img class="yuhwa-svg${cls}" src="data:image/svg+xml,${encodeURIComponent(svg)}" alt="${alt}" loading="lazy">`;
  // a theme without a dark side looks the same in both color schemes
  const imgs = dark ? img(light.svg, ' yuhwa-light') + img(dark.svg, ' yuhwa-dark') : img(light.svg, '');
  // the editor cannot read imported files, so no Edit link for those blocks
  const editable = !light.diagram.imports?.length;
  const href = `${base}editor/#src=${Buffer.from(source, 'utf8').toString('base64url')}`;
  // `zoom`: the client script (theme/index.ts) turns the view into a pan and zoom viewer
  const zoom = opts.zoom === undefined ? '' : ` data-zoom="${escapeHtml(zoomHeight(opts.zoom) ?? '')}"`;
  const view = zoom ? `<div class="yuhwa-view">${imgs}</div>` : imgs;
  return `<div class="yuhwa-example${code ? '' : ' no-code'}"><figure class="yuhwa-figure"${zoom}>${view}${editable ? `<a class="yuhwa-open" href="${href}" target="_blank" rel="noopener" title="Open this diagram in the yuhwa editor"><svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M9.5 2.5h4v4M13.5 2.5 7 9M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Edit</span></a>` : ''}</figure>${code}</div>`;
}

/** the VS Code extension's TextMate grammar, so the docs highlight like the editor */
export const yuhwaGrammar: { name: string; scopeName: string } = JSON.parse(
  readFileSync(new URL('../../../packages/vscode/syntaxes/yuhwa.tmLanguage.json', import.meta.url), 'utf8'),
);
