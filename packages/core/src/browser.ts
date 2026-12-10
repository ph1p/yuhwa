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
 *   <yuhwa-diagram render="canvas">a -> b</yuhwa-diagram>   // or png; default svg
 *   el.source = 'a -> b'   // re-renders
 */
import { render as renderCore, hasDarkSide, joinPath, isYuhwaPath, type Options, type Result } from './index.ts';
import { canvasMeasure } from './core/measure.ts';
import { themeFilePath } from './core/path.ts';
import { zoomable, zoomHeight, type ZoomOptions } from './zoom.ts';
import { svgToCanvas, swapForRaster, loadFonts, svgFamilies, type RasterOptions } from './raster.ts';
import { unquote } from './core/lex.ts';
import { MD_LANGUAGES } from './markdown.ts';

// everything from the core API; `render` below adds browser defaults (canvas text
// measuring, auto dark theme). The IIFE build exposes this module as `Yuhwa`.
export * from './index.ts';
export { zoomable, zoomHeight, type ZoomOptions, type Zoomer } from './zoom.ts';

const SELECTOR = [
  ...MD_LANGUAGES.flatMap((l) => [`pre > code.language-${l}`, `pre > code.lang-${l}`]),
  'pre.yuhwa',
  'div.yuhwa:not([data-rendered])',
].join(', ');

function prefersDark(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
}

export function render(source: string, opts: Options = {}): Result {
  return renderCore(source, {
    measureFor: (t) => canvasMeasure(t.font),
    scheme: prefersDark() ? 'dark' : 'light',
    ...opts,
  });
}

/** `render`, then draw the diagram into a canvas. */
export async function renderCanvas(
  source: string,
  opts: Options & RasterOptions = {},
): Promise<Result & { canvas: HTMLCanvasElement }> {
  let r = render(source, opts);
  // web fonts load on first use: measure again once they are in
  if (await loadFonts(r.svg)) {
    r = render(source, opts);
  }
  return { ...r, canvas: await svgToCanvas(r.svg, opts) };
}

// `import "x"` and `import { a, b } from "x"`
const IMPORT_RE = /^\s*import\s+(?:\{[^}]*\}\s*from\s+)?"([^"]+)"/gm;
/** `theme: ./brand.yu`: a theme file is read like an import */
const THEME_FILE_RE = /^\s*(?:export\s+)?theme\s*:\s*"?(\.{0,2}\/[^"\s[]+)"?/gim;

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
export async function fetchImports(
  source: string,
  file: string,
  load: (path: string) => Promise<string> = fetchText,
): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  const queue: [string, string][] = [[source, file]];
  while (queue.length) {
    const [text, from] = queue.shift()!;
    const named = [...text.matchAll(THEME_FILE_RE)].map((m) => themeFilePath(m[1]) ?? m[1]);
    const paths = [...[...text.matchAll(IMPORT_RE)].map((m) => m[1]), ...named]
      .map((rel) => joinPath(from, rel))
      .filter((p) => isYuhwaPath(p) && !(p in files));
    await Promise.all(
      paths.map(async (p) => {
        files[p] = '';
        try {
          files[p] = await load(p);
          queue.push([files[p], p]);
        } catch {
          delete files[p];
        }
      }),
    );
  }
  return files;
}

const fetchText = (url: string) =>
  fetch(url).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${url}: HTTP ${r.status}`))));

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
function redrawOnFonts(node: Element, families: Set<string>, redraw: () => void): void {
  const fonts = typeof document === 'undefined' ? undefined : document.fonts;
  if (!fonts) {
    return;
  }
  waiting.set(node, { families, redraw });
  if (listening) {
    return;
  }
  listening = true;
  fonts.addEventListener('loadingdone', (e) => {
    const loaded = new Set((e as FontFaceSetLoadEvent).fontfaces.map((f) => unquote(f.family).toLowerCase()));
    for (const [el, { families, redraw }] of waiting) {
      if (!el.isConnected) {
        waiting.delete(el);
      } else if ([...families].some((f) => loaded.has(f))) {
        redraw();
      }
    }
  });
}

/**
 * Puts the SVG into `host`. `render="png"` or `"canvas"` then draws it and
 * swaps the drawing in for the SVG, unless `current()` says a newer draw came.
 * Without `families` it skips looking for web fonts: the draw before named the same.
 */
function show(
  host: HTMLElement,
  svg: string,
  mode: string | undefined,
  label: string,
  current: () => boolean,
  families?: Set<string>,
) {
  // the PNG of the draw before
  host.querySelectorAll<HTMLImageElement>('img[src^="blob:"]').forEach((img) => URL.revokeObjectURL(img.src));
  host.innerHTML = svg;
  const node = host.querySelector('svg');
  fit(node);
  // start loading the web fonts the diagram names; `redrawOnFonts` redraws once they are in
  const fonts = families ? loadFonts(svg, families) : Promise.resolve(false);
  if (!node || (mode !== 'png' && mode !== 'canvas')) {
    return;
  }
  // fonts still loading: the redraw draws then
  void fonts
    .then((changed) => (changed ? undefined : swapForRaster(node, svg, mode, label, current)))
    // the SVG stays
    .then(fit, (e: Error) => console.warn(`yuhwa: ${mode} drawing failed: ${e.message}`));
}

/** per element, the number of its latest draw: an older draw's PNG swap is dropped */
const draws = new WeakMap<Element, number>();

interface Paint {
  /** `svg` (default), `png` or `canvas` */
  mode?: string;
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

/** Shows `r` in `el` in place of the draw before: the SVG or its drawing, the zoom viewer and the font redraw. */
function paintInto(el: HTMLElement, r: Result, p: Paint): void {
  (el as any).yuhwaZoom?.destroy();
  const draw = (draws.get(el) ?? 0) + 1;
  draws.set(el, draw);
  const families = p.fonts === false ? undefined : (p.fonts ?? svgFamilies(r.svg));
  const current = () => draws.get(el) === draw && (p.live?.() ?? true);
  show(el, r.svg, p.mode, p.label ?? r.diagram.settings.title ?? 'diagram', current, families);
  if (p.zoom) {
    zoomable(el, p.zoom);
  }
  if (families) {
    redrawOnFonts(el, families, p.redraw);
  }
}

export function run(root: ParentNode = document, opts: Options = {}): void {
  root.querySelectorAll<HTMLElement>(SELECTOR).forEach((el) => {
    const host = el.tagName === 'CODE' ? (el.parentElement as HTMLElement) : el;
    const source = el.textContent ?? '';
    const out = document.createElement('div');
    out.className = 'yuhwa';
    out.dataset.rendered = 'true';
    out.dataset.source = source;
    const paint = () => {
      const r = render(source, { theme: host.dataset.theme, ...opts });
      paintInto(out, r, {
        mode: host.dataset.render,
        // `data-zoom` (optionally a height) on the block: pan and zoom
        zoom: host.dataset.zoom === undefined ? undefined : { height: zoomHeight(host.dataset.zoom) },
        redraw: paint,
      });
      return r;
    };
    host.replaceWith(out);
    try {
      const r = paint();
      for (const d of r.diagnostics) {
        console.warn(`yuhwa:${d.line}: ${d.message}`);
      }
    } catch (e) {
      out.textContent = `yuhwa error: ${(e as Error).message}`;
      out.style.color = 'crimson';
    }
  });
}

export interface MountOptions extends Options {
  /** `svg` (default), `png` or `canvas`, as the `render` attribute of `<yuhwa-diagram>` */
  render?: 'svg' | 'png' | 'canvas';
  /** pan and zoom; a number or CSS length sets the height */
  zoom?: boolean | number | string;
}

export interface Mounted {
  /** the latest render: diagnostics, layout, the SVG */
  readonly result: Result;
  /** re-renders with new source, and options merged over the ones given before */
  update(source: string, opts?: MountOptions): Result;
  /** empties the element and stops following fonts and the colour scheme */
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
    const { render: mode, zoom, ...renderOpts } = options;
    result = render(src, renderOpts);
    const families = svgFamilies(result.svg);
    const key = [...families].sort().join('|');
    const scan = key !== fonts;
    fonts = key;
    paintInto(el, result, {
      mode,
      zoom:
        zoom === undefined || zoom === false ? undefined : { height: zoomHeight(zoom === true ? '' : String(zoom)) },
      redraw: paint,
      fonts: scan && families,
      live: () => alive,
    });
    follow(hasDarkSide(renderOpts.theme, result.diagram.themes, result.diagram.settings));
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

const Base = (typeof HTMLElement === 'undefined' ? class {} : HTMLElement) as typeof HTMLElement;

/**
 * <yuhwa-diagram [theme] [src] [zoom[=height]] [wheel]>source</yuhwa-diagram>;
 * fires `yuhwa:render` with the diagnostics. `zoom` makes it a pan and zoom
 * viewer, `wheel` lets the plain mouse wheel zoom it.
 */
export class YuhwaDiagram extends Base {
  static observedAttributes: string[] = ['theme', 'src', 'kit', 'zoom', 'wheel', 'render'];
  #source: string | null = null;
  #fetched: string | null = null;
  #request = 0;
  #file: string | undefined;
  #files: Record<string, string> = {};
  #kit: string | undefined;

  get source(): string {
    return this.#source ?? '';
  }
  set source(v: string) {
    this.#request++;
    this.#source = v;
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
      .catch((e: Error) => {
        if (request === this.#request) {
          this.#fail(e.message);
        }
      });
  }

  #draw() {
    if (this.#source === null) {
      return;
    }
    try {
      const files = this.#files;
      const r = render(this.#source, {
        theme: this.getAttribute('theme') ?? undefined,
        file: this.#file,
        kit: this.#kit,
        resolve: (p) => files[p],
      });
      const zoom = this.getAttribute('zoom');
      paintInto(this, r, {
        mode: this.getAttribute('render') ?? undefined,
        label: this.getAttribute('aria-label') ?? undefined,
        zoom: zoom === null ? undefined : { height: zoomHeight(zoom), wheel: this.hasAttribute('wheel') },
        redraw: () => this.#draw(),
      });
      // the viewer's buttons cannot live inside role=img
      this.setAttribute('role', zoom === null ? 'img' : 'group');
      // label from `title:` unless the page set its own
      if (!this.hasAttribute('aria-label') || this.dataset.autoLabel) {
        const t = r.diagram.settings.title;
        if (t) {
          (this.setAttribute('aria-label', t), (this.dataset.autoLabel = '1'));
        } else if (this.dataset.autoLabel) {
          (this.removeAttribute('aria-label'), delete this.dataset.autoLabel);
        }
      }
      for (const d of r.diagnostics) {
        console.warn(`yuhwa:${d.line}: ${d.message}`);
      }
      this.dispatchEvent(new CustomEvent('yuhwa:render', { detail: { diagnostics: r.diagnostics, format: r.format } }));
    } catch (e) {
      this.#fail((e as Error).message);
    }
  }

  #fail(msg: string) {
    this.textContent = `yuhwa error: ${msg}`;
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
