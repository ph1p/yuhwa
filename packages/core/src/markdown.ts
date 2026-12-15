/**
 * Markdown integration.
 *
 * Diagrams live in Markdown as HTML comments, so the source stays next to the
 * docs but is invisible when rendered:
 *
 *   <!--yuhwa checkout
 *   a -> b
 *   -->
 *   ![checkout](diagrams/checkout.svg)
 *
 * Fenced ```yuhwa (or ```yu) blocks are converted to that form on the first
 * run. `<!--yu name` opens a comment block too.
 * The image line right after a block is inserted or kept up to date.
 * A ```yuhwa file="arch.yu" fence draws that file and stays a fence.
 */
import { renderSides, type DiagramOptions, type ViewOptions } from './api.ts';
import { isYuhwaPath, joinPath } from './core/path.ts';

export interface MdBlock {
  index: number;
  name: string;
  source: string;
  kind: 'comment' | 'fence';
  /** the diagram file a ```yuhwa file="..." fence draws, as written */
  file?: string;
  /** line range [start, end] (inclusive) of the block itself */
  start: number;
  end: number;
  /** line range of the generated image reference, if present */
  image?: [number, number];
}

/** the diagram options every block shares, plus what the Markdown output needs */
export interface MdOptions extends DiagramOptions, Pick<ViewOptions, 'darkTheme'> {
  /** directory for SVGs, relative to the markdown file (default "diagrams") */
  outDir?: string;
  /** used to name unnamed blocks: <baseName>-<n> */
  baseName?: string;
  /**
   * A dark image and a `<picture>` for every block (default true): a theme
   * pair (`theme: sepia, ocean`) draws its dark side, a block without a theme
   * draws midnight. `false` writes one image per block.
   */
  darkTheme?: boolean;
  /** keep ```yuhwa and ```yu fences instead of converting them to comments */
  keepFences?: boolean;
  /** path of the markdown file; imports in blocks resolve against its folder */
  file?: string;
  /**
   * Link each image to this URL, such as a page that pans and zooms the
   * diagram (`yuhwa md --view`). Gets the block's source.
   */
  view?: (source: string) => string;
}

export interface MdResult {
  markdown: string;
  files: { path: string; svg: string }[];
  blocks: MdBlock[];
  diagnostics: { block: string; line: number; message: string; severity: string }[];
}

/** fence languages that hold a diagram */
export const MD_LANGUAGES: string[] = ['yuhwa', 'yu'];
// longest first, so `<!--yuhwa` is not read as `yu` plus a name
const LANG = [...MD_LANGUAGES].sort((left, right) => right.length - left.length).join('|');
/** `<!--yuhwa name` or `<!--yu name` */
const COMMENT_OPEN = new RegExp(`^<!--\\s*(?:${LANG})(?:\\s+([\\w.-]+))?\\s*$`);

/** whether `file` is a Markdown page, by its extension */
export const isMarkdown = (file: string): boolean => /\.(md|mdx|markdown)$/i.test(file);

export interface PageBlock {
  /** position among the page's diagrams, from 0 (the `--block` number) */
  index: number;
  /** fence language, or `comment` for a `<!--yuhwa -->` block */
  lang: string;
  /** name from the fence or comment line (```yuhwa checkout) */
  name?: string;
  /** 1-based line of the opening fence; source line n is page line `line + n` */
  line: number;
  /** 1-based line of the closing fence or `-->` */
  end: number;
  source: string;
  /** the rest of the fence line after the language (```yuhwa checkout zoom) */
  meta?: string;
}

/** `file="path"` (or `file='path'`, `file=path`) in a fence's meta */
export function fenceFile(meta: string | null | undefined): string | undefined {
  const match = /(?:^|\s)file=(?:"([^"]*)"|'([^']*)'|(\S+))/.exec(meta ?? '');
  return match ? (match[1] ?? match[2] ?? match[3]) : undefined;
}

/** fence flags that are not a block name */
const FLAGS = new Set(['no-code', 'zoom', 'no-zoom']);
const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)(.*)$/;

/**
 * The diagrams of a Markdown page: fenced blocks in one of `languages` and
 * `<!--yuhwa name … -->` (or `<!--yu`) comments. Fences in other languages are
 * skipped whole, so a ```markdown fence that shows a yuhwa block is left alone.
 */
export function pageBlocks(md: string, languages: string[] = MD_LANGUAGES): PageBlock[] {
  const lines = md.split('\n');
  const blocks: PageBlock[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\r$/, '');
    let close: (text: string) => boolean;
    let lang: string;
    let meta = '';
    let match = line.match(FENCE);
    if (match) {
      const fence = match[1];
      // CommonMark: the closing fence uses the same char, at least as many
      const closer = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}\\s*$`);
      close = (text) => closer.test(text);
      lang = match[2];
      meta = match[3].trim();
    } else if ((match = line.match(COMMENT_OPEN))) {
      close = (text) => text.trim() === '-->';
      lang = 'comment';
      meta = match[1] ?? '';
    } else {
      continue;
    }
    let j = i + 1;
    while (j < lines.length && !close(lines[j].replace(/\r$/, ''))) {
      j++;
    }
    if (j >= lines.length) {
      break;
    } // unterminated: the rest of the page is inside it
    // `no-render` fences show source only (often a fragment); the docs integrations skip them too
    const wanted = lang === 'comment' || (languages.includes(lang) && !/(^|\s)no-render(\s|$)/.test(meta));
    if (wanted) {
      const name = meta.split(/\s+/).find((word) => /^[\w.-]+$/.test(word) && !FLAGS.has(word));
      blocks.push({
        index: blocks.length,
        lang,
        ...(name ? { name } : {}),
        ...(lang !== 'comment' && meta ? { meta } : {}),
        line: i + 1,
        end: j + 1,
        source: lines
          .slice(i + 1, j)
          .map((sourceLine) => sourceLine.replace(/\r$/, ''))
          .join('\n'),
      });
    }
    i = j;
  }
  return blocks;
}

function imageRef(name: string, lightPath: string, darkPath?: string, href?: string): string {
  if (darkPath) {
    const picture = `<picture><source media="(prefers-color-scheme: dark)" srcset="${darkPath}"><img alt="${name}" src="${lightPath}"></picture>`;
    return href ? `<a href="${href.replace(/"/g, '%22')}">${picture}</a>` : picture;
  }
  return href ? `[![${name}](${lightPath})](${href})` : `![${name}](${lightPath})`;
}

/** an image reference without the link `view` wraps it in */
const unlinked = (ref: string) =>
  ref.match(/^\[(!\[[^\]]*\]\([^)]*\))\]\([^)]*\)$/)?.[1] ??
  ref.match(/^<a href="[^"]*">(<picture>.*<\/picture>)<\/a>$/)?.[1] ??
  ref;

export function findBlocks(md: string, baseName = 'diagram', outDir = 'diagrams'): MdBlock[] {
  const lines = md.split('\n');
  const used = new Set<string>();
  return pageBlocks(md).map(({ index, name, source, lang, line, end, meta }) => {
    let blockName = name ?? `${baseName}-${index + 1}`;
    while (used.has(blockName)) {
      blockName += '-' + (index + 1);
    }
    used.add(blockName);
    const block: MdBlock = {
      index,
      name: blockName,
      source,
      kind: lang === 'comment' ? 'comment' : 'fence',
      ...(fenceFile(meta) !== undefined ? { file: fenceFile(meta) } : {}),
      start: line - 1,
      end: end - 1,
    };
    // generated image: next non-blank line
    let imageLine = block.end + 1;
    while (imageLine < lines.length && lines[imageLine].trim() === '' && imageLine <= block.end + 1) {
      imageLine++;
    }
    const candidate = unlinked(lines[imageLine]?.trim() ?? '');
    const path = inDir(outDir, `${blockName}.svg`);
    if (
      candidate === imageRef(blockName, path) ||
      candidate === imageRef(blockName, path, inDir(outDir, `${blockName}.dark.svg`))
    ) {
      block.image = [imageLine, imageLine];
    }
    return block;
  });
}

const inDir = (dir: string, file: string) => (dir ? dir.replace(/\/+$/, '') + '/' + file : file);

const usesCrlf = (md: string) => md.includes('\r\n');
const toLf = (md: string) => md.replace(/\r\n/g, '\n');

export function processMarkdown(rawMd: string, opts: MdOptions = {}): MdResult {
  const crlf = usesCrlf(rawMd);
  const md = toLf(rawMd);
  const { outDir = 'diagrams', baseName, darkTheme, keepFences, view, ...diagramOpts } = opts;
  const blocks = findBlocks(md, baseName, outDir);
  const lines = md.split('\n');
  const files: MdResult['files'] = [];
  const diagnostics: MdResult['diagnostics'] = [];
  // edit bottom-up so line numbers stay valid
  for (const block of [...blocks].reverse()) {
    const drawn = blockSource(block, diagramOpts);
    if ('error' in drawn) {
      diagnostics.push({ block: block.name, line: 1, message: drawn.error, severity: 'error' });
      continue;
    }
    // each image draws one side: a block without a theme draws paper and midnight
    const { light, dark } = renderSides(drawn.source, { ...diagramOpts, file: drawn.file, darkTheme });
    for (const diagnostic of light.diagnostics) {
      diagnostics.push({
        block: block.name,
        line: diagnostic.line,
        message: diagnostic.message,
        severity: diagnostic.severity,
      });
    }
    const lightPath = inDir(outDir, `${block.name}.svg`);
    files.push({ path: lightPath, svg: light.svg + '\n' });
    // the viewer gets the text only, so a block with imports keeps a plain image
    const href = light.diagram.imports?.length ? undefined : view?.(drawn.source);
    let ref = imageRef(block.name, lightPath, undefined, href);
    if (dark) {
      const darkPath = inDir(outDir, `${block.name}.dark.svg`);
      files.push({ path: darkPath, svg: dark.svg + '\n' });
      ref = imageRef(block.name, lightPath, darkPath, href);
    }
    const replacement: string[] = [];
    // a file= fence stays: the comment form has no file, and the text belongs in the .yu file
    if (block.kind === 'fence' && !keepFences && block.file === undefined) {
      replacement.push(`<!--yuhwa ${block.name}`, ...block.source.split('\n'), '-->');
    } else {
      replacement.push(...lines.slice(block.start, block.end + 1));
    }
    replacement.push(ref);
    const end = block.image ? block.image[1] : block.end;
    lines.splice(block.start, end - block.start + 1, ...replacement);
  }
  files.reverse();
  const markdown = lines.join('\n');
  return { markdown: crlf ? markdown.replace(/\n/g, '\r\n') : markdown, files, blocks, diagnostics };
}

/**
 * The text a block draws and the path its imports resolve against: its own
 * text, or for a file= fence that file, read through `resolve` from the
 * Markdown file's folder.
 */
function blockSource(
  block: MdBlock,
  opts: Pick<MdOptions, 'file' | 'resolve'>,
): { source: string; file?: string } | { error: string } {
  if (block.file === undefined) {
    return { source: block.source, file: opts.file };
  }
  const path = joinPath(opts.file, block.file);
  if (!isYuhwaPath(path)) {
    return { error: `file="${block.file}" must be a .yu or .yuhwa file` };
  }
  let text: string | undefined;
  try {
    text = opts.resolve?.(path);
  } catch {
    text = undefined;
  }
  if (text === undefined) {
    return {
      error: opts.resolve
        ? `file="${block.file}" not found (${path})`
        : `file="${block.file}" needs a resolve option to read it`,
    };
  }
  return { source: text, file: path };
}

/** Replace the source of block `index` in a markdown document. */
export function replaceBlockSource(rawMd: string, index: number, source: string): string {
  const crlf = usesCrlf(rawMd);
  const md = toLf(rawMd);
  const block = findBlocks(md)[index];
  if (!block) {
    throw new Error(`No yuhwa block #${index}`);
  }
  const lines = md.split('\n');
  lines.splice(block.start + 1, block.end - block.start - 1, ...toLf(source).split('\n'));
  const markdown = lines.join('\n');
  return crlf ? markdown.replace(/\n/g, '\r\n') : markdown;
}
