import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { KIT_FILE } from '../core/path.ts';
import { diskResolve, sharedFor } from '../integrations/node.ts';
import { findBlocks, processMarkdown, replaceBlockSource } from '../markdown.ts';

/** a kit the editor starts in the diagram's folder or one below it */
const isNewKit = (name: string) =>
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
    next = renderedPage(md, file, base) ?? md;
  }
  if (next !== previous) {
    writeFileSync(file, next);
    written.push(mainName);
  }
  return written;
}

/**
 * A page that `yuhwa md` rendered (a block in a comment, or one with its
 * image after it) gets its images drawn again, in the form it has: fences
 * stay fences, and pages drawn with `--no-dark` keep one image per block.
 * Undefined for any other page: only its block's text changes there.
 */
function renderedPage(md: string, file: string, base: string): string | undefined {
  const lines = md.split('\n');
  const blocks = findBlocks(md, basename(file, extname(file)).toLowerCase());
  const images = blocks.flatMap((block) => (block.image ? [lines[block.image[0]]] : []));
  if (!images.length && !blocks.some((block) => block.kind === 'comment')) {
    return undefined;
  }
  const result = processMarkdown(md, {
    ...sharedFor({}, file),
    baseName: basename(file, extname(file)).toLowerCase(),
    resolve: diskResolve,
    file,
    keepFences: true,
    darkTheme: !images.length || images.some((image) => image.includes('<picture>')),
  });
  for (const asset of result.files) {
    const path = join(base, asset.path);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, asset.svg);
  }
  return result.markdown;
}
