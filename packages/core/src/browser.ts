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
import { render as renderCore, joinPath, isYuhwaPath, type Options, type Result } from './index.ts';
import { canvasMeasure } from './core/measure.ts';
import { zoomable, zoomHeight } from './zoom.ts';
import { svgToCanvas, swapForRaster, loadFonts, svgFamilies, type RasterOptions } from './raster.ts';
import { unquote } from './core/parse.ts';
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
  let theme = opts.theme;
  if (!theme || theme === 'auto') {
    const m = source.match(/^\s*theme\s*:\s*(\S+)/m);
    if (!m || m[1] === 'auto') {
      theme = prefersDark() ? 'midnight' : 'paper';
    }
  }
  return renderCore(source, { measureFor: (t) => canvasMeasure(t.font), ...opts, theme });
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
    const paths = [...text.matchAll(IMPORT_RE)]
      .map((m) => joinPath(from, m[1]))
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
function redrawOnFonts(node: Element, svg: string, redraw: () => void): void {
  const fonts = typeof document === 'undefined' ? undefined : document.fonts;
  if (!fonts) {
    return;
  }
  waiting.set(node, { families: svgFamilies(svg), redraw });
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
 */
function show(host: HTMLElement, svg: string, mode: string | undefined, label: string, current: () => boolean) {
  // the PNG of the draw before
  host.querySelectorAll<HTMLImageElement>('img[src^="blob:"]').forEach((img) => URL.revokeObjectURL(img.src));
  host.innerHTML = svg;
  const node = host.querySelector('svg');
  fit(node);
  // start loading the web fonts the diagram names; `redrawOnFonts` redraws once they are in
  const fonts = loadFonts(svg);
  if (!node || (mode !== 'png' && mode !== 'canvas')) {
    return;
  }
  // fonts still loading: the redraw draws then
  void fonts
    .then((changed) => (changed ? undefined : swapForRaster(node, svg, mode, label, current)))
    // the SVG stays
    .then(fit, (e: Error) => console.warn(`yuhwa: ${mode} drawing failed: ${e.message}`));
}

export function run(root: ParentNode = document, opts: Options = {}): void {
  root.querySelectorAll<HTMLElement>(SELECTOR).forEach((el) => {
    const host = el.tagName === 'CODE' ? (el.parentElement as HTMLElement) : el;
    const source = el.textContent ?? '';
    const out = document.createElement('div');
    out.className = 'yuhwa';
    out.dataset.rendered = 'true';
    out.dataset.source = source;
    let draws = 0;
    const paint = () => {
      const r = render(source, { theme: host.dataset.theme, ...opts });
      (out as any).yuhwaZoom?.destroy();
      const draw = ++draws;
      show(out, r.svg, host.dataset.render, r.diagram.settings.title ?? 'diagram', () => draw === draws);
      // `data-zoom` (optionally a height) on the block: pan and zoom
      if (host.dataset.zoom !== undefined) {
        zoomable(out, { height: zoomHeight(host.dataset.zoom) });
      }
      redrawOnFonts(out, r.svg, paint);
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

const Base = (typeof HTMLElement === 'undefined' ? class {} : HTMLElement) as typeof HTMLElement;

/**
 * <yuhwa-diagram [theme] [src] [zoom[=height]] [wheel]>source</yuhwa-diagram>;
 * fires `yuhwa:render` with the diagnostics. `zoom` makes it a pan and zoom
 * viewer, `wheel` lets the plain mouse wheel zoom it.
 */
export class YuhwaDiagram extends Base {
  static observedAttributes: string[] = ['theme', 'src', 'zoom', 'wheel', 'render'];
  #source: string | null = null;
  #fetched: string | null = null;
  #request = 0;
  #file: string | undefined;
  #files: Record<string, string> = {};
  #draws = 0;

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
    if (src === this.#fetched) {
      return this.#draw();
    }
    const request = ++this.#request;
    this.#fetched = src;
    if (!src) {
      return this.#draw();
    }
    const url = new URL(src, location.href);
    // same origin: work with the path so `import "../x"` stays on this site
    const file = url.origin === location.origin ? url.pathname : url.href;
    fetchText(url.href)
      .then(async (t) => {
        if (request !== this.#request) {
          return;
        }
        const files = await fetchImports(t, file);
        if (request !== this.#request) {
          return;
        }
        this.#files = files;
        this.#file = file;
        this.source = t;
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
        resolve: (p) => files[p],
      });
      (this as any).yuhwaZoom?.destroy();
      const draw = ++this.#draws;
      const label = this.getAttribute('aria-label') ?? r.diagram.settings.title ?? 'diagram';
      show(this, r.svg, this.getAttribute('render') ?? undefined, label, () => draw === this.#draws);
      const zoom = this.getAttribute('zoom');
      // the viewer's buttons cannot live inside role=img
      this.setAttribute('role', zoom === null ? 'img' : 'group');
      if (zoom !== null) {
        zoomable(this, { height: zoomHeight(zoom), wheel: this.hasAttribute('wheel') });
      }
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
      redrawOnFonts(this, r.svg, () => this.#draw());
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
