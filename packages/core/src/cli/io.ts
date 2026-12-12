import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { checkFit, render, type ColorScheme } from '../index.ts';
import { themeFilePath } from '../core/path.ts';
import { diskResolve, sharedFor } from '../integrations/node.ts';
import { pageBlocks } from '../markdown.ts';
import { parseLanguages } from './blocks.ts';
import { keyValue } from './from.ts';
import { list, str, type Args } from './args.ts';

export function printDiagnostics(
  file: string,
  diagnostics: { line: number; message: string; severity: string }[],
  prefix = '',
): void {
  for (const diagnostic of diagnostics) {
    process.stderr.write(`${file}:${diagnostic.line}: ${diagnostic.severity}: ${prefix}${diagnostic.message}\n`);
  }
}

/** sources given on the command line, by the name that stands for them in `a._` and in diagnostics */
export const inline: Map<string, string> = new Map<string, string>();

/** no such file, but it reads as source: an arrow, a `--` edge or a newline */
export const looksInline = (arg: string): boolean => !existsSync(arg) && /\n|->|<-|--|=>/.test(arg);

/** `-e`/`--source` and source-like arguments become named inline inputs */
export function takeInline(args: Args): void {
  const given = typeof args.source === 'string' ? [stash(args.source)] : [];
  const rest = args._.slice(1).map((arg) => (arg !== '-' && looksInline(arg) ? stash(arg) : arg));
  args._ = [args._[0], ...given, ...rest];
}

function stash(source: string) {
  const name = inline.size ? `<source ${inline.size + 1}>` : '<source>';
  inline.set(name, source);
  return name;
}

/** what every diagram of this run shares: `--kit` files (false: `--no-kit`) and `--var` values */
let shared: { kit?: string[] | false; vars?: Record<string, string> } = {};

/** `--kit`, `--no-kit` and `--var name=value` */
export function takeShared(args: Args): void {
  const vars: Record<string, string> = {};
  for (const pair of list(args.var)) {
    const variable = keyValue(pair);
    if (!variable) {
      throw new Error(`--var takes name=value, not "${pair}"`);
    }
    vars[variable[0].replace(/^\$/, '')] = variable[1];
  }
  const kits = list(args.kit).map((kit) => resolve(kit));
  shared = {
    kit: args['no-kit'] ? false : kits.length ? kits : undefined,
    vars: Object.keys(vars).length ? vars : undefined,
  };
}

export const fileOpts = (file: string): ReturnType<typeof sharedFor> => {
  const path = file === '-' || inline.has(file) ? undefined : file;
  // --kit and --var win over the config's
  return sharedFor({ resolve: diskResolve, file: path, kit: shared.kit, vars: shared.vars }, path);
};

/** `--theme`: a theme name, or a theme file read from the current folder */
export const themeOf = (args: Args): string | undefined => {
  const theme = str(args.theme);
  const file = theme ? themeFilePath(theme) : undefined;
  return file ? resolve(file) : theme;
};

/** what `-` reads in place of fd 0, set by `runCli` */
let stdinText: string | undefined;

/** sets (or clears, with undefined) what `-` reads in place of fd 0 */
export function setStdin(text: string | undefined): void {
  stdinText = text;
}

export const readInput = (file: string): string =>
  inline.get(file) ?? (file === '-' ? (stdinText ?? readFileSync(0, 'utf8')) : readFile(file));

/** a file's text, with a plain message for a missing file or a folder */
export function readFile(file: string): string {
  const stat = statSync(file, { throwIfNoEntry: false });
  if (!stat) {
    throw new Error(`${file}: no such file`);
  }
  if (stat.isDirectory()) {
    throw new Error(`${file} is a folder, not a file`);
  }
  return readFileSync(file, 'utf8');
}

export function writeOut(out: string | undefined, text: string | Uint8Array): void {
  if (!out) {
    return void process.stdout.write(text);
  }
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(out, text);
  process.stderr.write(`wrote ${out}\n`);
}

/** block diagnostics carry block lines; `at` is the opening fence's page line */
export const offsetLines = <D extends { line: number }>(diagnostics: D[], at: number): D[] =>
  at ? diagnostics.map((diagnostic) => ({ ...diagnostic, line: at + Math.max(diagnostic.line, 1) })) : diagnostics;

/** `--scheme light|dark`: one side of a theme with a dark side, not both in one SVG */
export const schemeOf = (args: Args): ColorScheme | undefined => {
  const scheme = str(args.scheme);
  return scheme === 'light' || scheme === 'dark' ? scheme : undefined;
};

/** render with the command's `--theme`, `--scheme` and the file's import resolver */
export const renderAs = (args: Args, file: string, source: string): ReturnType<typeof render> =>
  render(source, { theme: themeOf(args), scheme: schemeOf(args), ...fileOpts(file) });

/** `renderAs`, with the layout lint's findings added under `--fit` */
export function checkAs(args: Args, file: string, source: string): ReturnType<typeof render> {
  const result = renderAs(args, file, source);
  return args.fit
    ? { ...result, diagnostics: [...result.diagnostics, ...checkFit(result.svg, result.diagram)] }
    : result;
}

/** the yuhwa blocks of a Markdown page, honouring `--lang` */
export const blocksOf = (args: Args, file: string, source: string = readInput(file)): ReturnType<typeof pageBlocks> =>
  pageBlocks(source, parseLanguages(args.lang));
