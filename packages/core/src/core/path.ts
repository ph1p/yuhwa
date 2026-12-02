/** Import paths: which files a diagram may import and how a relative path resolves. */

/**
 * Imports only read `.yu` (or the older `.yuhwa`) files: a diagram must not pull other files
 * (keys, configs) into its output or errors, whatever the resolver.
 */
export const isYuhwaPath = (path: string): boolean => /\.(yu|yuhwa)$/i.test(path);

/** Join an import path to the importing file's folder and normalise `.`/`..`. */
export function joinPath(from: string | undefined, rel: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(rel)) {
    return rel;
  }
  const base = rel.startsWith('/') || !from ? '' : from.replace(/[^/]*$/, '');
  const abs = (base + rel).startsWith('/');
  const out: string[] = [];
  for (const part of (base + rel).split('/')) {
    if (!part || part === '.') {
      continue;
    }
    if (part === '..' && out.length && out[out.length - 1] !== '..') {
      out.pop();
    } else if (part === '..' && abs) {
      continue;
    } else {
      out.push(part);
    }
  }
  return (abs ? '/' : '') + out.join('/');
}
