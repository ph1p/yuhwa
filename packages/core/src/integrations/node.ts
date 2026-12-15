/** Node-only helper for the CLI and build-time integrations: `import` reads from disk. */
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve as resolvePath, sep } from 'node:path';
import { isYuhwaPath, nearestKit } from '../core/path.ts';
import type { SharedOptions } from '../core/state.ts';
import { changedAt, projectConfigFor, usePluginsNear, withShared } from './plugins.ts';
import {
  blockMessage,
  errorFigure,
  fenceFile,
  fenceOutput,
  fenceZoom,
  renderFigure,
  type BlockInfo,
  type Figure,
  type YuhwaDocsOptions,
} from './figure.ts';

/** Reads an `import "..."` target from disk; like `parse`, only `.yu` files. */
export function diskResolve(path: string): string | undefined {
  if (!isYuhwaPath(path)) {
    return undefined;
  }
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
}

/** the real path, so a symlink inside the root cannot point out of it; a missing file resolves its folder */
const real = (path: string): string => {
  try {
    return realpathSync(path);
  } catch {
    const up = dirname(path);
    return up === path ? path : join(real(up), basename(path));
  }
};

const inside = (root: string, path: string) => {
  const relativePath = relative(real(root), real(path));
  return relativePath === '' || (!relativePath.startsWith('..') && !isAbsolute(relativePath));
};

// markdown file -> the diagram files its blocks read, for dev servers without
// a page dependency API (Astro): they re-render the pages using a changed file
const pageFiles = new Map<string, Set<string>>();
const trackers = new Set<(files: string[]) => void>();
const watched = new Set<string>();

/** records the diagram files a markdown file read, replacing the last render's list */
export function trackPage(page: string, files: Iterable<string>): void {
  const set = new Set(files);
  if (!set.size) {
    pageFiles.delete(resolvePath(page));
    return;
  }
  pageFiles.set(resolvePath(page), set);
  const added = [...set].filter((file) => !watched.has(file));
  if (!added.length) {
    return;
  }
  for (const file of added) {
    watched.add(file);
  }
  for (const tracker of trackers) {
    tracker(added);
  }
}

/** the markdown files whose blocks read `file` */
export function pagesUsing(file: string): string[] {
  if (!isYuhwaPath(file)) {
    return [];
  }
  const absolute = resolvePath(file);
  return [...pageFiles].filter(([, files]) => files.has(absolute)).map(([page]) => page);
}

/** calls `fn` with every diagram file tracked so far, then with each newly tracked one, so a watcher can add them; returns the unsubscribe */
export function onTrack(fn: (files: string[]) => void): () => void {
  trackers.add(fn);
  if (watched.size) {
    fn([...watched]);
  }
  return () => trackers.delete(fn);
}

/**
 * Reads the diagrams one render asks for: from disk, or through
 * `opts.resolve`. `files` collects every diagram file asked for, found or
 * not, so hosts can watch them. With `root` set, a path outside it reads as
 * missing and lands in `outside`.
 */
export function diagramReader(opts: Pick<YuhwaDocsOptions, 'resolve' | 'root'>): {
  resolve: (target: string) => string | undefined;
  files: Set<string>;
  outside: string[];
  root: string | undefined;
} {
  const disk = opts.resolve ?? diskResolve;
  const files = new Set<string>();
  // a file imported twice in one render is read once
  const reads = new Map<string, string | undefined>();
  const read = (target: string) => {
    if (isYuhwaPath(target)) {
      files.add(resolvePath(target));
    }
    if (!reads.has(target)) {
      reads.set(target, disk(target));
    }
    return reads.get(target);
  };
  const root = opts.root === undefined ? undefined : resolvePath(opts.root);
  const outside: string[] = [];
  const limited = root
    ? (target: string) => {
        if (inside(root, resolvePath(target))) {
          return read(target);
        }
        outside.push(target);
        return undefined;
      }
    : read;
  // kit reads are kept per `disk`, so every render shares them
  const resolve = Object.assign(limited, { base: disk });
  return { resolve, files, outside, root };
}

/** The note an error gets when imports were refused for leaving `root`. */
export function outsideNote(outside: string[], root: string | undefined): string {
  return outside.length ? `\n  outside the root folder (${root}): ${[...new Set(outside)].join(', ')}` : '';
}

/**
 * Renders one fenced block for the markdown integrations. With
 * `file="path"` in `meta` the diagram comes from that file: the path resolves
 * against the markdown file (or `root` when it starts with `/` or the
 * markdown file is unknown), and its imports resolve against the diagram file.
 * With `root` set, the file and every import must stay inside it.
 * `files` lists the diagram files the block read, for dev servers to watch.
 */
export function renderBlock(
  body: string,
  meta: string | null | undefined,
  opts: YuhwaDocsOptions,
  at: BlockInfo,
): Figure & { files: string[] } {
  const { resolve, files, outside, root } = diagramReader(opts);
  const fail = (message: string): Figure & { files: string[] } => ({
    ...errorFigure(blockMessage(message, at), opts),
    files: [...files],
  });

  const name = fenceFile(meta);
  let source = body;
  let block = at;
  if (name !== undefined) {
    const base =
      name.startsWith('/') && root ? root : at.file ? dirname(resolvePath(at.file)) : (root ?? process.cwd());
    const path = resolvePath(base, name.startsWith('/') && root ? `.${name}` : name);
    if (!isYuhwaPath(path)) {
      return fail(`file="${name}" must be a .yu or .yuhwa file`);
    }
    if (root && !inside(root, path)) {
      return fail(`file="${name}" is outside the root folder (${root})`);
    }
    let text: string | undefined;
    try {
      text = resolve(path);
    } catch {
      text = undefined;
    }
    if (text === undefined) {
      return fail(`file="${name}" not found (${path})`);
    }
    // a host may fill the block with the file's text itself (Rspress)
    const own = body.trim();
    if (own && own !== text.trim()) {
      console.warn(blockMessage(`file="${name}" is set, so the block's own text is ignored`, at));
    }
    source = text;
    block = { ...at, diagram: path };
  }

  try {
    const file = block.diagram ?? block.file;
    usePluginsNear(file);
    // an edited config renders the block again
    const config = projectConfigFor(file)?.file;
    if (config) {
      files.add(config);
    }
    const figure = renderFigure(
      source,
      { ...sharedFor(opts, file), zoom: fenceZoom(meta, opts), output: fenceOutput(meta, opts), resolve },
      block,
    );
    return { ...figure, files: [...files] };
  } catch (error) {
    // an import outside the root reads as "not found"; say why
    (error as Error).message += outsideNote(outside, root);
    throw error;
  }
}

/** The kit a diagram gets, like the CLI: the one given, none with `false`, else the nearest to `file`. */
export function kitFor(
  kit: string | string[] | false | undefined,
  file: string | undefined,
): string | string[] | false | undefined {
  return kit === false ? false : (kit ?? findKit(file));
}

/**
 * What a diagram at `file` shares, under what `opts` sets: the nearest project
 * config's settings, variables, classes and themes, and a kit (the one `opts`
 * gives, none with `false`, else the config's, else the nearest `yuhwa.kit.yu`).
 */
export function sharedFor<T extends SharedOptions>(opts: T, file: string | undefined): T & SharedOptions {
  const merged = withShared(opts, projectConfigFor(file)?.shared ?? {});
  return { ...merged, kit: kitFor(merged.kit, file) };
}

/** `findKit` answers by file, kept while every folder the walk looked in is unchanged */
const kitsFound = new Map<string, { kit: string | undefined; dirs: Map<string, number> }>();

/**
 * The `yuhwa.kit.yu` nearest to a file (or to the current folder), looking up
 * to the repository root. The kit itself has none.
 */

export function findKit(file: string | undefined): string | undefined {
  // the walk uses `/`, which Node's file functions take on every platform
  const from = (file ? resolvePath(file) : process.cwd() + sep).split(sep).join('/');
  const kept = kitsFound.get(from);
  if (kept && [...kept.dirs].every(([dir, time]) => changedAt(dir) === time)) {
    return kept.kit;
  }
  const dirs = new Map<string, number>();
  const exists = (path: string) => {
    const dir = path.slice(0, path.lastIndexOf('/') + 1);
    if (!dirs.has(dir)) {
      dirs.set(dir, changedAt(dir));
    }
    return existsSync(path);
  };
  const found = nearestKit(from, exists, (dir) => exists(dir + '.git'));
  const kit = found && resolvePath(found);
  kitsFound.set(from, { kit, dirs });
  return kit;
}
