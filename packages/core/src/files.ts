/**
 * Import and kit lookup without the renderer: what a host needs to gather a
 * diagram's files (an editor extension, a server) without bundling the
 * parser, layout and SVG code. Exported as `yuhwa/files`.
 */
import { isYuhwaPath, joinPath, themeFilePath } from './core/path.ts';

export { isYuhwaPath, joinPath, themeFilePath, KIT_FILE, nearestKit } from './core/path.ts';

/** where the docs, the web editor (`editor/`) and the viewer (`view/`) live */
export const DOCS_URL = 'https://ph1p.github.io/yuhwa/';

// `import "x"` and `import { a, b } from "x"`
const IMPORT_RE = /^\s*import\s+(?:\{[^}]*\}\s*from\s+)?"([^"]+)"/gm;
/** `theme: ./brand.yu`: a theme file is read like an import */
const THEME_FILE_RE = /^\s*(?:export\s+)?theme\s*:\s*"?(\.{0,2}\/[^"\s[]+)"?/gim;

/**
 * Loads every file that `source` imports, and what those import, so
 * `render` can resolve them synchronously. Paths join against `file`; a file
 * that `load` rejects is left out and shows up as a diagnostic on its import line.
 */
export async function fetchImports(
  source: string,
  file: string,
  load: (path: string) => Promise<string>,
): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  const queue: [string, string][] = [[source, file]];
  while (queue.length) {
    const [text, from] = queue.shift()!;
    const named = [...text.matchAll(THEME_FILE_RE)].map((match) => themeFilePath(match[1]) ?? match[1]);
    const paths = [...[...text.matchAll(IMPORT_RE)].map((match) => match[1]), ...named]
      .map((rel) => joinPath(from, rel))
      .filter((path) => isYuhwaPath(path) && !(path in files));
    await Promise.all(
      paths.map(async (path) => {
        files[path] = '';
        try {
          files[path] = await load(path);
          queue.push([files[path], path]);
        } catch {
          delete files[path];
        }
      }),
    );
  }
  return files;
}

/** The one span that differs between two texts: `before.slice(start, end)` becomes `text`. */
export function changedSpan(before: string, after: string): { start: number; end: number; text: string } {
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < before.length - prefix &&
    suffix < after.length - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix++;
  }
  return { start: prefix, end: before.length - suffix, text: after.slice(prefix, after.length - suffix) };
}
