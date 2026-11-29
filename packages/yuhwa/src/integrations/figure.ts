/**
 * Shared core of the docs integrations (markdown-it, remark, Astro, VuePress):
 * renders one yuhwa source to a `<figure class="yuhwa">` as a hast tree, so
 * remark/MDX pipelines can use it directly and markdown-it gets it as HTML.
 *
 * Diagrams go in as `<img src="data:image/svg+xml,...">` by default: Vue-based
 * sites strip the SVG's `<style>`, MDX cannot take raw HTML, and diagram text
 * stays out of the site search index.
 */
import { render, type Options, type Result } from '../index.ts';
import type { Diagnostic } from '../core/types.ts';

export interface YuhwaDocsOptions extends Omit<Options, 'theme' | 'file'> {
  /** theme for light mode (default `paper`) */
  theme?: string;
  /**
   * theme for dark mode (default `midnight`); `false` renders one image only.
   * A block that sets `theme:` itself always renders one image.
   */
  darkTheme?: string | false;
  /**
   * How the dark image is picked:
   * - `class` (default): two images; `yuhwa/style.css` shows the one
   *   matching the site's colour toggle (`.dark`, `[data-theme="dark"]` ...)
   * - `media`: a `<picture>` that follows the OS setting; needs no CSS
   */
  darkMode?: 'class' | 'media';
  /**
   * `svg` inlines the SVG instead of an `<img>` (markdown-it only; keeps
   * diagram text selectable and links clickable). Not for Vue-based sites.
   */
  output?: 'img' | 'svg';
  /** throw on errors and fail the build (default `true`); `false` shows them under the diagram */
  strict?: boolean;
  /** fence languages handled (default `['yuhwa']`) */
  languages?: string[];
}

export interface HastText {
  type: 'text';
  value: string;
}
export interface HastElement {
  type: 'element';
  tagName: string;
  properties: Record<string, string | string[] | boolean | undefined>;
  children: (HastElement | HastText)[];
}

export interface Figure {
  hast: HastElement;
  html: string;
  result: Result;
}

/** where a block came from, for error messages and relative imports */
export interface BlockInfo {
  file?: string;
  line?: number;
}

const el = (
  tagName: string,
  properties: HastElement['properties'],
  children: HastElement['children'] = [],
): HastElement => ({
  type: 'element',
  tagName,
  properties,
  children,
});

const dataUri = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;

export function errorMessage(errors: Diagnostic[], at: BlockInfo): string {
  const where = `${at.file ?? 'markdown'}${at.line ? `:${at.line}` : ''}`;
  return `yuhwa block at ${where}:\n${errors.map((d) => `  line ${d.line}: ${d.message}`).join('\n')}`;
}

export function renderFigure(source: string, opts: YuhwaDocsOptions = {}, at: BlockInfo = {}): Figure {
  const {
    theme,
    darkTheme = 'midnight',
    darkMode = 'class',
    output = 'img',
    strict = true,
    languages: _,
    ...rest
  } = opts;
  const base: Options = { ...rest, file: at.file };
  const light = render(source, { ...base, theme });
  const errors = light.diagnostics.filter((d) => d.severity === 'error');
  if (errors.length && strict) throw new Error(errorMessage(errors, at));

  const alt = light.diagram.settings.title ?? 'diagram';
  // a block with its own theme looks the same in both colour schemes
  const dark =
    darkTheme && !('theme' in light.diagram.settings) ? render(source, { ...base, theme: darkTheme }) : undefined;

  const children: HastElement['children'] = [];
  const img = (svg: string, cls: string[]) =>
    el('img', { src: dataUri(svg), alt, className: cls, loading: 'lazy', decoding: 'async' });
  const inline = (svg: string, cls: string[]) => el('div', { className: cls }, [{ type: 'text', value: svg }]);
  const one = output === 'svg' ? inline : img;
  if (!dark) children.push(one(light.svg, ['yuhwa-svg']));
  else if (darkMode === 'media' && output === 'img')
    children.push(
      el('picture', {}, [
        el('source', { media: '(prefers-color-scheme: dark)', srcSet: dataUri(dark.svg) }),
        img(light.svg, ['yuhwa-svg']),
      ]),
    );
  else children.push(one(light.svg, ['yuhwa-svg', 'yuhwa-light']), one(dark.svg, ['yuhwa-svg', 'yuhwa-dark']));
  if (errors.length)
    children.push(el('pre', { className: ['yuhwa-error'] }, [{ type: 'text', value: errorMessage(errors, at) }]));

  const hast = el('figure', { className: ['yuhwa'], dataYuhwa: '' }, children);
  return { hast, html: toHtml(hast, output === 'svg'), result: light };
}

const ATTR: Record<string, string> = { className: 'class', srcSet: 'srcset', dataYuhwa: 'data-yuhwa' };
const escape = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const VOID = new Set(['img', 'source']);

/** minimal hast → HTML; with `raw`, text inside a `div` is the inline SVG and stays unescaped */
function toHtml(node: HastElement | HastText, raw: boolean, parent = ''): string {
  if (node.type === 'text') return raw && parent === 'div' ? node.value : escape(node.value);
  const attrs = Object.entries(node.properties)
    .filter(([, v]) => v !== undefined && v !== false)
    .map(
      ([k, v]) =>
        ` ${ATTR[k] ?? k}${v === '' || v === true ? '' : `="${escape(Array.isArray(v) ? v.join(' ') : String(v))}"`}`,
    )
    .join('');
  if (VOID.has(node.tagName)) return `<${node.tagName}${attrs} />`; // self-closed: valid HTML and JSX (MDX)
  const inner = node.children.map((c) => toHtml(c, raw, node.tagName)).join('');
  return `<${node.tagName}${attrs}>${inner}</${node.tagName}>`;
}

/** `yuhwa no-render` (or any flag list) on a fence: leave it as a code block */
export function wantsRender(
  lang: string | null | undefined,
  meta: string | null | undefined,
  languages: string[] = ['yuhwa'],
): boolean {
  return !!lang && languages.includes(lang) && !/(^|\s)no-render(\s|$)/.test(meta ?? '');
}
