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
 */
import { render } from './index.ts';

export interface MdBlock {
  index: number;
  name: string;
  source: string;
  kind: 'comment' | 'fence';
  /** line range [start, end] (inclusive) of the block itself */
  start: number;
  end: number;
  /** line range of the generated image reference, if present */
  image?: [number, number];
}

export interface MdOptions {
  /** directory for SVGs, relative to the markdown file (default "diagrams") */
  outDir?: string;
  /** used to name unnamed blocks: <baseName>-<n> */
  baseName?: string;
  /** also write a dark variant and emit a <picture> element */
  dark?: boolean;
  /** keep ```yuhwa and ```yu fences instead of converting them to comments */
  keepFences?: boolean;
  /** reads `import "..."` targets, see Options.resolve */
  resolve?: (path: string) => string | undefined;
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
// longest first, so `yuhwa` is not read as `yu` plus a name
const LANG = [...MD_LANGUAGES].sort((a, b) => b.length - a.length).join('|');
/** `<!--yuhwa name` or `<!--yu name` */
export const COMMENT_OPEN: RegExp = new RegExp(`^<!--\\s*(?:${LANG})(?:\\s+([\\w.-]+))?\\s*$`);
const FENCE_OPEN = new RegExp(`^(\`\`\`+|~~~+)\\s*(?:${LANG})(?:\\s+([\\w.-]+))?\\s*$`);
function imageRef(name: string, lightPath: string, darkPath?: string, href?: string): string {
  if (darkPath) {
    const pic = `<picture><source media="(prefers-color-scheme: dark)" srcset="${darkPath}"><img alt="${name}" src="${lightPath}"></picture>`;
    return href ? `<a href="${href.replace(/"/g, '%22')}">${pic}</a>` : pic;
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
  const blocks: MdBlock[] = [];
  const used = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m = line.match(COMMENT_OPEN);
    let kind: MdBlock['kind'];
    let closer: (l: string) => boolean;
    let name: string | undefined;
    if (m) {
      kind = 'comment';
      name = m[1];
      closer = (l) => l.trim() === '-->';
    } else if ((m = line.match(FENCE_OPEN))) {
      kind = 'fence';
      name = m[2];
      const fence = m[1];
      closer = (l) => l.trim() === fence;
    } else continue;
    let j = i + 1;
    while (j < lines.length && !closer(lines[j])) j++;
    if (j >= lines.length) break; // unterminated: leave alone
    const index = blocks.length;
    let n = name ?? `${baseName}-${index + 1}`;
    while (used.has(n)) n += '-' + (index + 1);
    used.add(n);
    const b: MdBlock = { index, name: n, source: lines.slice(i + 1, j).join('\n'), kind, start: i, end: j };
    // generated image: next non-blank line
    let k = j + 1;
    while (k < lines.length && lines[k].trim() === '' && k <= j + 1) k++;
    const candidate = unlinked(lines[k]?.trim() ?? '');
    const path = joinPath(outDir, `${n}.svg`);
    if (candidate === imageRef(n, path) || candidate === imageRef(n, path, joinPath(outDir, `${n}.dark.svg`)))
      b.image = [k, k];
    blocks.push(b);
    i = j;
  }
  return blocks;
}

const joinPath = (dir: string, file: string) => (dir ? dir.replace(/\/+$/, '') + '/' + file : file);

export function processMarkdown(md: string, opts: MdOptions = {}): MdResult {
  const outDir = opts.outDir ?? 'diagrams';
  const blocks = findBlocks(md, opts.baseName, outDir);
  const lines = md.split('\n');
  const files: MdResult['files'] = [];
  const diagnostics: MdResult['diagnostics'] = [];
  // edit bottom-up so line numbers stay valid
  for (const b of [...blocks].reverse()) {
    const io = { resolve: opts.resolve, file: opts.file };
    const light = render(b.source, io);
    for (const dg of light.diagnostics)
      diagnostics.push({ block: b.name, line: dg.line, message: dg.message, severity: dg.severity });
    const lightPath = joinPath(outDir, `${b.name}.svg`);
    files.push({ path: lightPath, svg: light.svg + '\n' });
    // the viewer gets the text only, so a block with imports keeps a plain image
    const href = light.diagram.imports?.length ? undefined : opts.view?.(b.source);
    let ref = imageRef(b.name, lightPath, undefined, href);
    if (opts.dark) {
      const dark = render(b.source, { ...io, theme: 'midnight' });
      const darkPath = joinPath(outDir, `${b.name}.dark.svg`);
      files.push({ path: darkPath, svg: dark.svg + '\n' });
      ref = imageRef(b.name, lightPath, darkPath, href);
    }
    const replacement: string[] = [];
    if (b.kind === 'fence' && !opts.keepFences) replacement.push(`<!--yuhwa ${b.name}`, ...b.source.split('\n'), '-->');
    else replacement.push(...lines.slice(b.start, b.end + 1));
    replacement.push(ref);
    const end = b.image ? b.image[1] : b.end;
    lines.splice(b.start, end - b.start + 1, ...replacement);
  }
  files.reverse();
  return { markdown: lines.join('\n'), files, blocks, diagnostics };
}

/** Replace the source of block `index` in a markdown document. */
export function replaceBlockSource(md: string, index: number, source: string): string {
  const b = findBlocks(md)[index];
  if (!b) throw new Error(`No yuhwa block #${index}`);
  const lines = md.split('\n');
  lines.splice(b.start + 1, b.end - b.start - 1, ...source.split('\n'));
  return lines.join('\n');
}
