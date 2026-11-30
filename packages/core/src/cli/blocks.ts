/**
 * Finds the diagrams in a Markdown page for `yuhwa check` and `yuhwa render`:
 * fenced blocks in one of `languages` and the `<!--yuhwa name … -->` comments
 * that `yuhwa md` writes. Fences in other languages are skipped whole, so a
 * ```markdown fence that shows a yuhwa block is not checked.
 */
import { COMMENT_OPEN } from '../markdown.ts';

/** fence languages read by default; `--lang` overrides them */
export const MD_LANGUAGES: string[] = ['yuhwa', 'yu'];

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
  source: string;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)(.*)$/;

export function pageBlocks(md: string, languages: string[] = MD_LANGUAGES): PageBlock[] {
  const lines = md.split('\n');
  const blocks: PageBlock[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\r$/, '');
    let close: (l: string) => boolean;
    let lang: string;
    let meta = '';
    let m = line.match(FENCE);
    if (m) {
      const fence = m[1];
      // CommonMark: the closing fence uses the same char, at least as many
      const closer = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}\\s*$`);
      close = (l) => closer.test(l);
      lang = m[2];
      meta = m[3].trim();
    } else if ((m = line.match(COMMENT_OPEN))) {
      close = (l) => l.trim() === '-->';
      lang = 'comment';
      meta = m[1] ?? '';
    } else continue;
    let j = i + 1;
    while (j < lines.length && !close(lines[j].replace(/\r$/, ''))) j++;
    if (j >= lines.length) break; // unterminated: the rest of the page is inside it
    // `no-render` fences show source only (often a fragment); the docs integrations skip them too
    const wanted = lang === 'comment' || (languages.includes(lang) && !/(^|\s)no-render(\s|$)/.test(meta));
    if (wanted) {
      const name = meta.split(/\s+/).find((w) => w && w !== 'no-code');
      blocks.push({
        index: blocks.length,
        lang,
        ...(name ? { name } : {}),
        line: i + 1,
        source: lines.slice(i + 1, j).join('\n'),
      });
    }
    i = j;
  }
  return blocks;
}

/** parses `--lang yuhwa,yu` */
export function parseLanguages(v: unknown): string[] {
  if (typeof v !== 'string') return MD_LANGUAGES;
  const langs = v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!langs.length) throw new Error('--lang: give at least one fence language, e.g. --lang yuhwa,yu');
  return langs;
}
