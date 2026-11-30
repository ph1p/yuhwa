/**
 * Plugin code runs inside `render()`, which must never throw. `use()` wraps
 * every plugin function with `guard`: a throw becomes an error diagnostic on
 * the diagram being processed and the call returns a harmless fallback.
 *
 * parse, layout and renderSvg name the diagnostics list with `collecting`;
 * outside of them (editor calls such as `editPart`) a throw is swallowed.
 */
import type { Diagnostic } from './types.ts';

let sink: Diagnostic[] | null = null;

/** run `fn` with plugin failures reported into `diags` */
export function collecting<T>(diags: Diagnostic[], fn: () => T): T {
  const prev = sink;
  sink = diags;
  try {
    return fn();
  } finally {
    sink = prev;
  }
}

/** record a plugin failure once per diagram */
export function reportPluginError(plugin: string, what: string, e: unknown, line = 1): void {
  const message = `plugin "${plugin}": ${what} failed: ${e instanceof Error ? e.message : String(e)}`;
  if (sink && !sink.some((d) => d.message === message)) sink.push({ line, message, severity: 'error' });
}

/** `fn`, but a throw reports and returns `fallback(...args)` */
export function guard<A extends any[], R>(
  plugin: string,
  what: string,
  fn: (...args: A) => R,
  fallback: (...args: any[]) => NoInfer<R>,
): (...args: A) => R {
  return function (this: unknown, ...args: A): R {
    try {
      return fn.apply(this, args);
    } catch (e) {
      reportPluginError(plugin, what, e);
      return fallback(...args);
    }
  };
}

/**
 * `o` without a prototype: a lookup by a name from the source (`theme:
 * constructor`, `$toString`) then finds only the table's own keys.
 */
export const table = <T>(o: Record<string, T>): Record<string, T> => Object.setPrototypeOf(o, null);
