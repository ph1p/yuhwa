/**
 * SVG to PNG in Node, with @resvg/resvg-js (an optional peer dependency: Node
 * has no canvas). Synchronous, so markdown plugins can call it while they
 * render. Node modules load on first use only, so bundlers that pull in the
 * integrations for the browser never meet them.
 */
export interface PngOptions {
  /** pixels per SVG unit (default 2) */
  scale?: number;
  /** font files (ttf, otf, ttc) or folders of them */
  fonts?: string[];
  /** also use the fonts installed on the system (default `true`) */
  systemFonts?: boolean;
}

type Resvg = typeof import('@resvg/resvg-js').Resvg;
let resvg: Resvg | undefined;

function builtin<T>(id: string): T {
  const get = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }).process?.getBuiltinModule;
  if (!get) {
    throw new Error('PNG output needs Node 22.3 or later');
  }
  return get(id) as T;
}

const pathCache = new Map<string, { fontFiles: string[]; fontDirs: string[] }>();

/** `fonts` checked and sorted into files and folders, once per list: a site build draws many diagrams */
function fontPaths(fonts: string[]): { fontFiles: string[]; fontDirs: string[] } {
  const key = fonts.join('\0');
  const hit = pathCache.get(key);
  if (hit) {
    return hit;
  }
  const { existsSync, statSync } = builtin<typeof import('node:fs')>('node:fs');
  const { resolve } = builtin<typeof import('node:path')>('node:path');
  const paths = { fontFiles: [] as string[], fontDirs: [] as string[] };
  for (const font of fonts) {
    if (!existsSync(font)) {
      throw new Error(`no such font file or folder: ${font}`);
    }
    if (/\.woff2?$/i.test(font)) {
      throw new Error(`PNG output reads ttf, otf and ttc fonts, not woff: ${font}`);
    }
    (statSync(font).isDirectory() ? paths.fontDirs : paths.fontFiles).push(resolve(font));
  }
  pathCache.set(key, paths);
  return paths;
}

export function svgToPng(svg: string, { scale = 2, fonts = [], systemFonts = true }: PngOptions = {}): Uint8Array {
  if (!(scale > 0)) {
    throw new Error('the PNG scale must be a number above 0');
  }
  if (!resvg) {
    const { createRequire } = builtin<typeof import('node:module')>('node:module');
    try {
      resvg = (createRequire(import.meta.url)('@resvg/resvg-js') as { Resvg: Resvg }).Resvg;
    } catch {
      throw new Error(
        'PNG output needs @resvg/resvg-js: npm install -D @resvg/resvg-js, or pnpm add -D @resvg/resvg-js. ' +
          'Through npx or pnpm dlx, fetch both: npx -p yuhwa -p @resvg/resvg-js yuhwa render diagram.yu -o diagram.png, ' +
          'or pnpm --package=yuhwa --package=@resvg/resvg-js dlx yuhwa render diagram.yu -o diagram.png',
      );
    }
  }
  const { fontFiles, fontDirs } = fontPaths(fonts);
  return new resvg(svg, {
    fitTo: { mode: 'zoom', value: scale },
    font: { loadSystemFonts: systemFonts, fontFiles, fontDirs },
  })
    .render()
    .asPng();
}
