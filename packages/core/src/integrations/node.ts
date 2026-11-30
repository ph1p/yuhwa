/** Node-only helper for the CLI and build-time integrations: `import` reads from disk. */
import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve as resolvePath } from 'node:path';
import { isYuhwaPath } from '../core/parse.ts';
import {
  blockMessage,
  errorFigure,
  fenceFile,
  fenceZoom,
  renderFigure,
  type BlockInfo,
  type Figure,
  type YuhwaDocsOptions,
} from './figure.ts';

/** Reads an `import "..."` target from disk; like `parse`, only `.yu` files. */
export function diskResolve(path: string): string | undefined {
  if (!isYuhwaPath(path)) return undefined;
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
}

const inside = (root: string, path: string) => {
  const rel = relative(root, path);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
};

/**
 * Renders one fenced block for the markdown integrations. With
 * `file="path"` in `meta` the diagram comes from that file: the path resolves
 * against the markdown file (or `root` when it starts with `/` or the
 * markdown file is unknown), and its imports resolve against the diagram file.
 * With `root` set, the file and every import must stay inside it.
 */
export function renderBlock(
  body: string,
  meta: string | null | undefined,
  opts: YuhwaDocsOptions,
  at: BlockInfo,
): Figure {
  const read = opts.resolve ?? diskResolve;
  const root = opts.root === undefined ? undefined : resolvePath(opts.root);
  const outside: string[] = [];
  const resolve = root
    ? (p: string) => {
        if (inside(root, resolvePath(p))) return read(p);
        outside.push(p);
        return undefined;
      }
    : read;
  const fail = (message: string) => errorFigure(blockMessage(message, at), opts);

  const name = fenceFile(meta);
  let source = body;
  let block = at;
  if (name !== undefined) {
    const base =
      name.startsWith('/') && root ? root : at.file ? dirname(resolvePath(at.file)) : (root ?? process.cwd());
    const path = resolvePath(base, name.startsWith('/') && root ? `.${name}` : name);
    if (!isYuhwaPath(path)) return fail(`file="${name}" must be a .yu or .yuhwa file`);
    if (root && !inside(root, path)) return fail(`file="${name}" is outside the root folder (${root})`);
    let text: string | undefined;
    try {
      text = read(path);
    } catch {
      text = undefined;
    }
    if (text === undefined) return fail(`file="${name}" not found (${path})`);
    if (body.trim()) console.warn(blockMessage(`file="${name}" is set, so the block's own text is ignored`, at));
    source = text;
    block = { ...at, diagram: path };
  }

  try {
    return renderFigure(source, { ...opts, ...fenceZoom(meta, opts), resolve }, block);
  } catch (e) {
    // an import outside the root reads as "not found"; say why
    if (outside.length)
      (e as Error).message += `\n  outside the root folder (${root}): ${[...new Set(outside)].join(', ')}`;
    throw e;
  }
}
