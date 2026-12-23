/** Mermaid source lines: the flowchart header, comments, front matter and indented body lines. */
import { type Line, cleanLabel } from './util.ts';

/** a flowchart header; statements may follow it after a `;` (`graph TD; A-->B`) */
export const HEADER_RE: RegExp = /^\s*(graph|flowchart)\b(?:\s*(TD|TB|BT|RL|LR))?\s*(?:;.*)?$/i;
/** number of lines taken by a leading `---` ... `---` front matter block (0 when none) */
export function frontMatterLines(lines: string[]): number {
  const first = lines.findIndex((line) => line.trim());
  if (first < 0 || lines[first].trim() !== '---') {
    return 0;
  }
  const end = lines.findIndex((line, i) => i > first && line.trim() === '---');
  return end < 0 ? 0 : end + 1;
}

const COMMENT_RE = /%%.*$/;
const FRONT_MATTER_TITLE_RE = /^\s*title\s*:\s*(.+)$/;

export function stripComment(line: string): string {
  return line.replace(COMMENT_RE, '');
}

/** the `title:` of the front matter block, if any */
export function frontMatterTitle(lines: string[]): string | undefined {
  let title: string | undefined;
  for (let i = 0; i < frontMatterLines(lines); i++) {
    const match = lines[i].match(FRONT_MATTER_TITLE_RE);
    if (match) {
      title = cleanLabel(match[1]);
    }
  }
  return title;
}

/**
 * The non-blank lines from `start` on, without comments, with their indent
 * width. Runs of blanks outside double quotes become one space, as Mermaid
 * draws them, so the converters never see a long run. A string may span lines.
 */
export function bodyLines(lines: string[], start: number): Line[] {
  const body: Line[] = [];
  let inQuotes = false;
  for (let i = start; i < lines.length; i++) {
    const code = stripComment(lines[i]).trimEnd();
    const trimmed = code.trim();
    if (!trimmed) {
      continue;
    }
    const parts = trimmed.split('"').map((part, index) => {
      if (index > 0) {
        inQuotes = !inQuotes;
      }
      return inQuotes ? part : part.replace(/\s+/g, ' ');
    });
    const lead = code.match(/^\s*/)![0];
    body.push({ text: parts.join('"'), line: i + 1, indent: lead.replace(/\t/g, '    ').length });
  }
  return body;
}
