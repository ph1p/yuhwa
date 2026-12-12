/**
 * Line edits for bodies that are indented outlines (mind maps, fishbones):
 * a node's block is its line and every line down to its last descendant, so
 * moving or removing a node takes its subtree along.
 */
import { walk } from '../shared.ts';

/** a node of an outline: its body line and the nodes nested under it */
export interface OutlineNode {
  line: number;
  children: OutlineNode[];
}

/** the body line index just past `node` and everything nested under it */
export function blockEnd(node: OutlineNode): number {
  let last = node;
  while (last.children.length) {
    last = last.children[last.children.length - 1];
  }
  return last.line + 1;
}

/** a line's indentation and bullet */
export const leadOf = (line: string): string => line.match(/^\s*(?:[-*+]\s+)?/)![0];

/**
 * `node` swapped with the sibling before (`up`) or after it, each with its
 * subtree, and the line `node` starts on afterwards; null at the end of the list
 */
export function moveBlock(
  body: string[],
  siblings: OutlineNode[],
  node: OutlineNode,
  up: boolean,
): { body: string[]; line: number } | null {
  const index = siblings.indexOf(node);
  const other = siblings[up ? index - 1 : index + 1];
  if (index < 0 || !other) {
    return null;
  }
  const [earlier, later] = up ? [other, node] : [node, other];
  // swap the neighbouring blocks [earlier..later) and [later..end of later)
  const first = body.slice(earlier.line, later.line);
  const second = body.slice(later.line, blockEnd(later));
  const out = [...body];
  out.splice(earlier.line, first.length + second.length, ...second, ...first);
  return { body: out, line: up ? earlier.line : earlier.line + second.length };
}

/** the body without `node` and its subtree */
export function removeBlock(body: string[], node: OutlineNode): string[] {
  const out = [...body];
  out.splice(node.line, blockEnd(node) - node.line);
  return out;
}

/** the indentation (and bullet) a new last child of `parent` gets: its siblings', else one level in from `parent` */
export function childLead(body: string[], parent: OutlineNode): string {
  if (parent.children.length) {
    return leadOf(body[parent.children[parent.children.length - 1].line]);
  }
  const lead = leadOf(body[parent.line]);
  const bullet = lead.match(/[-*+]\s+$/)?.[0] ?? '';
  const pad = lead.slice(0, lead.length - bullet.length);
  return pad + (pad.includes('\t') ? '\t' : '  ') + bullet;
}

/** the body with `text` added as the last child of `parent`, and the line it went on */
export function addChild(body: string[], parent: OutlineNode, text: string): { body: string[]; line: number } {
  const line = blockEnd(parent);
  const out = [...body];
  out.splice(line, 0, childLead(body, parent) + text);
  return { body: out, line };
}

/** the node that holds `node` among its children, in `all` */
export const parentOf = <T extends OutlineNode>(all: T[], node: T): T | undefined =>
  all.find((candidate) => candidate.children.includes(node));

/** `base`, else `base 2`, `base 3`, … whichever no node has yet */
export function freshText(taken: string[], base: string): string {
  const used = new Set(taken);
  let text = base;
  for (let suffix = 2; used.has(text); suffix++) {
    text = `${base} ${suffix}`;
  }
  return text;
}

/** each node's depth below `root`, which is 0 */
export function depthsOf<T extends { children: T[] }>(root: T): Map<T, number> {
  const depth = new Map<T, number>([[root, 0]]);
  for (const node of walk(root)) {
    for (const child of node.children) {
      depth.set(child, depth.get(node)! + 1);
    }
  }
  return depth;
}
