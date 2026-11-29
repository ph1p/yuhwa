/**
 * Docs integration: every ```yuhwa fence is rendered to SVG at build time
 * (light + dark variant), followed by its highlighted source and an
 * "Open in editor" link. Flags after the language:
 *
 *   ```yuhwa no-code     diagram only
 *   ```yuhwa no-render   source only (for fragments and broken examples)
 *
 * A block with errors fails the build, so the docs cannot drift from the parser.
 */
import type { MarkdownRenderer } from 'vitepress';
import { readFileSync } from 'node:fs';
import { render } from 'yuhwa';

const DARK = 'midnight';

export function yuhwaFence(md: MarkdownRenderer, base: string): void {
  const fence = md.renderer.rules.fence!;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const [lang, ...flags] = token.info.trim().split(/\s+/);
    if (lang !== 'yuhwa') return fence(tokens, idx, options, env, self);
    token.info = 'yuhwa';
    const code = flags.includes('no-code') ? '' : fence(tokens, idx, options, env, self);
    if (flags.includes('no-render')) return code;

    const where = `${env.relativePath ?? 'docs'}:${(token.map?.[0] ?? 0) + 1}`;
    return yuhwaFigure(token.content, base, { file: env.path as string | undefined, where, code });
  };
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * Render yuhwa source to the docs figure: light + dark <img>, an "Edit" link
 * and the optional highlighted source below. Throws on parse errors.
 */
export function yuhwaFigure(
  source: string,
  base: string,
  opts: { file?: string; where?: string; code?: string } = {},
): string {
  const code = opts.code ?? '';
  // imports resolve against the markdown file at build time
  const io = {
    file: opts.file,
    resolve: (p: string) => {
      try {
        return readFileSync(p, 'utf8');
      } catch {
        return undefined;
      }
    },
  };
  const light = render(source, io);
  const errors = light.diagnostics.filter((d) => d.severity === 'error');
  if (errors.length)
    throw new Error(
      `yuhwa block at ${opts.where ?? 'docs'}:\n${errors.map((d) => `  line ${d.line}: ${d.message}`).join('\n')}`,
    );
  // a block that sets its own theme looks the same in both colour schemes
  const fixedTheme = 'theme' in light.diagram.settings;
  const alt = escapeHtml(light.diagram.settings.title ?? 'yuhwa diagram');
  // <img> instead of inline SVG: Vue strips the SVG's <style> (flow animation),
  // and diagram text would otherwise pollute the local search index
  const img = (svg: string, cls: string) =>
    `<img class="yuhwa-svg${cls}" src="data:image/svg+xml,${encodeURIComponent(svg)}" alt="${alt}" loading="lazy">`;
  const imgs = fixedTheme
    ? img(light.svg, '')
    : img(light.svg, ' yuhwa-light') + img(render(source, { ...io, theme: DARK }).svg, ' yuhwa-dark');
  // the editor cannot read imported files, so no Edit link for those blocks
  const editable = !light.diagram.imports?.length;
  const href = `${base}editor/#src=${Buffer.from(source, 'utf8').toString('base64url')}`;
  return `<div class="yuhwa-example${code ? '' : ' no-code'}"><figure class="yuhwa-figure">${imgs}${editable ? `<a class="yuhwa-open" href="${href}" target="_blank" rel="noopener" title="Open this diagram in the yuhwa editor"><svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M9.5 2.5h4v4M13.5 2.5 7 9M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Edit</span></a>` : ''}</figure>${code}</div>`;
}

/** TextMate grammar so Shiki can highlight yuhwa source */
export const yuhwaGrammar: { name: string; scopeName: string; patterns: object[]; repository: object } = {
  name: 'yuhwa',
  scopeName: 'source.yuhwa',
  patterns: [
    { include: '#comment' },
    { include: '#string' },
    { match: '^\\s*(layout|group|import|sequence|timeline|chart|git)\\b', name: 'keyword.control.yuhwa' },
    {
      match: '^\\s*([a-z][\\w-]*)\\s*(:)(?=\\s)',
      captures: { 1: { name: 'variable.other.setting.yuhwa' }, 2: { name: 'punctuation.separator.yuhwa' } },
    },
    { match: '<->|==>|=>|-->|->|\\.\\.>|--', name: 'keyword.operator.arrow.yuhwa' },
    {
      begin: '\\[',
      end: '\\]',
      name: 'meta.props.yuhwa',
      patterns: [
        { include: '#string' },
        { include: '#value' },
        { match: '([\\w-]+)\\s*(?=:)', name: 'entity.other.attribute-name.yuhwa' },
      ],
    },
    { match: '(?<=^|\\s)\\.[A-Za-z][\\w-]*', name: 'entity.name.type.class.yuhwa' },
    { match: '\\b(at|size|via|ports|label)\\b(?=\\s+[\\w-])', name: 'keyword.other.yuhwa' },
    { include: '#value' },
  ],
  repository: {
    comment: {
      patterns: [
        { match: '^\\s*#.*$', name: 'comment.line.number-sign.yuhwa' },
        { match: '//.*$', name: 'comment.line.double-slash.yuhwa' },
      ],
    },
    string: {
      patterns: [
        {
          begin: '"',
          end: '"',
          name: 'string.quoted.double.yuhwa',
          patterns: [{ match: '\\\\.', name: 'constant.character.escape.yuhwa' }],
        },
        { begin: "'", end: "'", name: 'string.quoted.single.yuhwa' },
      ],
    },
    value: {
      patterns: [
        { match: '#[0-9a-fA-F]{3,8}\\b', name: 'constant.other.color.yuhwa' },
        { match: '\\b-?\\d+(\\.\\d+)?\\b', name: 'constant.numeric.yuhwa' },
        { match: '\\b(true|false|none|auto)\\b', name: 'constant.language.yuhwa' },
      ],
    },
  },
};
