/** Ishikawa edits: the parts an editor lists and the body changes it asks for. */
import type { PanelPart, PartChange, PartEdit } from '../../plugin.ts';
import { onlyColor, setTrailingProp, splitTrailingProps } from '../../plugin.ts';
import { walk } from '../shared.ts';
import { addChild, freshText, leadOf, moveBlock, parentOf, removeBlock } from '../mindmap/outline.ts';
import { nodeParts, parseIshikawa, type Fish, type FNode } from './parse.ts';

/** what a node is at `depth`, and what its `add` adds */
const KINDS = ['effect', 'category', 'cause'];
const ADDS = ['category', 'cause', 'sub-cause'];
const kindAt = (depth: number) => KINDS[Math.min(depth, 2)];

/** the parts: the effect, then each category with its causes in reading order */
export function ishikawaParts(root: Fish): PanelPart[] {
  if (!root) {
    return [];
  }
  const nodes = walk(root);
  const depth = new Map<FNode, number>([[root, 0]]);
  for (const node of nodes) {
    for (const child of node.children) {
      depth.set(child, depth.get(node)! + 1);
    }
  }
  return nodeParts(nodes).map((id, i): PanelPart => {
    const node = nodes[i];
    const nodeDepth = depth.get(node)!;
    return {
      id,
      label: node.text,
      kind: kindAt(nodeDepth),
      depth: nodeDepth,
      tone: node.tone,
      fields: { text: 'text' },
      values: { text: node.text },
      actions: nodeDepth === 0 ? ['add'] : ['up', 'down', 'remove', 'add'],
      adds: ADDS[Math.min(nodeDepth, 2)],
    };
  });
}

/** the node on body line `line` once `body` is read again, and its part id */
function reread(body: string[], line: number): { node?: FNode; id?: string } {
  const root = parseIshikawa(body, {}, () => {});
  if (!root) {
    return {};
  }
  const nodes = walk(root);
  const index = nodes.findIndex((node) => node.line === line);
  return index < 0 ? {} : { node: nodes[index], id: nodeParts(nodes)[index] };
}

/** a node's text or color set; text that would not read back plain is quoted, else refused */
function setField(body: string[], node: FNode, key: string, value: string | null): PartChange | null {
  const line = body[node.line];
  if (line === undefined) {
    return null;
  }
  const write = (out: string, text: string): PartChange | null => {
    if (out === line) {
      return null;
    }
    const edited = body.map((bodyLine, i) => (i === node.line ? out : bodyLine));
    const back = reread(edited, node.line);
    return back.node?.text === text ? { body: edited, id: back.id } : null;
  };
  if (key === 'color') {
    return write(setTrailingProp(line, 'color', value, onlyColor), node.text);
  }
  // the same text again changes nothing (and must not fall through to quoting it)
  if (key !== 'text' || !value || value === node.text) {
    return null;
  }
  // the color tail stays exactly as written
  const [head] = splitTrailingProps(line, onlyColor);
  const tail = line.slice(head.length);
  const lead = leadOf(head);
  return write(lead + value + tail, value) ?? (value.includes('"') ? null : write(`${lead}"${value}"${tail}`, value));
}

/**
 * One edit to the fishbone body:
 * - the effect, a category or a cause: its text and color; up and down swap
 *   a category or cause with its neighbour, remove drops it, each with what
 *   is under it; add gives it a last child (a category, cause or sub-cause);
 * - `add` with no part: a new category (an effect in an empty diagram).
 */
export function editIshikawa(body: string[], edit: PartEdit, root: Fish): PartChange | null {
  if (edit.op === 'add' && edit.id === undefined && !root) {
    const out = [...body, 'Effect'];
    return { body: out, id: reread(out, out.length - 1).id };
  }
  if (!root) {
    return null;
  }
  const nodes = walk(root);
  const node = edit.id === undefined ? root : nodes[nodeParts(nodes).indexOf(edit.id)];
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
      const base = node === root ? 'New category' : parentOf(nodes, node) === root ? 'New cause' : 'New sub-cause';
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
