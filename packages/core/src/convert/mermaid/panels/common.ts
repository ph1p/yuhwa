/** Shared by the Mermaid panel converters: titles, sections, options and detail rows. */
import { type Ctx, type Line, readLines, q, titleOf } from '../util.ts';

export interface TitleState {
  title?: string;
}

export const SECTION_RE: RegExp = /^section\s+(.*)$/;

/** a title line, else the front matter title */
function takeTitle(l: Line, state: TitleState): boolean {
  const t = titleOf(l.text);
  if (t === undefined) {
    return false;
  }
  state.title = t;
  return true;
}

/**
 * Hands every statement that is neither shared (comments, accessibility) nor a
 * title line to `read`, and warns about each one `read` does not recognise.
 */
export function readStatements(lines: Line[], ctx: Ctx, state: TitleState, read: (l: Line) => boolean): void {
  readLines({ lines, index: 0 }, ctx, (l) => takeTitle(l, state) || read(l));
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

const ATTR_RE = /(\w+)\s*:\s*("[^"]*"|\S+)/g;

/** `key: value` and `key: "quoted value"` pairs */
export function attrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(ATTR_RE)) {
    out[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
  return out;
}

/** a chart row label, quoted when it would confuse the row syntax */
export const chartLabel = (s: string): string => (/[[\]:]|^"/.test(s) ? q(s) : s);
