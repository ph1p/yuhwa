/**
 * Drop-in browser runtime: <script src="yuhwa.js"></script>
 * Renders every `pre > code.language-yuhwa` (or `.lang-yuhwa`, `.language-yu`,
 * `.lang-yu`), `pre.yuhwa` and
 * `div.yuhwa` element on the page, and defines the <yuhwa-diagram>
 * custom element:
 *
 *   <yuhwa-diagram theme="midnight">a -> b -> c</yuhwa-diagram>
 *   <yuhwa-diagram src="docs/arch.yu"></yuhwa-diagram>
 *   <yuhwa-diagram src="big.yu" zoom="480px"></yuhwa-diagram>   // pan and zoom
 *   <yuhwa-diagram output="canvas">a -> b</yuhwa-diagram>   // or img, png; default svg
 *   el.source = 'a -> b'   // re-renders
 */
import { render as renderCore, hasDarkSide, type Options, type Result, type ViewOptions } from './index.ts';
import { canvasMeasure } from './core/measure.ts';
import { fetchImports as loadImports } from './files.ts';
import { zoomable, zoomHeight, type ZoomOptions } from './zoom.ts';
import { svgToCanvas, swapForRaster, loadFonts, svgFamilies, type RasterOptions } from './raster.ts';
import { unquote } from './core/lex.ts';
import { svgDataUri } from './svg-uri.ts';
import { MD_LANGUAGES } from './markdown.ts';

// everything from the core API; `render` below adds browser defaults (canvas text
// measuring, auto dark theme). The IIFE build exposes this module as `Yuhwa`.
export * from './index.ts';
export { zoomable, zoomHeight, type ZoomOptions, type Zoomer } from './zoom.ts';

const SELECTOR = [
  ...MD_LANGUAGES.flatMap((lang) => [`pre > code.language-${lang}`, `pre > code.lang-${lang}`]),
  'pre.yuhwa',
  'div.yuhwa:not([data-rendered])',
].join(', ');

function prefersDark() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
}

/**
 * `render` with the browser's text measuring. The reader's color scheme picks
 * the side of a theme with a dark side, unless `darkTheme` is `false`: then
 * the SVG follows it by itself.
 */
export function render(source: string, opts: Options & Pick<ViewOptions, 'darkTheme'> = {}): Result {
  const { darkTheme, ...rest } = opts;
  return renderCore(source, {
    measureFor: (text) => canvasMeasure(text.font),
    scheme: darkTheme === false ? undefined : prefersDark() ? 'dark' : 'light',
    ...rest,
  });
}

/** `render`, then draw the diagram into a canvas. */
export async function renderCanvas(
  source: string,
  opts: Options & RasterOptions = {},
): Promise<Result & { canvas: HTMLCanvasElement }> {
  let result = render(source, opts);
  // web fonts load on first use: measure again once they are in
  if (await loadFonts(result.svg)) {
    result = render(source, opts);
  }
  return { ...result, canvas: await svgToCanvas(result.svg, opts) };
}

/** kit files by path: every diagram on a page that names one kit fetches it once */
const KITS = new Map<string, Promise<{ text: string; files: Record<string, string> }>>();

function sharedKit(
  attr: string,
  path: string,
  load: (attr: string, path: string) => Promise<{ text: string; files: Record<string, string> }>,
) {
  let kit = KITS.get(path);
  if (!kit) {
    kit = load(attr, path);
    // a failed fetch is tried again by the next diagram
    kit.catch(() => KITS.delete(path));
    KITS.set(path, kit);
  }
  return kit;
}

/**
 * Fetches every file that `source` imports, and what those import, so
 * `render` can resolve them synchronously. Paths join against `file` (a URL
 * path such as `/docs/arch.yu`); a file that fails to load is left out and
 * shows up as a diagnostic on its import line.
 */
export function fetchImports(
  source: string,
  file: string,
  load: (path: string) => Promise<string> = fetchText,
): Promise<Record<string, string>> {
  return loadImports(source, file, load);
}

const fetchText = (url: string) =>
  fetch(url).then((response) =>
    response.ok ? response.text() : Promise.reject(new Error(`${url}: HTTP ${response.status}`)),
  );

function fit(el: HTMLElement | SVGSVGElement | null | undefined) {
  if (!el) {
    return;
  }
  el.removeAttribute('height');
  el.style.maxWidth = '100%';
  el.style.height = 'auto';
  el.style.display = 'block';
}

/** diagrams to redraw when one of their web fonts loads: the families each names, and its redraw */
const waiting = new Map<Element, { families: Set<string>; redraw: () => void }>();
let listening = false;

/**
 * Redraws `node` once a web font it names (in `svg`) finishes loading, so
 * boxes fit the real text. Text is measured when the diagram renders, and a
 * font still loading is measured with its fallback. One `loadingdone`
 * listener serves every diagram; a node that left the page drops out.
 */
function redrawOnFonts(node: Element, families: Set<string>, redraw: () => void) {
  const fonts = typeof document === 'undefined' ? undefined : document.fonts;
  if (!fonts) {
    return;
  }
  waiting.set(node, { families, redraw });
  if (listening) {
    return;
  }
  listening = true;
  fonts.addEventListener('loadingdone', (event) => {
    const loaded = new Set((event as FontFaceSetLoadEvent).fontfaces.map((face) => unquote(face.family).toLowerCase()));
    for (const [el, { families, redraw }] of waiting) {
      if (!el.isConnected) {
        waiting.delete(el);
      } else if ([...families].some((family) => loaded.has(family))) {
        redraw();
      }
    }
  });
}

/**
 * Puts the SVG into `host`. `output="img"` shows it as an `<img>`; `"png"` or
 * `"canvas"` draws it and swaps the drawing in for the SVG, unless `current()`
 * says a newer draw came.
 * Without `families` it skips looking for web fonts: the draw before named the same.
 */
function show(
  host: HTMLElement,
  svg: string,
  output: string | undefined,
  label: string,
  current: () => boolean,
  families?: Set<string>,
) {
  // the PNG of the draw before
  host.querySelectorAll<HTMLImageElement>('img[src^="blob:"]').forEach((img) => URL.revokeObjectURL(img.src));
  // start loading the web fonts the diagram names; `redrawOnFonts` redraws once they are in
  const fonts = families ? loadFonts(svg, families) : Promise.resolve(false);
  if (output === 'img') {
    const img = new Image();
    img.src = svgDataUri(svg);
    img.alt = label;
    host.replaceChildren(img);
    return fit(img);
  }
  host.innerHTML = svg;
  const node = host.querySelector('svg');
  fit(node);
  if (!node || (output !== 'png' && output !== 'canvas')) {
    return;
  }
  // fonts still loading: the redraw draws then
  void fonts
    .then((changed) => (changed ? undefined : swapForRaster(node, svg, output, label, current)))
    // the SVG stays
    .then(fit, (error: Error) => console.warn(`yuhwa: ${output} drawing failed: ${error.message}`));
}

/** per element, the number of its latest draw: an older draw's PNG swap is dropped */
const draws = new WeakMap<Element, number>();

interface Paint {
  /** `svg` (default), `img`, `png` or `canvas` */
  output?: string;
  /** accessible name of a PNG or canvas drawing; default the `title:` setting */
  label?: string;
  /** pan and zoom with these options */
  zoom?: ZoomOptions;
  /** draws again, once a web font the diagram names has loaded */
  redraw: () => void;
  /** the font families the SVG names, when the caller has them; false: the draw before named the same, so skip looking for them */
  fonts?: Set<string> | false;
  /** false once the owner is gone: a pending swap is then dropped too */
  live?: () => boolean;
}

/** Shows `result` in `el` in place of the draw before: the SVG or its drawing, the zoom viewer and the font redraw. */
function paintInto(el: HTMLElement, result: Result, paint: Paint) {
  (el as any).yuhwaZoom?.destroy();
  const draw = (draws.get(el) ?? 0) + 1;
  draws.set(el, draw);
  const families = paint.fonts === false ? undefined : (paint.fonts ?? svgFamilies(result.svg));
  const current = () => draws.get(el) === draw && (paint.live?.() ?? true);
  show(el, result.svg, paint.output, paint.label ?? result.diagram.settings.title ?? 'diagram', current, families);
  if (paint.zoom) {
    zoomable(el, paint.zoom);
  }
  if (families) {
    redrawOnFonts(el, families, paint.redraw);
  }
}

/**
 * Renders every yuhwa block in `root`: `opts` for all of them, and per block
 * `data-theme`, `data-output` and `data-zoom` (optionally a height) over them.
 */
export function run(root: ParentNode = document, opts: MountOptions = {}): void {
  root.querySelectorAll<HTMLElement>(SELECTOR).forEach((el) => {
    const host = el.tagName === 'CODE' ? (el.parentElement as HTMLElement) : el;
    const source = el.textContent ?? '';
    const out = document.createElement('div');
    out.className = 'yuhwa';
    out.dataset.rendered = 'true';
    out.dataset.source = source;
    const paint = () => {
      const { renderOpts, output, zoom } = splitOptions(opts, (name) => host.dataset[name]);
      const result = render(source, renderOpts);
      paintInto(out, result, { output, zoom, redraw: paint });
      return result;
    };
    host.replaceWith(out);
    try {
      const result = paint();
      for (const diagnostic of result.diagnostics) {
        console.warn(`yuhwa:${diagnostic.line}: ${diagnostic.message}`);
      }
    } catch (error) {
      out.textContent = `yuhwa error: ${(error as Error).message}`;
      out.style.color = 'crimson';
    }
  });
}

/**
 * Splits mount options into the render options and the paint options, with a
 * block's own `theme`, `output` and `zoom` (its attributes or `data-*`) over them.
 */
function splitOptions(
  opts: MountOptions,
  own: (name: 'theme' | 'output' | 'zoom') => string | null | undefined = () => undefined,
) {
  const { output, zoom, ...renderOpts } = opts;
  return {
    renderOpts: { ...renderOpts, theme: own('theme') ?? renderOpts.theme },
    output: own('output') ?? output,
    zoom: zoomOptions(own('zoom') ?? zoom),
  };
}

/** the viewer for a `zoom` option: on, a height, or the viewer's own options */
function zoomOptions(zoom: MountOptions['zoom']): ZoomOptions | undefined {
  if (zoom === undefined || zoom === false) {
    return undefined;
  }
  return typeof zoom === 'object' ? zoom : { height: zoomHeight(zoom) };
}

/** what `mount`, `run` and `<yuhwa-diagram>` take: the diagram options and the view options */
export interface MountOptions extends Options, Omit<ViewOptions, 'zoom'> {
  /** pan and zoom; a number (pixels) or CSS length sets the height, an object sets the viewer's options */
  zoom?: ViewOptions['zoom'] | ZoomOptions;
}

export interface Mounted {
  /** the latest render: diagnostics, layout, the SVG */
  readonly result: Result;
  /** re-renders with new source, and options merged over the ones given before */
  update(source: string, opts?: MountOptions): Result;
  /** empties the element and stops following fonts and the color scheme */
  destroy(): void;
}

/**
 * Renders `source` into `el` and keeps it there: `update` re-renders in place,
 * for live previews and editors. With no theme set, or a pair, the diagram
 * follows the reader's light or dark mode as it changes. Never throws on bad
 * source: the diagnostics are on `result`.
 */
export function mount(el: HTMLElement, source: string, opts: MountOptions = {}): Mounted {
  let src = source;
  let options = opts;
  let result!: Result;
  let alive = true;
  const scheme = typeof matchMedia === 'undefined' ? undefined : matchMedia('(prefers-color-scheme: dark)');
  let following = false;
  // the light/dark listener, on while the theme is unset or a pair
  const follow = (on: boolean) => {
    if (scheme && on !== following) {
      following = on;
      scheme[on ? 'addEventListener' : 'removeEventListener']('change', paint);
    }
  };
  // the font families of the draw before: web fonts are looked for again only when they change,
  // so a per-node or inline `font:` added on an update still loads
  let fonts: string | undefined;
  const paint = (): Result => {
    if (!alive) {
      return result;
    }
    const { renderOpts, output, zoom } = splitOptions(options);
    result = render(src, renderOpts);
    const families = svgFamilies(result.svg);
    const key = [...families].sort().join('|');
    const scan = key !== fonts;
    fonts = key;
    paintInto(el, result, {
      output,
      zoom,
      redraw: paint,
      fonts: scan && families,
      live: () => alive,
    });
    // with `darkTheme: false` the SVG follows the scheme by itself
    follow(
      renderOpts.darkTheme !== false && hasDarkSide(renderOpts.theme, result.diagram.themes, result.diagram.settings),
    );
    return result;
  };
  paint();
  return {
    get result() {
      return result;
    },
    update(next, more) {
      src = next;
      if (more) {
        options = { ...options, ...more };
      }
      return paint();
    },
    destroy() {
      alive = false;
      follow(false);
      waiting.delete(el);
      (el as any).yuhwaZoom?.destroy();
      el.querySelectorAll<HTMLImageElement>('img[src^="blob:"]').forEach((img) => URL.revokeObjectURL(img.src));
      el.replaceChildren();
    },
  };
}

/**
 * what `<yuhwa-diagram>` takes from JavaScript through its `options` property;
 * the element's attributes win, and `src` and `kit` fetch the files
 */
export type ElementOptions = Omit<MountOptions, 'resolve' | 'file' | 'kit'>;

const Base = (typeof HTMLElement === 'undefined' ? class {} : HTMLElement) as typeof HTMLElement;

/**
 * <yuhwa-diagram [theme] [src] [kit] [output] [zoom[=height]] [wheel]>source</yuhwa-diagram>;
 * fires `yuhwa:render` with the diagnostics. `zoom` makes it a pan and zoom
 * viewer, `wheel` lets the plain mouse wheel zoom it. The `options`
 * property takes the options of `mount` from JavaScript; attributes win.
 */
export class YuhwaDiagram extends Base {
  static observedAttributes: string[] = ['theme', 'src', 'kit', 'output', 'zoom', 'wheel'];
  #source: string | null = null;
  #fetched: string | null = null;
  #request = 0;
  #file: string | undefined;
  #files: Record<string, string> = {};
  #kit: string | undefined;
  #options: ElementOptions = {};

  /** the options of `mount`: theme, variables, settings, classes, themes, output, zoom ... */
  get options(): ElementOptions {
    return this.#options;
  }
  set options(value: ElementOptions) {
    this.#options = value;
    this.#draw();
  }

  get source(): string {
    return this.#source ?? '';
  }
  set source(value: string) {
    this.#request++;
    this.#source = value;
    this.#draw();
  }

  connectedCallback(): void {
    // upgraded while the parser is still inside the element: children not there yet
    if (document.readyState === 'loading' && !this.textContent?.trim() && !this.hasAttribute('src')) {
      return void document.addEventListener('DOMContentLoaded', () => this.connectedCallback(), { once: true });
    }
    if (this.#source === null && !this.hasAttribute('src')) {
      this.#source = this.textContent ?? '';
    }
    this.#update();
  }
  attributeChangedCallback(): void {
    if (this.isConnected) {
      this.#update();
    }
  }

  #update() {
    const src = this.getAttribute('src');
    const kit = this.getAttribute('kit');
    const fetching = `${src}\n${kit}`;
    if (fetching === this.#fetched) {
      return this.#draw();
    }
    const request = ++this.#request;
    this.#fetched = fetching;
    if (!src && !kit) {
      this.#files = {};
      this.#kit = undefined;
      return this.#draw();
    }
    // same origin: work with the path so `import "../x"` stays on this site
    const pathOf = (attr: string) => {
      const url = new URL(attr, location.href);
      return url.origin === location.origin ? url.pathname : url.href;
    };
    const file = src ? pathOf(src) : this.#file;
    const kitFile = kit ? pathOf(kit) : undefined;
    // the kit file and what it imports, like the source and its imports
    const withImports = async (attr: string, path: string) => {
      const text = await fetchText(new URL(attr, location.href).href);
      return { text, files: { [path]: text, ...(await fetchImports(text, path)) } };
    };
    Promise.all([
      src && file ? withImports(src, file) : undefined,
      kit && kitFile ? sharedKit(kit, kitFile, withImports) : undefined,
    ])
      .then(([own, shared]) => {
        if (request !== this.#request) {
          return;
        }
        this.#files = { ...shared?.files, ...own?.files };
        this.#file = file;
        this.#kit = kitFile;
        if (own) {
          this.source = own.text;
        } else {
          this.#draw();
        }
      })
      .catch((error: Error) => {
        if (request === this.#request) {
          this.#fail(error.message);
        }
      });
  }

  #draw() {
    if (this.#source === null) {
      return;
    }
    try {
      const files = this.#files;
      const { renderOpts, output, zoom } = splitOptions(this.#options, (name) => this.getAttribute(name));
      const result = render(this.#source, {
        ...renderOpts,
        file: this.#file,
        kit: this.#kit,
        resolve: (path) => files[path],
      });
      paintInto(this, result, {
        output,
        label: this.getAttribute('aria-label') ?? undefined,
        zoom: zoom && this.hasAttribute('wheel') ? { ...zoom, wheel: true } : zoom,
        redraw: () => this.#draw(),
      });
      // the viewer's buttons cannot live inside role=img
      this.setAttribute('role', zoom ? 'group' : 'img');
      // label from `title:` unless the page set its own
      if (!this.hasAttribute('aria-label') || this.dataset.autoLabel) {
        const title = result.diagram.settings.title;
        if (title) {
          (this.setAttribute('aria-label', title), (this.dataset.autoLabel = '1'));
        } else if (this.dataset.autoLabel) {
          (this.removeAttribute('aria-label'), delete this.dataset.autoLabel);
        }
      }
      for (const diagnostic of result.diagnostics) {
        console.warn(`yuhwa:${diagnostic.line}: ${diagnostic.message}`);
      }
      this.dispatchEvent(
        new CustomEvent('yuhwa:render', { detail: { diagnostics: result.diagnostics, format: result.format } }),
      );
    } catch (error) {
      this.#fail((error as Error).message);
    }
  }

  #fail(message: string) {
    this.textContent = `yuhwa error: ${message}`;
    this.style.color = 'crimson';
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('yuhwa-diagram')) {
  customElements.define('yuhwa-diagram', YuhwaDiagram);
}

if (typeof document !== 'undefined') {
  const script = document.currentScript as HTMLScriptElement | null;
  if (!script?.hasAttribute('data-manual')) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => run());
    } else {
      run();
    }
  }
}
