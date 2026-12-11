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

export interface YuhwaDocsOptions extends Omit<Options, 'file'>, ViewOptions {
  /**
   * Kit files every block shares (themes, classes, variables, settings).
   * By default the `yuhwa.kit.yu` nearest to the page, as the CLI finds it;
   * `false` uses none.
   */
  kit?: Options['kit'];
  /**
   * What the page gets (default `img`):
   * - `img`: the SVG as an `<img>`
   * - `svg`: the SVG inline (markdown-it only; keeps diagram text selectable
   *   and links clickable). Not for Vue-based sites
   * - `png`: a PNG drawn at build time, as an `<img>`. Needs the optional
   *   `@resvg/resvg-js` package; `png` sets its scale and fonts
   * - `canvas`: a `<canvas>` drawn in the browser with the page's web fonts.
   *   The page gets the SVG `<img>`, and `yuhwa/canvas` swaps it for the
   *   canvas (Astro and VuePress load it for you)
   */
  output?: Output;
  /**
   * `true` (default): two images, one per color scheme, for a theme with a
   * dark side or no theme (paper and midnight). `false`: one image that
   * follows dark mode by itself.
   */
  darkTheme?: boolean;
  /**
   * How the dark image is picked:
   * - `class` (default): `yuhwa/style.css` shows the one matching the
   *   site's color toggle (`.dark`, `[data-theme="dark"]` ...)
   * - `media`: a `<picture>` that follows the OS setting; needs no CSS.
   *   Only with `output: 'img'` or `'png'`: inline SVGs fall back to `class`
   */
  darkMode?: 'class' | 'media';
  /**
   * Pan and zoom every diagram in a small viewer: drag, Ctrl/⌘ + wheel,
   * pinch, buttons and full screen (default `false`). A number (pixels) or
   * CSS length sets the viewer's height; by default the diagram's own. A
   * fence turns it on or off for one block with `zoom`, `zoom=480` or
   * `no-zoom`. Load `yuhwa/zoom` once in the site's client code (Astro and
   * VuePress do that for you), or set `inlineScript`.
   */
  zoom?: boolean | number | string;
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

const where = (at: BlockInfo) =>
  `${at.file ?? 'markdown'}${at.line ? `:${at.line}` : ''}${at.diagram ? ` (${at.diagram})` : ''}`;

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
  const hast = el('figure', { className: ['yuhwa'], dataYuhwa: '' }, [
    el('pre', { className: ['yuhwa-error'] }, [{ type: 'text', value: message }]),
  ]);
  return { hast, html: toHtml(hast, false), result: render('') };
}

/** `file="path"` (or `file='path'`, `file=path`) in a fence's meta */
export function fenceFile(meta: string | null | undefined): string | undefined {
  const match = /(?:^|\s)file=(?:"([^"]*)"|'([^']*)'|(\S+))/.exec(meta ?? '');
  return match ? (match[1] ?? match[2] ?? match[3]) : undefined;
}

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
export const zoomTag = (): HastElement => el('script', {}, [{ type: 'text', value: zoomScript }]);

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
  const errors = light.diagnostics.filter((diagnostic) => diagnostic.severity === 'error');
  if (errors.length && strict) {
    throw new Error(errorMessage(errors, at));
  }

  const alt = light.diagram.settings.title ?? 'diagram';

  const children: HastElement['children'] = [];
  const asPng = output === 'png';
  // a PNG is drawn at `scale` times its size; width keeps it at the diagram's size
  const src = (svg: string) => (asPng ? `data:image/png;base64,${base64(svgToPng(svg, png))}` : svgDataUri(svg));
  const img = (svg: string, className: string[]) =>
    el('img', {
      src: src(svg),
      alt,
      width: asPng ? svgSize(svg).width : undefined,
      className,
      loading: 'lazy',
      decoding: 'async',
    });
  const inline = (svg: string, className: string[]) => el('div', { className }, [{ type: 'text', value: svg }]);
  const one = output === 'svg' ? inline : img;
  if (!dark) {
    children.push(one(light.svg, ['yuhwa-svg']));
  } else if (darkMode === 'media' && (output === 'img' || asPng)) {
    children.push(
      el('picture', {}, [
        el('source', { media: '(prefers-color-scheme: dark)', srcSet: src(dark.svg) }),
        img(light.svg, ['yuhwa-svg']),
      ]),
    );
  } else {
    children.push(one(light.svg, ['yuhwa-svg', 'yuhwa-light']), one(dark.svg, ['yuhwa-svg', 'yuhwa-dark']));
  }
  // the viewer goes around the diagram only, not the error list
  if (zoom) {
    children.splice(0, children.length, el('div', { className: ['yuhwa-view'] }, [...children]));
  }
  if (errors.length) {
    children.push(el('pre', { className: ['yuhwa-error'] }, [{ type: 'text', value: errorMessage(errors, at) }]));
  }

  const height = zoom ? (zoomHeight(zoom) ?? '') : undefined;
  const hast = el(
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

/** a fence's info string split into its language and the meta after it */
export function fenceInfo(info: string): { lang: string; meta: string } {
  const [lang, ...flags] = info.trim().split(/\s+/);
  return { lang, meta: flags.join(' ') };
}

/** `yuhwa no-render` (or any flag list) on a fence: leave it as a code block */
export function wantsRender(
  lang: string | null | undefined,
  meta: string | null | undefined,
  languages: string[] = MD_LANGUAGES,
): boolean {
  return !!lang && languages.includes(lang) && !/(^|\s)no-render(\s|$)/.test(meta ?? '');
}
