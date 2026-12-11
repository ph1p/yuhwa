/** Mind map edits: the parts an editor lists and the body changes it asks for. */
import type { PanelOption, PanelPart, PartChange, PartEdit } from '../../plugin.ts';
import { isColor, posNum, serializeProps } from '../../plugin.ts';
import { walk } from '../shared.ts';
import { addChild, freshText, leadOf, moveBlock, parentOf, removeBlock } from './outline.ts';
import { nodeParts, parseMindmap, SHAPES, splitNode, type MNode } from './parse.ts';

/** the fields a node offers, each but `text` a key of its props tail */
const NODE_FIELDS: Record<string, PanelOption> = {
  text: 'text',
  shape: ['', ...SHAPES],
  'text-color': 'color',
  'font-size': 'number',
  'font-weight': 'number',
};

/** field key to tail key */
const TAIL_KEY: Record<string, string> = {
  color: 'color',
  shape: 'shape',
  'text-color': 'text-color',
  'font-size': 'font-size',
  'font-weight': 'font-weight',
};

/** whether `value` is a value the tail key takes */
const fits = (key: string, value: string) =>
  key === 'shape'
    ? SHAPES.includes(value)
    : key === 'color' || key === 'text-color'
      ? isColor(value)
      : posNum(value) !== undefined;

/** the map's nodes in reading order with their depth, root first */
function depths(root: MNode) {
  const depth = new Map<MNode, number>([[root, 0]]);
  for (const node of walk(root)) {
    for (const child of node.children) {
      depth.set(child, depth.get(node)! + 1);
    }
  }
  return depth;
}

/** the parts: every node, its text and props tail as fields */
export function mindmapParts(root: MNode | null): PanelPart[] {
  if (!root) {
    return [];
  }
  const nodes = walk(root);
  const depth = depths(root);
  return nodeParts(nodes).map((id, i): PanelPart => {
    const node = nodes[i];
    const nodeDepth = depth.get(node)!;
    return {
      id,
      label: node.text,
      kind: nodeDepth === 0 ? 'root' : nodeDepth === 1 ? 'branch' : 'node',
      depth: nodeDepth,
      tone: node.tone,
      fields: NODE_FIELDS,
      values: {
        text: node.text,
        ...(node.shape ? { shape: node.shape } : {}),
        ...(node.ink ? { 'text-color': node.ink } : {}),
        ...(node.size !== undefined ? { 'font-size': `${node.size}` } : {}),
        ...(node.weight !== undefined ? { 'font-weight': `${node.weight}` } : {}),
      },
      actions: nodeDepth === 0 ? ['add'] : ['up', 'down', 'remove', 'add'],
      adds: nodeDepth === 0 ? 'branch' : 'node',
    };
  });
}

/** the node on body line `line` once `body` is read again, and its part id */
function reread(body: string[], line: number): { node?: MNode; id?: string } {
  const root = parseMindmap(body, {}, () => {});
  if (!root) {
    return {};
  }
  const nodes = walk(root);
  const index = nodes.findIndex((node) => node.line === line);
  return index < 0 ? {} : { node: nodes[index], id: nodeParts(nodes)[index] };
}

/** a node's line with one field set; null when the value does not fit or would not read back */
function setField(body: string[], node: MNode, key: string, value: string | null): PartChange | null {
  const line = body[node.line];
  if (line === undefined) {
    return null;
  }
  const [head, props] = splitNode(line);
  let out: string;
  let text = node.text;
  if (key === 'text') {
    if (!value) {
      return null;
    }
    text = value;
    // the tail stays exactly as written
    out = leadOf(head) + value + line.slice(head.length);
  } else {
    const tailKey = TAIL_KEY[key];
    if (!tailKey || (value && !fits(tailKey, value))) {
      return null;
    }
    const next = { ...props };
    if (value) {
      next[tailKey] = value;
    } else {
      delete next[tailKey];
    }
    const serialized = serializeProps(next);
    out = head.trimEnd() + (serialized ? ` [${serialized}]` : '');
  }
  if (out === line) {
    return null;
  }
  const edited = body.map((bodyLine, i) => (i === node.line ? out : bodyLine));
  const back = reread(edited, node.line);
  // text that reads back as something else (a bullet, a props tail) is refused
  if (back.node?.text !== text) {
    return null;
  }
  return { body: edited, id: back.id };
}

/**
 * One edit to the map body:
 * - a node: its text and props tail (shape, text color, font size and
 *   weight, color); up and down swap it with a sibling, remove drops it,
 *   each with its subtree; add gives it a last child;
 * - `add` with no part: a new branch under the root (a root in an empty map).
 */
export function editMindmap(body: string[], edit: PartEdit, root: MNode | null): PartChange | null {
  if (edit.op === 'add' && edit.id === undefined) {
    if (!root) {
      const out = [...body, 'Central idea'];
      return { body: out, id: reread(out, out.length - 1).id };
    }
  }
  if (!root) {
    return null;
  }
  const nodes = walk(root);
  const ids = nodeParts(nodes);
  const node = edit.id === undefined ? root : nodes[ids.indexOf(edit.id)];
  if (!node) {
    return null;
  }
  switch (edit.op) {
    case 'set':
      return setField(body, node, edit.key, edit.value?.trim() || null);
    case 'up':
    case 'down': {
      const parent = parentOf(nodes, node);
      const moved = parent && moveBlock(body, parent.children, node, edit.op === 'up');
      return moved ? { body: moved.body, id: reread(moved.body, moved.line).id } : null;
    }
    case 'remove':
      return node === root ? null : { body: removeBlock(body, node) };
    case 'add': {
      const base = edit.id === undefined || node === root ? 'New branch' : 'New idea';
      const added = addChild(
        body,
        node,
        freshText(
          nodes.map((other) => other.text),
          base,
        ),
      );
      return { body: added.body, id: reread(added.body, added.line).id };
    }
  }
}
