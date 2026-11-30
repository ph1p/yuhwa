/**
 * Drop-in browser runtime: <script src="yuhwa.js"></script>
 * Renders every `pre > code.language-yuhwa` (or `.lang-yuhwa`), `pre.yuhwa` and
 * `div.yuhwa` element on the page, and defines the <yuhwa-diagram>
 * custom element:
 *
 *   <yuhwa-diagram theme="midnight">a -> b -> c</yuhwa-diagram>
 *   <yuhwa-diagram src="docs/arch.yu"></yuhwa-diagram>
 *   <yuhwa-diagram src="big.yu" zoom="480px"></yuhwa-diagram>   // pan and zoom
 *   el.source = 'a -> b'   // re-renders
 */
import { render as renderCore, joinPath, isYuhwaPath, type Options, type Result } from './index.ts';
import { canvasMeasure } from './core/measure.ts';
import { zoomable, zoomHeight } from './zoom.ts';

// everything from the core API; `render` below adds browser defaults (canvas text
// measuring, auto dark theme). The IIFE build exposes this module as `Yuhwa`.
export * from './index.ts';
export { zoomable, zoomHeight, type ZoomOptions, type Zoomer } from './zoom.ts';

const SELECTOR = 'pre > code.language-yuhwa, pre > code.lang-yuhwa, pre.yuhwa, div.yuhwa:not([data-rendered])';

function prefersDark(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
}

export function render(source: string, opts: Options = {}): Result {
  let theme = opts.theme;
  if (!theme || theme === 'auto') {
    const m = source.match(/^\s*theme\s*:\s*(\S+)/m);
    if (!m || m[1] === 'auto') theme = prefersDark() ? 'midnight' : 'paper';
  }
  return renderCore(source, { measureFor: (t) => canvasMeasure(t.font), ...opts, theme });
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

function fit(svg: SVGSVGElement | null) {
  if (!svg) return;
  svg.removeAttribute('height');
  svg.style.maxWidth = '100%';
  svg.style.height = 'auto';
  svg.style.display = 'block';
}

export function run(root: ParentNode = document, opts: Options = {}): void {
  root.querySelectorAll<HTMLElement>(SELECTOR).forEach((el) => {
    const host = el.tagName === 'CODE' ? (el.parentElement as HTMLElement) : el;
    const source = el.textContent ?? '';
    const out = document.createElement('div');
    out.className = 'yuhwa';
    out.dataset.rendered = 'true';
    out.dataset.source = source;
    let ok = false;
    try {
      const r = render(source, { theme: host.dataset.theme, ...opts });
      out.innerHTML = r.svg;
      fit(out.querySelector('svg'));
      for (const d of r.diagnostics) console.warn(`yuhwa:${d.line}: ${d.message}`);
      ok = true;
    } catch (e) {
      out.textContent = `yuhwa error: ${(e as Error).message}`;
      out.style.color = 'crimson';
    }
    host.replaceWith(out);
    // `data-zoom` (optionally a height) on the block: pan and zoom
    if (ok && host.dataset.zoom !== undefined) zoomable(out, { height: zoomHeight(host.dataset.zoom) });
  });
}

const Base = (typeof HTMLElement === 'undefined' ? class {} : HTMLElement) as typeof HTMLElement;

/**
 * <yuhwa-diagram [theme] [src] [zoom[=height]] [wheel]>source</yuhwa-diagram>;
 * fires `yuhwa:render` with the diagnostics. `zoom` makes it a pan and zoom
 * viewer, `wheel` lets the plain mouse wheel zoom it.
 */
export class YuhwaDiagram extends Base {
  static observedAttributes: string[] = ['theme', 'src', 'zoom', 'wheel'];
  #source: string | null = null;
  #fetched: string | null = null;
  #request = 0;
  #file: string | undefined;
  #files: Record<string, string> = {};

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
    if (document.readyState === 'loading' && !this.textContent?.trim() && !this.hasAttribute('src'))
      return void document.addEventListener('DOMContentLoaded', () => this.connectedCallback(), { once: true });
    if (this.#source === null && !this.hasAttribute('src')) this.#source = this.textContent ?? '';
    this.#update();
  }
  attributeChangedCallback(): void {
    if (this.isConnected) this.#update();
  }

  #update() {
    const src = this.getAttribute('src');
    if (src === this.#fetched) return this.#draw();
    const request = ++this.#request;
    this.#fetched = src;
    if (!src) return this.#draw();
    const url = new URL(src, location.href);
    // same origin: work with the path so `import "../x"` stays on this site
    const file = url.origin === location.origin ? url.pathname : url.href;
    fetchText(url.href)
      .then(async (t) => {
        if (request !== this.#request) return;
        const files = await fetchImports(t, file);
        if (request !== this.#request) return;
        this.#files = files;
        this.#file = file;
        this.source = t;
      })
      .catch((e: Error) => {
        if (request === this.#request) this.#fail(e.message);
      });
  }

  #draw() {
    if (this.#source === null) return;
    try {
      const files = this.#files;
      const r = render(this.#source, {
        theme: this.getAttribute('theme') ?? undefined,
        file: this.#file,
        resolve: (p) => files[p],
      });
      (this as any).yuhwaZoom?.destroy();
      this.innerHTML = r.svg;
      fit(this.querySelector('svg'));
      const zoom = this.getAttribute('zoom');
      // the viewer's buttons cannot live inside role=img
      this.setAttribute('role', zoom === null ? 'img' : 'group');
      if (zoom !== null) zoomable(this, { height: zoomHeight(zoom), wheel: this.hasAttribute('wheel') });
      // label from `title:` unless the page set its own
      if (!this.hasAttribute('aria-label') || this.dataset.autoLabel) {
        const t = r.diagram.settings.title;
        if (t) (this.setAttribute('aria-label', t), (this.dataset.autoLabel = '1'));
        else if (this.dataset.autoLabel) (this.removeAttribute('aria-label'), delete this.dataset.autoLabel);
      }
      for (const d of r.diagnostics) console.warn(`yuhwa:${d.line}: ${d.message}`);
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

if (typeof customElements !== 'undefined' && !customElements.get('yuhwa-diagram'))
  customElements.define('yuhwa-diagram', YuhwaDiagram);

if (typeof document !== 'undefined') {
  const script = document.currentScript as HTMLScriptElement | null;
  if (!script?.hasAttribute('data-manual')) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => run());
    else run();
  }
}
