/**
 * Shared core of the docs integrations (markdown-it, remark, Astro, VuePress):
 * renders one yuhwa source to a `<figure class="yuhwa">` as a hast tree, so
 * remark/MDX pipelines can use it directly and markdown-it gets it as HTML.
 *
 * Diagrams go in as `<img src="data:image/svg+xml,...">` by default: Vue-based
 * sites strip the SVG's `<style>`, MDX cannot take raw HTML, and diagram text
 * stays out of the site search index.
 */
import { render, getScheme, type Options, type Result } from '../index.ts';
import { themeFilePath } from '../core/path.ts';
import type { Diagnostic } from '../core/types.ts';
import { zoomScript } from './zoom-script.ts';
import { zoomHeight } from '../zoom.ts';
import { table } from '../core/guard.ts';
import { base64, svgSize } from '../raster.ts';
import { svgDataUri } from '../svg-uri.ts';
import { svgToPng, type PngOptions } from './png.ts';
import { MD_LANGUAGES } from '../markdown.ts';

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
   * - `media`: a `<picture>` that follows the OS setting; needs no CSS.
   *   Only with `output: 'img'`: inline SVGs fall back to `class`
   */
  darkMode?: 'class' | 'media';
  /**
   * What the page gets:
   * - `img` (default): the SVG as an `<img>`
   * - `svg`: the SVG inline (markdown-it only; keeps diagram text selectable
   *   and links clickable). Not for Vue-based sites
   * - `png`: a PNG drawn at build time, as an `<img>`. Needs the optional
   *   `@resvg/resvg-js` package; `png` sets its scale and fonts
   * - `canvas`: a `<canvas>` drawn in the browser with the page's web fonts.
   *   The page gets the SVG `<img>`, and `yuhwa/canvas` swaps it for the
   *   canvas (Astro and VuePress load it for you)
   */
  output?: 'img' | 'svg' | 'png' | 'canvas';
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
  /**
   * Pan and zoom every diagram in a small viewer: drag, Ctrl/⌘ + wheel,
   * pinch, buttons and full screen (default `false`). A fence turns it on or
   * off for one block with `zoom`, `zoom=480` or `no-zoom`.
   * - `true`: marks the figures; load `yuhwa/zoom` once in the site's client
   *   code (Astro and VuePress do that for you)
   * - `'inline'`: also adds the script inline, once per page; for plain HTML
   *   output, not for MDX or Vue-based sites
   */
  zoom?: boolean | 'inline';
  /**
   * Height of the zoom viewer, a CSS length or a number of pixels. Unset: the
   * diagram's own height. `zoom=480` on a fence sets it for one block.
   */
  zoomHeight?: string | number;
}

export interface HastText {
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
  return `yuhwa block at ${where(at)}:\n${errors.map((d) => `  line ${d.line}: ${d.message}`).join('\n')}`;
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
  const m = /(?:^|\s)file=(?:"([^"]*)"|'([^']*)'|(\S+))/.exec(meta ?? '');
  return m ? (m[1] ?? m[2] ?? m[3]) : undefined;
}

/**
 * `zoom`, `zoom=<height>` and `no-zoom` in a fence's meta, over the options.
 * A `zoom` flag keeps `zoom: 'inline'` when that is set.
 */
export function fenceZoom(
  meta: string | null | undefined,
  opts: YuhwaDocsOptions = {},
): Pick<YuhwaDocsOptions, 'zoom' | 'zoomHeight'> {
  const m = /(?:^|\s)(no-zoom|zoom(?:=(?:"([^"]*)"|'([^']*)'|(\S+)))?)(?=\s|$)/.exec(meta ?? '');
  if (!m) {
    return { zoom: opts.zoom, zoomHeight: opts.zoomHeight };
  }
  if (m[1] === 'no-zoom') {
    return { zoom: false };
  }
  return { zoom: opts.zoom || true, zoomHeight: m[2] ?? m[3] ?? m[4] ?? opts.zoomHeight };
}

/**
 * `output=img`, `output=png` or `output=canvas` in a fence's meta, over the
 * options. A fence cannot pick `svg`: MDX and Vue-based sites cannot take it.
 */
export function fenceOutput(meta: string | null | undefined, opts: YuhwaDocsOptions = {}): YuhwaDocsOptions['output'] {
  return (/(?:^|\s)output=(img|png|canvas)(?=\s|$)/.exec(meta ?? '')?.[1] as YuhwaDocsOptions['output']) ?? opts.output;
}

/** the pan and zoom script as an inline `<script>`, once per page */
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

export function renderFigure(source: string, opts: YuhwaDocsOptions = {}, at: BlockInfo = {}): Figure {
  const {
    theme,
    darkTheme = 'midnight',
    darkMode = 'class',
    output = 'img',
    png,
    strict = true,
    languages: _,
    root: __,
    zoom,
    zoomHeight: zoomHeightOpt,
    ...rest
  } = opts;
  const base: Options = { ...rest, file: at.diagram ?? at.file };
  // two images: each draws one side of a light/dark pair; one image adapts by itself
  const light = render(source, { ...base, theme, scheme: darkTheme ? 'light' : undefined });
  const errors = light.diagnostics.filter((d) => d.severity === 'error');
  if (errors.length && strict) {
    throw new Error(errorMessage(errors, at));
  }

  const alt = light.diagram.settings.title ?? 'diagram';
  // a theme that is a light/dark pair draws its dark side; a block with its own
  // plain theme looks the same in both colour schemes
  const named = theme && !themeFilePath(theme) ? theme : light.diagram.settings.theme;
  const pair = getScheme(named, light.diagram.themes);
  const dark = !darkTheme
    ? undefined
    : pair
      ? render(source, { ...base, theme, scheme: 'dark' })
      : !('theme' in light.diagram.settings)
        ? render(source, { ...base, theme: darkTheme })
        : undefined;

  const children: HastElement['children'] = [];
  const asPng = output === 'png';
  // a PNG is drawn at `scale` times its size; width keeps it at the diagram's size
  const src = (svg: string) => (asPng ? `data:image/png;base64,${base64(svgToPng(svg, png))}` : svgDataUri(svg));
  const img = (svg: string, cls: string[]) =>
    el('img', {
      src: src(svg),
      alt,
      width: asPng ? svgSize(svg).width : undefined,
      className: cls,
      loading: 'lazy',
      decoding: 'async',
    });
  const inline = (svg: string, cls: string[]) => el('div', { className: cls }, [{ type: 'text', value: svg }]);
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

  const height = zoom ? (zoomHeight(String(zoomHeightOpt ?? '')) ?? '') : undefined;
  const hast = el(
    'figure',
    { className: ['yuhwa'], dataYuhwa: '', dataZoom: height, dataRender: output === 'canvas' ? 'canvas' : undefined },
    children,
  );
  return { hast, html: toHtml(hast, output === 'svg'), result: light };
}

const ATTR: Record<string, string> = table({
  className: 'class',
  srcSet: 'srcset',
  dataYuhwa: 'data-yuhwa',
  dataZoom: 'data-zoom',
  dataRender: 'data-render',
});
const escape = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const VOID = new Set(['img', 'source']);

/** minimal hast → HTML; with `raw`, text inside a `div` is the inline SVG and stays unescaped */
export function toHtml(node: HastElement | HastText, raw = false, parent = ''): string {
  if (node.type === 'text') {
    return (raw && parent === 'div') || parent === 'script' ? node.value : escape(node.value);
  }
  const attrs = Object.entries(node.properties)
    .filter(([, v]) => v !== undefined && v !== false)
    .map(
      ([k, v]) =>
        ` ${ATTR[k] ?? k}${v === '' || v === true ? '' : `="${escape(Array.isArray(v) ? v.join(' ') : String(v))}"`}`,
    )
    .join('');
  if (VOID.has(node.tagName)) {
    return `<${node.tagName}${attrs} />`;
  } // self-closed: valid HTML and JSX (MDX)
  const inner = node.children.map((c) => toHtml(c, raw, node.tagName)).join('');
  return `<${node.tagName}${attrs}>${inner}</${node.tagName}>`;
}

/** `yuhwa no-render` (or any flag list) on a fence: leave it as a code block */
export function wantsRender(
  lang: string | null | undefined,
  meta: string | null | undefined,
  languages: string[] = MD_LANGUAGES,
): boolean {
  return !!lang && languages.includes(lang) && !/(^|\s)no-render(\s|$)/.test(meta ?? '');
}
