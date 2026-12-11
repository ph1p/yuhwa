/** `--lang` for the commands that read Markdown pages */
import { MD_LANGUAGES } from '../markdown.ts';

/** parses `--lang yuhwa,yu` */
export function parseLanguages(value: unknown): string[] {
  if (typeof value !== 'string') {
    return MD_LANGUAGES;
  }
  const langs = value
    .split(',')
    .map((lang) => lang.trim())
    .filter(Boolean);
  if (!langs.length) {
    throw new Error('--lang: give at least one fence language, e.g. --lang yuhwa,yu');
  }
  return langs;
}
