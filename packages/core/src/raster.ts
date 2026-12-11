/**
 * Drawing a rendered SVG into a canvas. No side effects on import, so the
 * editor and other apps can take it from `yuhwa` without the browser runtime.
 *
 * A browser loads an SVG image in isolation: it cannot use the page's web
 * fonts. `svgToCanvas` therefore embeds the fonts the diagram names, as
 * `data:` URLs in an `@font-face` rule inside the SVG, before drawing it.
 */

import { unquote } from './core/lex.ts';

/** a font file to embed, as `@font-face` would name it */
export interface FontSource {
  family: string;
  /** URL of the font file (woff2, woff, ttf, otf) or a `data:` URL */
  url: string;
  /** CSS font-weight, e.g. `400` or `100 900` for a variable font */
  weight?: string;
  /** CSS font-style: `normal` or `italic` */
  style?: string;
  /** CSS unicode-range; the font is left out when the diagram uses none of it */
  unicodeRange?: string;
}

export interface RasterOptions {
  /** canvas to draw into; resized to fit. Default: a new canvas */
  canvas?: HTMLCanvasElement;
  /** pixels per SVG unit. Default: `devicePixelRatio`, or 1 */
  scale?: number;
  /** fill behind the diagram, e.g. white under a `transparent` SVG saved as JPEG */
  background?: string;
  /**
   * Fonts to embed. `'page'` (default) embeds the page's `@font-face` fonts
   * that the diagram names; a list embeds those files; `false` embeds
   * nothing, so only fonts installed on the system are used.
   */
  fonts?: 'page' | false | FontSource[];
}

/** natural size of a rendered SVG: its width and height, else its viewBox */
export function svgSize(svg: string): { width: number; height: number } {
  const root = svg.match(/<svg\b[^>]*>/)?.[0] ?? '';
  const attr = (name: string) => Number(root.match(new RegExp(`\\s${name}="([\\d.]+)"`))?.[1]);
  const box =
    root
      .match(/\sviewBox="([^"]+)"/)?.[1]
      .trim()
      .split(/[\s,]+/)
      .map(Number) ?? [];
  const width = attr('width') || box[2] || 300;
  const height = attr('height') || (box[2] && box[3] ? (width * box[3]) / box[2] : 150);
  return { width, height };
}

const decode = (text: string) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&amp;/g, '&');

/** the values of a presentation attribute or CSS property across the SVG, decoded and trimmed */
function svgProp(svg: string, name: string) {
  return [...svg.matchAll(new RegExp(`${name}(?:="([^"]*)"|\\s*:\\s*([^;"}]+))`, 'g'))].map((match) =>
    decode(match[1] ?? match[2]).trim(),
  );
}

/** lower-cased family names the SVG asks for, from font-family attributes and styles */
export function svgFamilies(svg: string): Set<string> {
  const out = new Set<string>();
  for (const value of svgProp(svg, 'font-family')) {
    for (const family of value.split(',')) {
      out.add(unquote(family).toLowerCase());
    }
  }
  return out;
}

const WEIGHT_WORDS: Record<string, number> = { normal: 400, bold: 700 };

/** what the SVG's text asks of its fonts */
interface FontUsage {
  families: Set<string>;
  /** code points of every text node, styles left out, to skip font subsets it never uses */
  chars: Set<number>;
  /** font weights (400 is always in) */
  weights: Set<number>;
  italic: boolean;
}

function fontUsage(svg: string, families: Set<string> = svgFamilies(svg)): FontUsage {
  const chars = new Set<number>();
  const text = svg.replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, '').match(/>[^<]+</g) ?? [];
  for (const chunk of text) {
    for (const char of decode(chunk.slice(1, -1))) {
      chars.add(char.codePointAt(0)!);
    }
  }
  const weights = new Set([400]);
  for (const value of svgProp(svg, 'font-weight')) {
    const weight = WEIGHT_WORDS[value] ?? Number(value);
    if (weight > 0) {
      weights.add(weight);
    }
  }
  const italic = svgProp(svg, 'font-style').some((value) => /^(?:italic|oblique)/.test(value));
  return { families, chars, weights, italic };
}

/** a face's weight range: `400`, `100 900` (variable font) or `bold` */
function weightRange(weight: string | undefined): [number, number] {
  const [lo, hi = lo] = (weight ?? 'normal')
    .trim()
    .split(/\s+/)
    .map((word) => WEIGHT_WORDS[word] ?? (Number(word) || 400));
  return [lo, hi];
}

/** how badly a face's weight range serves weight `w`, in the order CSS font matching tries faces; 0 is exact */
function weightMiss(weight: number, [lo, hi]: [number, number]) {
  if (weight >= lo && weight <= hi) {
    return 0;
  }
  const nearest = weight < lo ? lo : hi;
  const distance = Math.abs(nearest - weight);
  if (weight >= 400 && weight <= 500) {
    return (nearest > weight && nearest <= 500 ? 1000 : nearest < weight ? 2000 : 3000) + distance;
  }
  return ((weight < 400 ? nearest < weight : nearest > weight) ? 1000 : 2000) + distance;
}

/**
 * The faces a browser would pick for the SVG's weights and styles, per family
 * and unicode-range. A family offered in nine weights embeds only the ones used.
 */
function pickFaces(faces: FontSource[], { weights, italic }: FontUsage) {
  const groups = new Map<string, FontSource[]>();
  for (const face of faces) {
    const key = `${face.family.toLowerCase()}|${face.unicodeRange ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), face]);
  }
  const out = new Set<FontSource>();
  const isItalic = (face: FontSource) => /italic|oblique/i.test(face.style ?? '');
  for (const group of groups.values()) {
    for (const wantItalic of italic ? [false, true] : [false]) {
      const styled = group.filter((face) => isItalic(face) === wantItalic);
      // no face in this style: the browser slants or uses another style's face
      const pool = styled.length ? styled : group;
      for (const weight of weights) {
        let best = pool[0];
        for (const face of pool) {
          if (weightMiss(weight, weightRange(face.weight)) < weightMiss(weight, weightRange(best.weight))) {
            best = face;
          }
        }
        out.add(best);
      }
    }
  }
  return faces.filter((face) => out.has(face));
}

/** does a CSS unicode-range (`U+0000-00FF, U+0131, U+02??`) cover any of `chars`? */
export function inUnicodeRange(range: string | undefined, chars: Set<number>): boolean {
  if (!range?.trim()) {
    return true;
  }
  const spans = range.split(',').map((part) => {
    const [first, last] = part.trim().replace(/^u\+/i, '').split('-');
    if (last !== undefined) {
      return [parseInt(first, 16), parseInt(last.replace(/^u\+/i, ''), 16)];
    }
    return [parseInt(first.replace(/\?/g, '0'), 16), parseInt(first.replace(/\?/g, 'f'), 16)];
  });
  for (const char of chars) {
    if (spans.some(([lo, hi]) => char >= lo && char <= hi)) {
      return true;
    }
  }
  return false;
}

/** first downloadable `url(...)` in an @font-face src, resolved against `base` */
function srcUrl(src: string, base: string) {
  const match = src.match(/url\(\s*(['"]?)(.*?)\1\s*\)/);
  if (!match) {
    return undefined;
  }
  try {
    return new URL(match[2], base).href;
  } catch {
    return undefined;
  }
}

function faceFrom(get: (prop: string) => string, base: string): FontSource | undefined {
  const url = srcUrl(get('src'), base);
  const family = unquote(get('font-family'));
  if (!url || !family) {
    return undefined;
  }
  return {
    family,
    url,
    weight: get('font-weight').trim() || undefined,
    style: get('font-style').trim() || undefined,
    unicodeRange: get('unicode-range').trim() || undefined,
  };
}

/** @font-face rules in CSS text, for stylesheets the page may not read (cross-origin) */
export function parseFontFaces(css: string, base: string): FontSource[] {
  const out: FontSource[] = [];
  for (const match of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const body = match[1];
    const get = (prop: string) => body.match(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i'))?.[1] ?? '';
    const face = faceFrom(get, base);
    if (face) {
      out.push(face);
    }
  }
  return out;
}

/** cache entries kept per map; the oldest goes first, so base64 fonts do not pile up */
const CACHE_SIZE = 32;

/** one promise per key, so a stylesheet or font file is fetched once per page */
function cached<T>(map: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> {
  let promise = map.get(key);
  if (promise) {
    return promise;
  }
  map.set(key, (promise = load()));
  if (map.size > CACHE_SIZE) {
    map.delete(map.keys().next().value!);
  }
  return promise;
}

const cssCache = new Map<string, Promise<FontSource[]>>();

let walking: Promise<FontSource[]> | undefined;

/** every @font-face the page declares; diagrams drawn together share one walk of the stylesheets */
function pageFonts() {
  return (walking ??= walkSheets().finally(() => (walking = undefined)));
}

/** readable sheets directly, cross-origin ones fetched */
async function walkSheets() {
  if (typeof document === 'undefined') {
    return [];
  }
  const out: FontSource[] = [];
  const pending: Promise<FontSource[]>[] = [];
  const walk = (rules: CSSRuleList, base: string) => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSFontFaceRule) {
        const face = faceFrom((prop) => rule.style.getPropertyValue(prop), base);
        if (face) {
          out.push(face);
        }
      } else if (rule instanceof CSSImportRule) {
        if (rule.styleSheet) {
          sheet(rule.styleSheet);
        }
      } else if ('cssRules' in rule) {
        walk((rule as CSSGroupingRule).cssRules, base);
      }
    }
  };
  const sheet = (styleSheet: CSSStyleSheet) => {
    const base = styleSheet.href ?? location.href;
    try {
      walk(styleSheet.cssRules, base);
    } catch {
      // cross-origin sheet (Google Fonts without crossorigin): read its text instead
      const href = styleSheet.href;
      if (!href) {
        return;
      }
      pending.push(
        cached(cssCache, href, () =>
          fetch(href)
            .then((response) => (response.ok ? response.text() : ''))
            .then((css) => parseFontFaces(css, href))
            .catch(() => []),
        ),
      );
    }
  };
  for (const styleSheet of Array.from(document.styleSheets)) {
    sheet(styleSheet);
  }
  for (const faces of await Promise.all(pending)) {
    out.push(...faces);
  }
  return out;
}

export function base64(bytes: Uint8Array): string {
  const native = (bytes as Uint8Array & { toBase64?: () => string }).toBase64;
  if (native) {
    return native.call(bytes);
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

const fileCache = new Map<string, Promise<string | undefined>>();

/** a font file as a data: URL, typed by its extension; undefined when it cannot be fetched (CORS, 404) */
function fontData(url: string): Promise<string | undefined> {
  if (url.startsWith('data:')) {
    return Promise.resolve(url);
  }
  return cached(fileCache, url, () =>
    fetch(url)
      .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(String(response.status)))))
      .then((buffer) => {
        const extension = url.match(/\.(woff2?|ttf|otf)(?:[?#]|$)/i)?.[1].toLowerCase() ?? 'woff2';
        return `data:font/${extension};base64,${base64(new Uint8Array(buffer))}`;
      })
      .catch(() => undefined),
  );
}

const cssString = (text: string) => `"${text.replace(/["\\<>]/g, '')}"`;
const cssValue = (text: string) => text.replace(/[;{}<>"\\]/g, '');

/**
 * Embeds the fonts the SVG names as an `@font-face` `<style>` inside it.
 * Fonts it cannot fetch are skipped: the image then falls back to system fonts.
 */
export async function embedFonts(svg: string, fonts: 'page' | FontSource[] = 'page'): Promise<string> {
  const usage = fontUsage(svg);
  const list = fonts === 'page' ? await pageFonts() : fonts;
  const wanted = pickFaces(
    list.filter(
      (face) => usage.families.has(face.family.toLowerCase()) && inUnicodeRange(face.unicodeRange, usage.chars),
    ),
    usage,
  );
  // one rule per file: a variable font is declared once per weight with the same url
  const byUrl = new Map<string, FontSource>();
  for (const face of wanted) {
    const prev = byUrl.get(face.url);
    if (!prev) {
      byUrl.set(face.url, face);
    } else {
      const [kept, added] = [weightRange(prev.weight), weightRange(face.weight)];
      byUrl.set(face.url, { ...prev, weight: `${Math.min(kept[0], added[0])} ${Math.max(kept[1], added[1])}` });
    }
  }
  const rules = await Promise.all(
    [...byUrl.values()].map(async (face) => {
      const data = await fontData(face.url);
      if (!data) {
        return '';
      }
      return (
        `@font-face{font-family:${cssString(face.family)};src:url(${data});` +
        (face.weight ? `font-weight:${cssValue(face.weight)};` : '') +
        (face.style ? `font-style:${cssValue(face.style)};` : '') +
        (face.unicodeRange ? `unicode-range:${cssValue(face.unicodeRange)};` : '') +
        '}'
      );
    }),
  );
  const css = rules.join('');
  if (!css) {
    return svg;
  }
  return svg.replace(/<svg\b[^>]*>/, (open) => `${open}<style>${css}</style>`);
}

/**
 * Loads the page's web fonts that the SVG names, in the weights and styles
 * it uses. Text is measured when the diagram renders, and a font that has
 * not loaded yet is measured with its fallback. Resolves true when a font
 * finished loading that was not ready before: render again for exact boxes.
 * `families` saves a scan when the caller already has `svgFamilies(svg)`.
 */
export async function loadFonts(svg: string, families?: Set<string>): Promise<boolean> {
  const fonts = typeof document === 'undefined' ? undefined : document.fonts;
  if (!fonts) {
    return false;
  }
  const { families: named, chars, weights, italic } = fontUsage(svg, families);
  const text = String.fromCodePoint(...chars) || 'a';
  const specs: string[] = [];
  for (const family of named) {
    for (const weight of weights) {
      for (const style of italic ? ['normal', 'italic'] : ['normal']) {
        specs.push(`${style} ${weight} 16px ${cssString(family)}`);
      }
    }
  }
  const missing = specs.filter((spec) => {
    try {
      return !fonts.check(spec, text);
    } catch {
      return false;
    }
  });
  if (!missing.length) {
    return false;
  }
  const loaded = await Promise.all(missing.map((spec) => fonts.load(spec, text).catch(() => [])));
  return loaded.some((faces) => faces.length > 0);
}

/**
 * Draws an SVG string, such as `render(...).svg`, into a canvas. The page's
 * web fonts that the diagram names are embedded first (see `fonts`).
 */
export async function svgToCanvas(svg: string, opts: RasterOptions = {}): Promise<HTMLCanvasElement> {
  const { width, height } = svgSize(svg);
  const scale = opts.scale ?? (typeof devicePixelRatio === 'number' && devicePixelRatio > 0 ? devicePixelRatio : 1);
  const fonts = opts.fonts ?? 'page';
  const source = fonts === false ? svg : await embedFonts(svg, fonts);
  // a blob URL skips percent-encoding an SVG that can carry megabytes of base64 fonts
  const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml' }));
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } finally {
    URL.revokeObjectURL(url);
  }
  const canvas = opts.canvas ?? document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('yuhwa: no 2d canvas context');
  }
  if (opts.background) {
    ctx.fillStyle = opts.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * Draws `svg` and swaps the drawing in for `node`: a `<canvas>`, or for
 * `png` an `<img>` of its PNG (a `blob:` URL; revoke it when the image goes),
 * sized to the diagram. Nothing is swapped when `node` left the page or
 * `current()` says a newer draw came.
 */
export async function swapForRaster(
  node: Element,
  svg: string,
  mode: 'canvas' | 'png',
  label: string,
  current: () => boolean = () => true,
): Promise<HTMLElement | undefined> {
  const canvas = await svgToCanvas(svg);
  const stale = () => !current() || !node.isConnected;
  if (stale()) {
    return;
  }
  let out: HTMLElement = canvas;
  if (mode === 'png') {
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
    if (!blob) {
      throw new Error('the canvas gave no PNG');
    }
    if (stale()) {
      return;
    }
    const img = new Image();
    img.src = URL.createObjectURL(blob);
    img.alt = label;
    out = img;
  } else {
    (canvas.setAttribute('role', 'img'), canvas.setAttribute('aria-label', label));
  }
  out.style.width = `${svgSize(svg).width}px`;
  node.replaceWith(out);
  return out;
}
