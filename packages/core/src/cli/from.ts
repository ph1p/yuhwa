/**
 * `yuhwa from <git|files|sql|class|data|deps>`: reads the real thing (a
 * repository, a folder, a schema dump, TypeScript sources, a table export,
 * package.json files) and turns it into yuhwa source through the importers in
 * `convert/`.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join, relative, resolve } from 'node:path';
import { fromGitActivity, fromGitLog, GIT_LOG_FORMAT } from '../convert/gitlog.ts';
import { fromPackages, type PackageFile } from '../convert/deps.ts';
import { fromTable, TABLE_ROLES, type Role, type TableKind } from '../convert/table.ts';
import { fromFiles, parseGitStatus } from '../convert/files.ts';
import { fromSql } from '../convert/sql.ts';
import { fromTypeScript, type SourceFile } from '../convert/typescript.ts';
import type { ConvertResult } from '../convert/mermaid.ts';
import { setProp, setSetting } from '../core/edit.ts';
import { PANEL_PROPS } from '../core/lint.ts';
import { parse } from '../core/parse.ts';
import { PANELS } from '../core/registry.ts';
import { KNOWN_SETTINGS } from '../core/settings.ts';

export type FromArgs = Record<string, string | boolean | string[]> & { _: string[] };

export const FROM_KINDS: string[] = ['git', 'files', 'sql', 'class', 'data', 'deps'];

/** folders a walk never enters */
const SKIP = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  'coverage',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
]);
const TS_RE = /\.(?:ts|tsx|mts|cts)$/;

const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

function git(dir: string, args: string[]): string {
  return execFileSync('git', ['-C', dir, ...args], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

const isDirectory = (path: string) => !!statSync(path, { throwIfNoEntry: false })?.isDirectory();

function isRepo(dir: string): boolean {
  try {
    return git(dir, ['rev-parse', '--is-inside-work-tree']).trim() === 'true';
  } catch {
    return false;
  }
}

/** every file under `dir`, relative to it, skipping build output and dependencies */
function walk(dir: string, keep: (path: string) => boolean = () => true): string[] {
  const out: string[] = [];
  const visit = (folder: string) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name)) {
          visit(path);
        }
      } else if (entry.isFile() && keep(path)) {
        out.push(relative(dir, path).split('\\').join('/'));
      }
    }
  };
  visit(dir);
  return out.sort();
}

function fromGit(args: FromArgs): ConvertResult {
  // the folder is optional: `yuhwa from git v1.0..HEAD` names revisions only
  const positional = args._.slice(2);
  const named = positional.length > 0 && isDirectory(positional[0]);
  const dir = named ? positional[0] : '.';
  if (!isRepo(dir)) {
    throw new Error(`from git: ${resolve(dir)} is not a git repository`);
  }
  const revs = named ? positional.slice(1) : positional;
  if (args.activity) {
    // commits per day over a year by default: the span a contribution grid shows
    const log = git(dir, ['log', '--format=%ad', '--date=short', `--since=${str(args.since) ?? '1.year'}`, ...revs]);
    return fromGitActivity(log, { title: str(args.title) ?? basename(resolve(dir)) });
  }
  const logArgs = ['log', '--date-order', `--format=${GIT_LOG_FORMAT}`, `--max-count=${str(args.max) ?? 40}`];
  if (str(args.since)) {
    logArgs.push(`--since=${str(args.since)}`);
  }
  logArgs.push(...(revs.length ? revs : args.all ? ['--all'] : ['--branches', '--tags', 'HEAD']));
  return fromGitLog(git(dir, logArgs), { title: str(args.title) ?? basename(resolve(dir)), main: str(args.main) });
}

function fromFolder(args: FromArgs): ConvertResult {
  const dir = args._[2] ?? '.';
  const repo = !args['no-git'] && isRepo(dir);
  const paths = repo
    ? git(dir, ['ls-files', '-co', '--exclude-standard', '--', '.']).split('\n').filter(Boolean)
    : walk(dir);
  const status = repo ? parseGitStatus(git(dir, ['status', '--porcelain', '-uall', '--', '.'])) : undefined;
  // git status paths are relative to the repository root, ls-files to the folder
  const prefix = repo ? git(dir, ['rev-parse', '--show-prefix']).trim() : '';
  const local = status
    ? Object.fromEntries(
        Object.entries(status)
          .filter(([path]) => path.startsWith(prefix))
          .map(([path, change]) => [path.slice(prefix.length), change]),
      )
    : undefined;
  let sizes: Record<string, number> | undefined;
  if (args.sizes) {
    sizes = {};
    for (const path of paths) {
      try {
        sizes[path] = statSync(join(dir, path)).size;
      } catch {
        // deleted in the work tree
      }
    }
  }
  const depth = str(args.depth) ?? '3';
  return fromFiles(paths, {
    title: str(args.title) ?? basename(resolve(dir)),
    status: local,
    sizes,
    depth: depth === 'all' ? undefined : Number(depth),
  });
}

function fromSchema(args: FromArgs, read: (file: string) => string): ConvertResult {
  const file = args._[2];
  if (!file) {
    throw new Error('from sql: missing schema file (a .sql dump, or - for stdin)');
  }
  return fromSql(read(file), { title: str(args.title) });
}

function fromClasses(args: FromArgs): ConvertResult {
  const inputs = args._.slice(2);
  const files: SourceFile[] = [];
  for (const input of inputs.length ? inputs : ['.']) {
    const paths = statSync(input).isDirectory()
      ? walk(input, (file) => TS_RE.test(file) && !file.endsWith('.d.ts')).map((file) => join(input, file))
      : [input];
    for (const path of paths) {
      files.push({ path: relative(process.cwd(), path).split('\\').join('/'), text: readFileSync(path, 'utf8') });
    }
  }
  if (!files.length) {
    throw new Error('from class: no .ts or .tsx files found');
  }
  return fromTypeScript(files, {
    title: str(args.title),
    exported: !!args.exported,
    associations: !args['no-assoc'],
  });
}

function fromData(args: FromArgs, read: (file: string) => string): ConvertResult {
  const file = args._[2];
  if (!file) {
    throw new Error('from data: missing file (a .csv, .tsv, .json or Markdown table, or - for stdin)');
  }
  const columns: Partial<Record<Role, string>> = {};
  for (const pair of [args.col ?? []].flat()) {
    const [role, header] = keyValue(pair) ?? [];
    if (!TABLE_ROLES.includes(role as Role) || !header) {
      throw new Error(`from data: --col takes role=Column, with role one of ${TABLE_ROLES.join(', ')}`);
    }
    columns[role as Role] = header;
  }
  const title = str(args.title) ?? (file === '-' ? undefined : basename(file, extname(file)));
  return fromTable(read(file), { as: str(args.as) as TableKind | undefined, type: str(args.type), title, columns });
}

/** the folders a workspace lists, from package.json `workspaces` or pnpm-workspace.yaml */
function workspaceDirs(dir: string, pkg: Record<string, unknown>): string[] {
  const workspaces = pkg.workspaces;
  let globs: string[] = Array.isArray(workspaces)
    ? workspaces
    : Array.isArray((workspaces as { packages?: unknown })?.packages)
      ? (workspaces as { packages: string[] }).packages
      : [];
  const yaml = join(dir, 'pnpm-workspace.yaml');
  if (!globs.length && statSync(yaml, { throwIfNoEntry: false })) {
    let inPackages = false;
    for (const line of readFileSync(yaml, 'utf8').split('\n')) {
      if (/^\S/.test(line)) {
        inPackages = /^packages\s*:/.test(line);
      } else if (inPackages) {
        const match = /^\s*-\s*['"]?([^'"#]+?)['"]?\s*(?:#.*)?$/.exec(line);
        if (match) {
          globs.push(match[1]);
        }
      }
    }
  }
  globs = globs.filter((glob) => !glob.startsWith('!'));
  const dirs: string[] = [];
  for (const glob of globs) {
    const deep = glob.endsWith('/**');
    const wildcard = deep || glob.endsWith('/*');
    const base = wildcard ? glob.replace(/\/\*\*?$/, '') : glob;
    if (!wildcard) {
      dirs.push(base);
      continue;
    }
    const visit = (folder: string) => {
      for (const entry of readdirSync(join(dir, folder), { withFileTypes: true })) {
        if (entry.isDirectory() && !SKIP.has(entry.name)) {
          dirs.push(join(folder, entry.name));
          if (deep) {
            visit(join(folder, entry.name));
          }
        }
      }
    };
    if (statSync(join(dir, base), { throwIfNoEntry: false })?.isDirectory()) {
      visit(base);
    }
  }
  return dirs;
}

function fromDeps(args: FromArgs): ConvertResult {
  const dir = args._[2] ?? '.';
  const rootPath = join(dir, 'package.json');
  if (!statSync(rootPath, { throwIfNoEntry: false })) {
    throw new Error(`from deps: no package.json in ${resolve(dir)}`);
  }
  const root: PackageFile = { path: 'package.json', text: readFileSync(rootPath, 'utf8') };
  const files = [root];
  let pkg: Record<string, unknown> = {};
  try {
    pkg = JSON.parse(root.text);
  } catch {
    // fromPackages reports it
  }
  for (const workspaceDir of workspaceDirs(dir, pkg)) {
    const path = join(dir, workspaceDir, 'package.json');
    if (statSync(path, { throwIfNoEntry: false })) {
      files.push({ path: join(workspaceDir, 'package.json').split('\\').join('/'), text: readFileSync(path, 'utf8') });
    }
  }
  return fromPackages(files, {
    title: str(args.title) ?? (typeof pkg.name === 'string' ? pkg.name : basename(resolve(dir))),
    external: !!args.external,
    production: !!args.production,
  });
}

/**
 * `--set key=value` (repeatable) and `--direction x`: options of the diagram
 * the importer drew. A key the panel takes goes into its header `[...]`, any
 * setting into a top-level line, and a panel style such as `color` into the
 * header again: `--set direction=left` turns a git panel, `--set theme=paper`
 * themes the whole page.
 */
/** a `key=value` flag argument, trimmed; undefined without `=` or a key */
export function keyValue(pair: unknown): [string, string] | undefined {
  const [key, value] = String(pair).split(/=(.*)/s);
  return key.trim() && value !== undefined ? [key.trim(), value.trim()] : undefined;
}

export function applyOptions(source: string, args: FromArgs): string {
  const pairs: [string, string][] = [];
  if (str(args.direction)) {
    pairs.push(['direction', str(args.direction)!]);
  }
  for (const pair of [args.set ?? []].flat()) {
    const option = keyValue(pair);
    if (!option) {
      throw new Error(`from: --set takes key=value, got "${pair}"`);
    }
    pairs.push(option);
  }
  let out = source;
  for (const [key, value] of pairs) {
    const diagram = parse(out);
    // a panel's own option first, then a setting, then a style every panel takes
    const options = diagram.panels.filter((panel) => key in (PANELS.get(panel.kind)?.options ?? {}));
    const styled = KNOWN_SETTINGS.has(key) || !PANEL_PROPS.includes(key) ? [] : diagram.panels;
    const takers = options.length ? options : styled;
    if (takers.length) {
      for (const panel of takers) {
        out = setProp(out, { kind: 'panel', id: panel.id }, key, value);
      }
    } else if (KNOWN_SETTINGS.has(key)) {
      out = setSetting(out, key, value);
    } else {
      const kinds = [...new Set(diagram.panels.map((panel) => panel.kind))];
      throw new Error(
        `from: --set ${key} is not a setting${kinds.length ? ` or an option of the ${kinds.join(', ')} panel` : ''}`,
      );
    }
  }
  return out;
}

/** runs the importer for `args._[1]`, then applies `--set` and `--direction` */
export function runFrom(args: FromArgs, read: (file: string) => string): ConvertResult {
  const result = convertFrom(args, read);
  return { ...result, source: applyOptions(result.source, args) };
}

function convertFrom(args: FromArgs, read: (file: string) => string): ConvertResult {
  const kind = args._[1];
  if (kind === 'git') {
    return fromGit(args);
  }
  if (kind === 'files') {
    return fromFolder(args);
  }
  if (kind === 'sql') {
    return fromSchema(args, read);
  }
  if (kind === 'class') {
    return fromClasses(args);
  }
  if (kind === 'data') {
    return fromData(args, read);
  }
  if (kind === 'deps') {
    return fromDeps(args);
  }
  throw new Error(
    kind
      ? `from: unknown kind "${kind}" (use ${FROM_KINDS.join(', ')})`
      : `from: missing kind (${FROM_KINDS.join(', ')})`,
  );
}

/** an `-o` that names a picture rather than source */
export const rendersTo = (outputPath: string | undefined): boolean =>
  !!outputPath && /\.(?:svg|png|html?|txt)$/i.test(extname(outputPath));
