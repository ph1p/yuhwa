/** Ishikawa bodies: the effect, its categories and their causes as an indented tree. */
import { splitTrailingProps, onlyColor } from '../../plugin.ts';
import { BULLET, slug, unquote, isComment, indentOf, indentTree } from '../shared.ts';

export interface FNode {
  text: string;
  tone?: string;
  /** body line of the node */
  line: number;
  children: FNode[];
}

/** the effect (head) and its categories (bones) */
export type Fish = FNode | null;

export function parseIshikawa(body: string[], _props: unknown, warn: (line: number, msg: string) => void): Fish {
  let root: FNode | null = null;
  let rootIndent = 0;
  const tree = indentTree<FNode>(1);
  body.forEach((raw, lineIndex) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return;
    }
    let indent = indentOf(raw);
    const [text, props] = splitTrailingProps(line.replace(BULLET, ''), onlyColor);
    const node: FNode = { text: unquote(text), tone: props.color, line: lineIndex, children: [] };
    if (!node.text) {
      return warn(lineIndex, 'ishikawa: a line needs some text');
    }
    if (!root) {
      root = node;
      rootIndent = indent;
      tree.push(indent, node);
      return;
    }
    // a line as shallow as the effect is one more category
    if (indent <= rootIndent) {
      indent = rootIndent + 0.5;
    }
    tree.parent(indent)!.children.push(node);
    tree.push(indent, node);
  });
  return root;
}

/** part ids: the effect is `effect`, others their slug when unique, else `n<k>` in reading order */
export function nodeParts(nodes: FNode[]): string[] {
  const slugs = nodes.map((node) => slug(node.text));
  const counts = new Map<string, number>();
  for (const nodeSlug of slugs) {
    counts.set(nodeSlug, (counts.get(nodeSlug) ?? 0) + 1);
  }
  return nodes.map((_node, index) => {
    if (index === 0) {
      return 'effect';
    }
    const nodeSlug = slugs[index];
    return nodeSlug && counts.get(nodeSlug) === 1 && !/^(n\d+|effect)$/.test(nodeSlug) ? nodeSlug : `n${index}`;
  });
}
