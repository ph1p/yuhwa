/**
 * Line edits for bodies that are indented outlines (mind maps, fishbones):
 * a node's block is its line and every line down to its last descendant, so
 * moving or removing a node takes its subtree along.
 */

/** a node of an outline: its body line and the nodes nested under it */
export interface OutlineNode {
  line: number;
  children: OutlineNode[];
}

/** the body line index just past `n` and everything nested under it */
export function blockEnd(n: OutlineNode): number {
  let last = n;
  while (last.children.length) {
    last = last.children[last.children.length - 1];
  }
  return last.line + 1;
}

/** a line's indentation and bullet */
export const leadOf = (line: string): string => line.match(/^\s*(?:[-*+]\s+)?/)![0];

/**
 * `n` swapped with the sibling before (`up`) or after it, each with its
 * subtree, and the line `n` starts on afterwards; null at the end of the list
 */
export function moveBlock(
  body: string[],
  siblings: OutlineNode[],
  n: OutlineNode,
  up: boolean,
): { body: string[]; line: number } | null {
  const i = siblings.indexOf(n);
  const other = siblings[up ? i - 1 : i + 1];
  if (i < 0 || !other) {
    return null;
  }
  const [a, b] = up ? [other, n] : [n, other];
  // swap the neighbouring blocks [a..b) and [b..end of b)
  const first = body.slice(a.line, b.line);
  const second = body.slice(b.line, blockEnd(b));
  const out = [...body];
  out.splice(a.line, first.length + second.length, ...second, ...first);
  return { body: out, line: up ? a.line : a.line + second.length };
}

/** the body without `n` and its subtree */
export function removeBlock(body: string[], n: OutlineNode): string[] {
  const out = [...body];
  out.splice(n.line, blockEnd(n) - n.line);
  return out;
}

/** the indentation (and bullet) a new last child of `p` gets: its siblings', else one level in from `p` */
export function childLead(body: string[], p: OutlineNode): string {
  if (p.children.length) {
    return leadOf(body[p.children[p.children.length - 1].line]);
  }
  const lead = leadOf(body[p.line]);
  const bullet = lead.match(/[-*+]\s+$/)?.[0] ?? '';
  const pad = lead.slice(0, lead.length - bullet.length);
  return pad + (pad.includes('\t') ? '\t' : '  ') + bullet;
}

/** the body with `text` added as the last child of `p`, and the line it went on */
export function addChild(body: string[], p: OutlineNode, text: string): { body: string[]; line: number } {
  const line = blockEnd(p);
  const out = [...body];
  out.splice(line, 0, childLead(body, p) + text);
  return { body: out, line };
}

/** the node that holds `n` among its children, in `all` */
export const parentOf = <T extends OutlineNode>(all: T[], n: T): T | undefined =>
  all.find((p) => p.children.includes(n));

/** `base`, else `base 2`, `base 3`, … whichever no node has yet */
export function freshText(taken: string[], base: string): string {
  const set = new Set(taken);
  let text = base;
  for (let k = 2; set.has(text); k++) {
    text = `${base} ${k}`;
  }
  return text;
}
