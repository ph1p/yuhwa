/** Import paths: which files a diagram may import and how a relative path resolves. */

/**
 * Imports only read `.yu` (or the older `.yuhwa`) files: a diagram must not pull other files
 * (keys, configs) into its output or errors, whatever the resolver.
 */
export const isYuhwaPath = (path: string): boolean => /\.(yu|yuhwa)$/i.test(path);

/** the file a `theme:` value names (`./brand.yu`, or `./brand` with the extension left out); undefined for a theme name */
export function themeFilePath(value: string): string | undefined {
  if (value.includes(',')) {
    return undefined;
  }
  if (isYuhwaPath(value)) {
    return value;
  }
  return /^\.{0,2}\//.test(value) ? `${value}.yu` : undefined;
}

/** Join an import path to the importing file's folder and normalise `.`/`..`. */
export function joinPath(from: string | undefined, rel: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(rel)) {
    return rel;
  }
  const base = rel.startsWith('/') || !from ? '' : from.replace(/[^/]*$/, '');
  const absolute = (base + rel).startsWith('/');
  const parts: string[] = [];
  for (const part of (base + rel).split('/')) {
    if (!part || part === '.') {
      continue;
    }
    if (part === '..' && parts.length && parts[parts.length - 1] !== '..') {
      parts.pop();
    } else if (part === '..' && absolute) {
      continue;
    } else {
      parts.push(part);
    }
  }
  return (absolute ? '/' : '') + parts.join('/');
}

/** the file name of a kit: what every diagram in its folder and below shares */
export const KIT_FILE = 'yuhwa.kit.yu';

/**
 * The `yuhwa.kit.yu` nearest to `file` among the paths `exists` knows, from
 * its folder up to the top. For editors without a disk, such as a browser:
 * the CLI and the Node language server look on disk with `findKit`. The kit
 * itself has none. `stop` ends the walk after a folder, such as a repository root.
 */
export function nearestKit(
  file: string | undefined,
  exists: (path: string) => boolean,
  stop?: (dir: string) => boolean,
): string | undefined {
  if (!file) {
    return undefined;
  }
  const kit = findUp(parentDir(file), (dir) => (exists(dir + KIT_FILE) ? dir + KIT_FILE : undefined), stop);
  return kit === file ? undefined : kit;
}

/**
 * The first answer `look` gives for `dir` (a `/` path ending in `/`) or a
 * folder above it. The walk ends at a relative path's first folder, `/`, a
 * drive such as `C:/`, or after a folder `stop` names.
 */
export function findUp<T>(
  dir: string,
  look: (dir: string) => T | undefined,
  stop?: (dir: string) => boolean,
): T | undefined {
  for (;;) {
    const found = look(dir);
    if (found !== undefined) {
      return found;
    }
    if (!dir || dir === '/' || /^[a-z]:\/$/i.test(dir) || stop?.(dir)) {
      return undefined;
    }
    dir = parentDir(dir.slice(0, -1));
  }
}

/** the folder of a path, with its trailing `/`; empty for a bare name */
const parentDir = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);
