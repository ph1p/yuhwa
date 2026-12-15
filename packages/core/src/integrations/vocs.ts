/**
 * Vocs: renders ```yuhwa fences in the pages at build time.
 *
 *   // docs/vocs.config.ts
 *   import { codeLangs, remarkYuhwa } from 'yuhwa/vocs';
 *   export default defineConfig({
 *     codeHighlight: { langs: codeLangs() },
 *     markdown: { remarkPlugins: [[remarkYuhwa, { darkTheme: 'midnight' }]] },
 *   });
 *
 *   // docs/styles.css
 *   @import 'yuhwa/style.css';
 *
 * Vocs runs the remark plugins twice. For the site, it first renames a fence
 * in a language it has no grammar for to `plaintext`, keeping the language
 * as the meta (```yuhwa file="a.yu" arrives as lang `plaintext`, meta
 * `yuhwa`). For the Markdown copies (llms.txt, "Copy page", "View as
 * Markdown") it runs them on the untouched fences and writes Markdown back.
 *
 * This plugin renders only the renamed blocks and reads their fence line
 * back from the page, so `file="..."`, `zoom` and `no-render` still work.
 * The Markdown copies keep the ```yuhwa fences.
 *
 * `codeLangs()` lists the languages Vocs should load grammars for, without
 * yuhwa: Vocs finds the fence languages in the pages, Shiki has no yuhwa
 * grammar, and a language with a grammar is not renamed.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { MD_LANGUAGES } from '../markdown.ts';
import baseRemark, { type YuhwaDocsOptions } from './remark.ts';

export type { YuhwaDocsOptions } from './figure.ts';

// structural mdast / vfile types, so the package does not depend on unified
interface Node {
  type: string;
  lang?: string | null;
  meta?: string | null;
  position?: { start: { offset?: number } };
  children?: Node[];
}

/** the language the renamed blocks get before the remark plugin renders them */
const RENAMED = 'yuhwa-vocs';

/** the fence line at `offset`, after the language: ```yuhwa file="a.yu" gives `file="a.yu"` */
function fenceMeta(page: string, offset: number | undefined, lang: string): string | undefined {
  if (offset === undefined) {
    return undefined;
  }
  const end = page.indexOf('\n', offset);
  const line = page.slice(offset, end < 0 ? undefined : end);
  const match = /^\s*(?:`{3,}|~{3,})\s*(\S+)(.*)$/.exec(line);
  return match && match[1] === lang ? match[2].trim() : undefined;
}

/**
 * The remark plugin for Vocs: renders the fences Vocs renamed to
 * `plaintext`, and leaves every other block alone.
 */
// `any` in the signature: unified's own Node and VFile types must be assignable
export default function remarkYuhwa(opts: YuhwaDocsOptions = {}): (tree: any, file?: any) => void {
  const languages = opts.languages ?? MD_LANGUAGES;
  const render = baseRemark({ ...opts, languages: [RENAMED] });
  return (tree: Node, file?: { value?: unknown }): void => {
    const page = String(file?.value ?? '');
    const renamed = new Map<Node, string>();
    const walk = (node: Node) => {
      for (const child of node.children ?? []) {
        if (child.type === 'code' && child.lang === 'plaintext' && child.meta && languages.includes(child.meta)) {
          renamed.set(child, child.meta);
          child.lang = RENAMED;
          child.meta = fenceMeta(page, child.position?.start.offset, child.meta) || null;
        } else {
          walk(child);
        }
      }
    };
    walk(tree);
    render(tree, file);
    // the blocks that stay code (no-render) go back to what Vocs made of them
    for (const [node, lang] of renamed) {
      if (node.type === 'code') {
        node.lang = 'plaintext';
        node.meta = lang;
      }
    }
  };
}

export { remarkYuhwa };

/** Vocs' own languages, the ones it loads when `codeHighlight.langs` is not set */
const VOCS_LANGS = [
  'ansi',
  'bash',
  'html',
  'js',
  'json',
  'jsx',
  'markdown',
  'md',
  'mdx',
  'plaintext',
  'rust',
  'sol',
  'solidity',
  'ts',
  'tsx',
  'zsh',
];

export interface CodeLangsOptions {
  /** the pages folder (default `docs/pages`, from the working folder, as Vocs has it) */
  pagesDir?: string;
  /** fence languages that hold a diagram, left out of the list (default `yuhwa`, `yu`) */
  languages?: string[];
}

/**
 * For `codeHighlight.langs`: Vocs' own languages and every fence language
 * the pages use, as Vocs would find them, without the diagram languages.
 */
export function codeLangs({ pagesDir = 'docs/pages', languages = MD_LANGUAGES }: CodeLangsOptions = {}): string[] {
  const dir = resolve(pagesDir);
  const langs = new Set(VOCS_LANGS);
  let files: string[] = [];
  try {
    files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((name) => /\.mdx?$/i.test(name));
  } catch {
    // no pages folder: Vocs' own languages
  }
  for (const name of files) {
    for (const match of readFileSync(join(dir, name), 'utf8').matchAll(/```(\w+)/g)) {
      langs.add(match[1].toLowerCase());
    }
  }
  for (const lang of languages) {
    langs.delete(lang);
  }
  return [...langs];
}
