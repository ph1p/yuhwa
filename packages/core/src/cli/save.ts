import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { KIT_FILE } from '../core/path.ts';
import { diskResolve } from '../integrations/node.ts';
import { processMarkdown, replaceBlockSource } from '../markdown.ts';

/** a kit the editor starts in the diagram's folder or one below it */
const isNewKit = (name: string): boolean =>
  name.split('/').pop() === KIT_FILE && name.split('/').every((part) => part !== '' && part !== '..');

export function saveEditorFiles(
  file: string,
  mainName: string,
  block: number | undefined,
  loaded: ReadonlySet<string>,
  update: { source?: string; files?: Record<string, string> },
): string[] {
  const base = dirname(resolve(file));
  const entries = Object.entries(update.files ?? {});
  for (const [name, text] of entries) {
    if (name !== mainName && !loaded.has(name) && !isNewKit(name)) {
      throw new Error(`${name} is not part of this diagram`);
    }
    if (typeof text !== 'string') {
      throw new Error(`invalid contents for ${name}`);
    }
  }
  const written: string[] = [];
  for (const [name, text] of entries) {
    if (name === mainName) {
      continue;
    }
    const path = join(base, name);
    if (!existsSync(path) || readFileSync(path, 'utf8') !== text) {
      writeFileSync(path, text);
      written.push(name);
    }
  }
  const source = update.files?.[mainName] ?? update.source;
  const previous = readFileSync(file, 'utf8');
  let next = previous;
  if (block === undefined) {
    next = source ?? previous;
  } else {
    const md = source === undefined ? previous : replaceBlockSource(previous, block, source);
    if (md === previous && !written.length && update.source === undefined) {
      return written;
    }
    const result = processMarkdown(md, {
      baseName: basename(file, extname(file)).toLowerCase(),
      resolve: diskResolve,
      file,
    });
    for (const asset of result.files) {
      const path = join(base, asset.path);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, asset.svg);
    }
    next = result.markdown;
  }
  if (next !== previous) {
    writeFileSync(file, next);
    written.push(mainName);
  }
  return written;
}
