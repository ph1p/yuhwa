/** Shared by the Mermaid panel converters: titles, sections, options and detail rows. */
import { type Ctx, type Line, readLines, quote, quoteIf, titleOf } from '../util.ts';

export interface TitleState {
  title?: string;
}

export const SECTION_RE: RegExp = /^section\s+(.*)$/;

/** a title line, else the front matter title */
function takeTitle(statement: Line, state: TitleState): boolean {
  const title = titleOf(statement.text);
  if (title === undefined) {
    return false;
  }
  state.title = title;
  return true;
}

/**
 * Hands every statement that is neither shared (comments, accessibility) nor a
 * title line to `read`, and warns about each one `read` does not recognise.
 */
export function readStatements(lines: Line[], ctx: Ctx, state: TitleState, read: (statement: Line) => boolean): void {
  readLines({ lines, index: 0 }, ctx, (statement) => takeTitle(statement, state) || read(statement));
}

/** `head [a, b]`, or just `head` without options */
export function withOptions(head: string, options: string[]): string {
  return options.length ? `${head} [${options.join(', ')}]` : head;
}

/** pushes each non-empty detail as an indented `  detail` row */
export function pushDetails(body: string[], details: string[]): void {
  for (const detail of details.filter(Boolean)) {
    body.push(`  ${detail}`);
  }
}

const ATTR_RE = /([\w-]+)\s*:\s*("[^"]*"|\S+)/g;

/** `key: value` and `key: "quoted value"` pairs */
export function attrs(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const match of text.matchAll(ATTR_RE)) {
    out[match[1]] = match[2].replace(/^"(.*)"$/, '$1');
  }
  return out;
}

/** an entry of an `axes:` list, quoted when it would split the list */
export const axisLabel = (label: string): string => quoteIf(label, /[,[\]:"]/);

/** a chart row label, quoted when it would confuse the row syntax */
export const chartLabel = (label: string): string => (/[[\]:]|^"/.test(label) ? quote(label) : label);
