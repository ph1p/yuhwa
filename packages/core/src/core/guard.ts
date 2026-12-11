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

/** run `fn` with plugin failures reported into `diagnostics` */
export function collecting<T>(diagnostics: Diagnostic[], fn: () => T): T {
  const previous = sink;
  sink = diagnostics;
  try {
    return fn();
  } finally {
    sink = previous;
  }
}

/** a thrown value as text */
export const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** where a plugin failure goes: its message and the arguments of the failed call */
export type Report<A extends any[] = any[]> = (message: string, args: A) => void;

/** the default: an error on the diagram being processed, once per message */
const toSink: Report = (message) => {
  if (sink && !sink.some((diagnostic) => diagnostic.message === message)) {
    sink.push({ line: 1, message, severity: 'error', code: 'limit' });
  }
};

/** `fn`, but a throw is reported and returns `fallback(...args)` */
export function guard<A extends any[], R>(
  plugin: string,
  what: string,
  fn: (...args: A) => R,
  fallback: (...args: any[]) => NoInfer<R>,
  report: Report<A> = toSink,
): (...args: A) => R {
  return function (this: unknown, ...args: A): R {
    try {
      return fn.apply(this, args);
    } catch (error) {
      report(`plugin "${plugin}": ${what} failed: ${errorText(error)}`, args);
      return fallback(...args);
    }
  };
}

/** who registered each kind, by `"<what> <name>"` */
const owners = new Map<string, string>();

/** record that `plugin` registered `what` `name`; replacing another plugin's is allowed, but worth a word */
export function claim(what: string, name: string, plugin: string): void {
  const key = `${what} ${name}`;
  const previous = owners.get(key);
  if (previous && previous !== plugin) {
    console.warn(`yuhwa: plugin "${plugin}" replaces ${what} "${name}" of plugin "${previous}"`);
  }
  owners.set(key, plugin);
}

/** forget every owner, when `unuse` rebuilds the tables */
export const clearOwners = (): void => owners.clear();

/** the plugin that registered `what` `name`, if one did */
export const ownerOf = (what: string, name: string): string | undefined => owners.get(`${what} ${name}`);

/**
 * `record` without a prototype: a lookup by a name from the source (`theme:
 * constructor`, `$toString`) then finds only the table's own keys.
 */
export const table = <T>(record: Record<string, T>): Record<string, T> => Object.setPrototypeOf(record, null);
