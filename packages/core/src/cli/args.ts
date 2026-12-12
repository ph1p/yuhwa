import { REPEATABLE, SHORT_FLAGS, UsageError, VALUE_FLAGS } from './help.ts';

export interface Args {
  _: string[];
  [key: string]: string | boolean | string[];
}

export interface Parsed {
  args: Args;
  /** every flag given, by its long name, to check against the command's options */
  flags: string[];
  /** a flag that takes a value but got none, or an unknown `-x` */
  problem?: string;
}

/**
 * `--name value`, `--name=value`, `-o value` and positionals. Which flags take a value and which repeat is read
 * from the help (`help.ts`), so a flag documented there parses the same everywhere.
 */
export function parseArgs(argv: string[]): Parsed {
  const args: Args = { _: [] };
  const flags: string[] = [];
  let problem: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-' || !arg.startsWith('-')) {
      args._.push(arg);
      continue;
    }
    let name: string;
    let value: string | true | undefined;
    if (arg.startsWith('--')) {
      // split at the first `=` only: `--var=brand=violet` keeps `brand=violet` whole
      const equals = arg.indexOf('=');
      name = equals < 0 ? arg.slice(2) : arg.slice(2, equals);
      value = equals < 0 ? undefined : arg.slice(equals + 1);
    } else {
      const long = SHORT_FLAGS.get(arg.slice(1));
      if (!long) {
        problem ??= `unknown option ${arg}`;
        continue;
      }
      name = long;
    }
    if (value === undefined) {
      if (!VALUE_FLAGS.has(name)) {
        value = true;
      } else if (i + 1 < argv.length && (argv[i + 1] === '-' || !argv[i + 1].startsWith('-'))) {
        value = argv[++i];
      } else if (name === 'source') {
        // `-e` with nothing after it: an empty diagram
        value = '';
      } else {
        problem ??= `--${name} needs a value`;
        continue;
      }
    }
    flags.push(name);
    args[name] = REPEATABLE.has(name) && typeof value === 'string' ? [...list(args[name]), value] : value;
  }
  return { args, flags, problem };
}

export const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
export const list = (value: unknown): string[] => (Array.isArray(value) ? value : []);

/** a flag that takes a whole number, such as `--port` or `--block` */
export function wholeNumber(args: Args, name: string, fallback: number, command: string): number {
  const raw = str(args[name]);
  if (raw === undefined) {
    return fallback;
  }
  const value = Number(raw);
  if (!/^\d+$/.test(raw.trim()) || !Number.isSafeInteger(value)) {
    throw new UsageError(`--${name} takes a whole number, not "${raw}"`, command);
  }
  return value;
}
