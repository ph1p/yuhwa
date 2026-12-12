/** Mind map bodies: the indented tree of nodes and the trailing props a node takes. */
import { splitTrailingProps, isColor, posNum } from '../../plugin.ts';
import { BULLET, indentOf, indentTree } from '../shared.ts';

export interface MNode {
  text: string;
  tone?: string;
  shape?: string;
  /** `text-color`, `font-size` and `font-weight` from the tail */
  ink?: string;
  size?: number;
  weight?: number;
  /** body line of the node */
  line: number;
  children: MNode[];
}

export type Shape = 'box' | 'pill' | 'plain' | 'circle';
export const SHAPES: string[] = ['box', 'pill', 'plain', 'circle'];

const isNum = (value: string) => posNum(value) !== undefined;
/** the keys a node tail takes, each with the values that make it one */
const TAIL: Record<string, (value: string) => boolean> = {
  color: isColor,
  shape: () => true,
  'text-color': isColor,
  'font-size': isNum,
  'font-weight': isNum,
};
/** `[pink, shape: plain]`, `[#f80]`, `[text-color: red, font-size: 18]`; any other bracket is text */
export const isTail = (props: Record<string, string>): boolean => {
  const keys = Object.keys(props);
  return keys.length > 0 && keys.every((key) => TAIL[key]?.(props[key]));
};
export const splitNode = (line: string): [string, Record<string, string>] => splitTrailingProps(line, isTail);

export function parseMindmap(body: string[], _props: unknown, warn: (line: number, msg: string) => void): MNode | null {
  let root: MNode | null = null;
  let rootIndent = 0;
  const tree = indentTree<MNode>(1);
  body.forEach((raw, lineIndex) => {
    const line = raw.trim();
    if (!line) {
      return;
    }
    let indent = indentOf(raw);
    const [text, props] = splitNode(line.replace(BULLET, ''));
    if (props.shape && !SHAPES.includes(props.shape)) {
      warn(lineIndex, `mindmap: unknown shape "${props.shape}" (use one of: ${SHAPES.join(', ')})`);
    }
    const node: MNode = {
      text: text.trim(),
      tone: props.color,
      shape: props.shape,
      ink: props['text-color'],
      size: posNum(props['font-size']),
      weight: posNum(props['font-weight']),
      line: lineIndex,
      children: [],
    };
    if (!node.text) {
      return warn(lineIndex, 'mindmap: a node needs some text');
    }
    if (!root) {
      root = node;
      rootIndent = indent;
      tree.push(indent, node);
      return;
    }
    if (indent <= rootIndent) {
      // `layout: both` read as the root: the 1.x name of the `sides` setting
      const setting = /^layout:\s*(\S+)$/.exec(root.text);
      warn(
        lineIndex,
        setting
          ? `mindmap: "layout" is now "sides": write sides: ${setting[1]}`
          : `mindmap: "${node.text}" is not indented under the root "${root.text}"; a map has one root`,
      );
      indent = rootIndent + 1;
    }
    tree.parent(indent)!.children.push(node);
    tree.push(indent, node);
  });
  return root;
}

export function nodeParts(nodes: MNode[]): string[] {
  const counts = new Map<string, number>();
  for (const node of nodes) {
    counts.set(node.text, (counts.get(node.text) ?? 0) + 1);
  }
  return nodes.map((node, index) =>
    /^[\w-]+$/.test(node.text) && counts.get(node.text) === 1 && !/^n\d+$/.test(node.text)
      ? node.text
      : `n${index + 1}`,
  );
}
