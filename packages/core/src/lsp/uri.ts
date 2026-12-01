import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * Path of a `file:` URI with forward slashes on every platform (`C:/w/a.yu` on
 * Windows), so import paths, which always use `/`, join and compare with it.
 */
export function uriToPath(uri: string, windows: boolean = process.platform === 'win32'): string {
  if (!uri.startsWith('file:')) {
    return uri;
  }
  const path = fileURLToPath(uri, { windows });
  return windows ? path.replace(/\\/g, '/') : path;
}

/** The `file:` URI of a path from `uriToPath`. */
export function pathToUri(path: string, windows: boolean = process.platform === 'win32'): string {
  return pathToFileURL(path, { windows }).href;
}
