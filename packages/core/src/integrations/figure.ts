/**
 * Shared core of the docs integrations (markdown-it, remark, Astro, VuePress):
 * renders one yuhwa source to a `<figure class="yuhwa">` as a hast tree, so
 * remark/MDX pipelines can use it directly and markdown-it gets it as HTML.
 *
 * Diagrams go in as `<img src="data:image/svg+xml,...">` by default: Vue-based
 * sites strip the SVG's `<style>`, MDX cannot take raw HTML, and diagram text
 * stays out of the site search index.
 */
import { render, renderSides, type Options, type Output, type Result, type ViewOptions } from '../index.ts';
import type { Diagnostic } from '../core/types.ts';
import { zoomScript } from './zoom-script.ts';
import { zoomHeight } from '../zoom.ts';
import { table } from '../core/guard.ts';
import { base64, svgSize } from '../raster.ts';
import { svgDataUri } from '../svg-uri.ts';
import { svgToPng, type PngOptions } from './png.ts';
import { MD_LANGUAGES } from '../markdown.ts';

/** the render options and view options, plus what only the docs integrations take */
export interface YuhwaDocsOptions extends Omit<Options, 'file'>, ViewOptions {
  /**
   * How the dark image is picked:
   * - `class` (default): `yuhwa/style.css` shows the one matching the
   *   site's color toggle (`.dark`, `[data-theme="dark"]` ...)
   * - `media`: a `<picture>` that follows the OS setting; needs no CSS.
   *   Only with `output: 'img'` or `'png'`: inline SVGs fall back to `class`
   */
  darkMode?: 'class' | 'media';
  /**
   * Adds the client script (pan and zoom) inline, once per page, instead of
   * loading `yuhwa/zoom`. For plain HTML output, not for MDX or Vue-based sites.
   */
  inlineScript?: boolean;
  /** scale and fonts for `output: 'png'` (default scale 2, system fonts) */
  png?: PngOptions;
  /** throw on errors and fail the build (default `true`); `false` shows them under the diagram */
  strict?: boolean;
  /** fence languages handled (default `['yuhwa', 'yu']`) */
  languages?: string[];
  /**
   * The language a `no-render` block goes to the site's highlighter as
   * (default `text`: plain, known to every highlighter, so none fails or
   * warns). Set `yuhwa` once the highlighter has `yuhwa/grammar`.
   */
  sourceLang?: string;
  /**
   * Folder that `file="..."` blocks and imports must stay inside. A `file`
   * path that starts with `/` resolves against it. Unset: any `.yu` file.
   */
  root?: string;
}

interface HastText {
  type: 'text';
  value: string;
}
export interface HastElement {
  type: 'element';
  tagName: string;
  properties: Record<string, string | string[] | number | boolean | undefined>;
  children: (HastElement | HastText)[];
}

export interface Figure {
  hast: HastElement;
  html: string;
  result: Result;
  /** absolute paths of the `.yu` files the block read (`file="..."` and imports); set by `renderBlock` */
  files?: string[];
}

/** where a block came from, for error messages and relative imports */
export interface BlockInfo {
  /** the markdown file */
  file?: string;
  line?: number;
  /** the diagram file a `file="..."` block renders; imports resolve against it */
  diagram?: string;
}

const hastElement = (
  tagName: string,
  properties: HastElement['properties'],
  children: HastElement['children'] = [],
): HastElement => ({
  type: 'element',
  tagName,
  properties,
  children,
});

const where = (at: BlockInfo) =>
  `${at.file ?? 'markdown'}${at.line ? `:${at.line}` : ''}${at.diagram ? ` (${at.diagram})` : ''}`;

/** the error diagnostics of a render, none when there is no render */
export function errorsOf(result: Result | undefined): Diagnostic[] {
  return result?.diagnostics.filter((diagnostic) => diagnostic.severity === 'error') ?? [];
}

export function errorMessage(errors: Diagnostic[], at: BlockInfo): string {
  return `yuhwa block at ${where(at)}:\n${errors.map((error) => `  line ${error.line}: ${error.message}`).join('\n')}`;
}

/** a problem with the block itself (not its diagram), worded like `errorMessage` */
export function blockMessage(message: string, at: BlockInfo): string {
  return `yuhwa block at ${where(at)}:\n  ${message}`;
}

/** the figure for a block that could not be read: throws when `strict`, else shows the message */
export function errorFigure(message: string, opts: YuhwaDocsOptions = {}): Figure {
  if (opts.strict ?? true) {
    throw new Error(message);
  }
  const hast = hastElement('figure', { className: ['yuhwa'], dataYuhwa: '' }, [
    hastElement('pre', { className: ['yuhwa-error'] }, [{ type: 'text', value: message }]),
  ]);
  return { hast, html: toHtml(hast, false), result: render('') };
}

export { fenceFile } from '../markdown.ts';

/** `zoom`, `zoom=<height>` and `no-zoom` in a fence's meta, over the options */
export function fenceZoom(meta: string | null | undefined, opts: YuhwaDocsOptions = {}): YuhwaDocsOptions['zoom'] {
  const match = /(?:^|\s)(no-zoom|zoom(?:=(?:"([^"]*)"|'([^']*)'|(\S+)))?)(?=\s|$)/.exec(meta ?? '');
  if (!match) {
    return opts.zoom;
  }
  if (match[1] === 'no-zoom') {
    return false;
  }
  return match[2] ?? match[3] ?? match[4] ?? (opts.zoom || true);
}

/**
 * `output=img`, `output=png` or `output=canvas` in a fence's meta, over the
 * options. A fence cannot pick `svg`: MDX and Vue-based sites cannot take it.
 */
export function fenceOutput(meta: string | null | undefined, opts: YuhwaDocsOptions = {}): Output | undefined {
  return (/(?:^|\s)output=(img|png|canvas)(?=\s|$)/.exec(meta ?? '')?.[1] as Output | undefined) ?? opts.output;
}

/** an mdast node that mdast-util-to-hast (and Sätteri) turns into `el` */
export const mdastElement = (
  type: string,
  el: HastElement,
): {
  type: string;
  data: { hName: string; hProperties: HastElement['properties']; hChildren: HastElement['children'] };
} => ({
  type,
  data: { hName: el.tagName, hProperties: el.properties, hChildren: el.children },
});

/** the pan and zoom script as an inline `<script>`, once per page */
export const zoomTag = (): HastElement => hastElement('script', {}, [{ type: 'text', value: zoomScript }]);

/**
 * The modules a site loads in its client code for these options: the
 * stylesheet, the pan and zoom script with `zoom`, and the canvas script,
 * which any fence can ask for with `output=canvas` (it does nothing without
 * such a figure).
 */
export function clientImports(opts: YuhwaDocsOptions = {}): string[] {
  return ['yuhwa/style.css', ...(opts.zoom ? ['yuhwa/zoom'] : []), 'yuhwa/canvas'];
}

/** the integration options that shape the page or the build, not the diagram */
const PAGE_KEYS = [
  'darkTheme',
  'darkMode',
  'output',
  'png',
  'strict',
  'languages',
  'root',
  'zoom',
  'inlineScript',
] as const satisfies readonly (keyof YuhwaDocsOptions)[];

/** The options `render` takes from integration options: those that only shape the page are left out. */
export function renderOptions(opts: YuhwaDocsOptions, file: string | undefined): Options {
  const rest: Record<string, unknown> = { ...opts };
  for (const key of PAGE_KEYS) {
    delete rest[key];
  }
  return { ...(rest as Options), file };
}

export function renderFigure(source: string, opts: YuhwaDocsOptions = {}, at: BlockInfo = {}): Figure {
  const { darkTheme, darkMode = 'class', output = 'img', png, strict = true, zoom } = opts;
  const base = renderOptions(opts, at.diagram ?? at.file);
  // two images, each drawing one side of a theme with a dark side; no theme draws paper and midnight
  const { light, dark } = renderSides(source, { ...base, darkTheme });
  const errors = errorsOf(light);
  if (errors.length && strict) {
    throw new Error(errorMessage(errors, at));
  }

  const alt = light.diagram.settings.title ?? 'diagram';

  const children: HastElement['children'] = [];
  const asPng = output === 'png';
  // a PNG is drawn at `scale` times its size; width keeps it at the diagram's size
  const src = (svg: string) => (asPng ? `data:image/png;base64,${base64(svgToPng(svg, png))}` : svgDataUri(svg));
  const img = (svg: string, className: string[]) =>
    hastElement('img', {
      src: src(svg),
      alt,
      width: asPng ? svgSize(svg).width : undefined,
      className,
      loading: 'lazy',
      decoding: 'async',
    });
  const inline = (svg: string, className: string[]) =>
    hastElement('div', { className }, [{ type: 'text', value: svg }]);
  const one = output === 'svg' ? inline : img;
  if (!dark) {
    children.push(one(light.svg, ['yuhwa-svg']));
  } else if (darkMode === 'media' && (output === 'img' || asPng)) {
    children.push(
      hastElement('picture', {}, [
        hastElement('source', { media: '(prefers-color-scheme: dark)', srcSet: src(dark.svg) }),
        img(light.svg, ['yuhwa-svg']),
      ]),
    );
  } else {
    children.push(one(light.svg, ['yuhwa-svg', 'yuhwa-light']), one(dark.svg, ['yuhwa-svg', 'yuhwa-dark']));
  }
  // the viewer goes around the diagram only, not the error list
  if (zoom) {
    children.splice(0, children.length, hastElement('div', { className: ['yuhwa-view'] }, [...children]));
  }
  if (errors.length) {
    children.push(
      hastElement('pre', { className: ['yuhwa-error'] }, [{ type: 'text', value: errorMessage(errors, at) }]),
    );
  }

  const height = zoom ? (zoomHeight(zoom) ?? '') : undefined;
  const hast = hastElement(
    'figure',
    { className: ['yuhwa'], dataYuhwa: '', dataZoom: height, dataOutput: output === 'canvas' ? 'canvas' : undefined },
    children,
  );
  return { hast, html: toHtml(hast, output === 'svg'), result: light };
}

const ATTR: Record<string, string> = table({
  className: 'class',
  srcSet: 'srcset',
  dataYuhwa: 'data-yuhwa',
  dataZoom: 'data-zoom',
  dataOutput: 'data-output',
});
const escape = (text: string) =>
  text.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!);
const VOID = new Set(['img', 'source']);

/** braces as entities, so a template language (MDX, Vue, Nunjucks) keeps them as text */
export const escapeBraces = (text: string): string =>
  text.replace(/[{}]/g, (char) => (char === '{' ? '&#123;' : '&#125;'));

/** a code block as escaped HTML */
export function sourceHtml(code: string, lang: string): string {
  const cls = escape(`language-${lang}`);
  const text = escapeBraces(escape(code));
  return `<pre class="${cls}"><code class="${cls}">${text}</code></pre>\n`;
}

/** minimal hast → HTML; with `raw`, text inside a `div` is the inline SVG and stays unescaped */
export function toHtml(node: HastElement | HastText, raw = false, parent = ''): string {
  if (node.type === 'text') {
    return (raw && parent === 'div') || parent === 'script' ? node.value : escape(node.value);
  }
  const attrs = Object.entries(node.properties)
    .filter(([, value]) => value !== undefined && value !== false)
    .map(
      ([key, value]) =>
        ` ${ATTR[key] ?? key}${value === '' || value === true ? '' : `="${escape(Array.isArray(value) ? value.join(' ') : String(value))}"`}`,
    )
    .join('');
  if (VOID.has(node.tagName)) {
    return `<${node.tagName}${attrs} />`;
  } // self-closed: valid HTML and JSX (MDX)
  const inner = node.children.map((child) => toHtml(child, raw, node.tagName)).join('');
  return `<${node.tagName}${attrs}>${inner}</${node.tagName}>`;
}

/**
 * A fence's info string split into its language and the meta after it.
 * VitePress' `:line-numbers` / `:no-line-numbers` suffix on the language
 * goes to `suffix`.
 */
export function fenceInfo(info: string): { lang: string; meta: string; suffix: string } {
  const [word, ...flags] = info.trim().split(/\s+/);
  const suffix = /:(?:no-)?line-numbers(?:=\d*)?$/.exec(word)?.[0] ?? '';
  return { lang: suffix ? word.slice(0, -suffix.length) : word, meta: flags.join(' '), suffix };
}

const NO_RENDER = /(^|\s)no-render(?=\s|$)/;

/**
 * A fence `wantsRender` declined, as the site's highlighter gets it: a yuhwa
 * fence takes the language `sourceLang` (default `text`, which every
 * highlighter knows) and loses `no-render`. `undefined` for any other fence.
 */
export function sourceFence(
  lang: string | null | undefined,
  meta: string | null | undefined,
  opts: Pick<YuhwaDocsOptions, 'languages' | 'sourceLang'> = {},
): { lang: string; meta: string | null } | undefined {
  if (!lang || !(opts.languages ?? MD_LANGUAGES).includes(lang)) {
    return undefined;
  }
  return { lang: opts.sourceLang ?? 'text', meta: (meta ?? '').replace(NO_RENDER, '').trim() || null };
}

/** a fence's info string from its language and meta */
export const fenceLine = (lang: string, meta: string | null): string => (meta ? `${lang} ${meta}` : lang);

let warnedVue = false;
/**
 * Vue-based sites (VitePress, VuePress, Slidev) compile the page as a Vue
 * template: an inline SVG loses its `<style>` and `{{ }}` in its text turns
 * into an expression. `output: 'svg'` falls back to `img` there, with a warning.
 */
export function forVue(opts: YuhwaDocsOptions): YuhwaDocsOptions {
  if (opts.output !== 'svg') {
    return opts;
  }
  if (!warnedVue) {
    warnedVue = true;
    console.warn("yuhwa: output 'svg' does not work on Vue-based sites (VitePress, VuePress, Slidev); using 'img'");
  }
  return { ...opts, output: 'img' };
}

/** `yuhwa no-render` (or any flag list) on a fence: leave it as a code block */
export function wantsRender(
  lang: string | null | undefined,
  meta: string | null | undefined,
  languages: string[] = MD_LANGUAGES,
): boolean {
  return !!lang && languages.includes(lang) && !NO_RENDER.test(meta ?? '');
}
