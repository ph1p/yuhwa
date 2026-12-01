/** `--lang` for the commands that read Markdown pages */
import { MD_LANGUAGES } from '../markdown.ts';

/** parses `--lang yuhwa,yu` */
export function parseLanguages(v: unknown): string[] {
  if (typeof v !== 'string') {
    return MD_LANGUAGES;
  }
  const langs = v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!langs.length) {
    throw new Error('--lang: give at least one fence language, e.g. --lang yuhwa,yu');
  }
  return langs;
}
