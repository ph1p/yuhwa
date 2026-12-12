import type { Diagram } from '../types.ts';

export type Target = { kind: 'node' | 'edge' | 'group' | 'panel'; id: string };

/** the source's lines without their endings; `joinLines` writes them back with the source's own ending */
export const splitLines = (source: string): string[] => source.split(/\r?\n/);
export const eol = (source: string): string => (source.includes('\r\n') ? '\r\n' : '\n');
export const joinLines = (lines: string[], source: string): string => lines.join(eol(source));

/** implicit node: declare it near the top-level statements */
export function declare(source: string, lines: string[], diagram: Diagram, add: string[]): string {
  let at = diagram.layoutBlock ? diagram.layoutBlock[0] : lines.length;
  // keep the blank line that sets the layout block apart after the new lines
  if (diagram.layoutBlock && at > 1 && !lines[at - 1].trim() && lines[at - 2].trim()) {
    at--;
  }
  const insert = diagram.layoutBlock && at > 0 && lines[at - 1].trim() && lines[at].trim() ? [...add, ''] : add;
  if (!diagram.layoutBlock && lines[lines.length - 1] === '') {
    lines.splice(lines.length - 1, 0, ...insert);
  } else {
    lines.splice(at, 0, ...insert);
  }
  return joinLines(lines, source);
}

export const quote = (text: string): string =>
  `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t')}"`;

export const indentOf = (line: string): string => line.match(/^\s*/)![0];

/** the indentation of the lines between `open` and `close`: the least of them, or one step in from `open` */
export function innerIndent(lines: string[], open: number, close: number): string {
  const inner = lines.slice(open + 1, close).filter((line) => line.trim());
  return inner.length
    ? inner.map(indentOf).reduce((shortest, indent) => (indent.length < shortest.length ? indent : shortest))
    : indentOf(lines[open]) + '  ';
}
