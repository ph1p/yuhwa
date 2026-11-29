/** Node-only helper for the CLI and build-time integrations: `import` reads from disk. */
import { readFileSync } from 'node:fs';
import { isYuhwaPath } from '../core/parse.ts';

/** Reads an `import "..."` target from disk; like `parse`, only `.yuhwa` files. */
export function diskResolve(path: string): string | undefined {
  if (!isYuhwaPath(path)) return undefined;
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
}
