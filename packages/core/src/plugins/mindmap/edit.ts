/** Mind map edits: the parts an editor lists and the body changes it asks for. */
import type { PanelOption, PanelPart, PartChange, PartEdit } from '../../plugin.ts';
import { isColor, posNum, serializeProps } from '../../plugin.ts';
import { walk } from '../shared.ts';
import { addChild, freshText, leadOf, moveBlock, parentOf, removeBlock } from './outline.ts';
import { nodeParts, parseMindmap, SHAPES, splitNode, type MNode } from './parse.ts';

/** the fields a node offers, each but `text` a key of its props tail (`text-color` is the tail's `text`) */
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
  'text-color': 'text',
  'font-size': 'font-size',
  'font-weight': 'font-weight',
};

/** whether `v` is a value the tail key takes */
const fits = (key: string, v: string): boolean =>
  key === 'shape' ? SHAPES.includes(v) : key === 'color' || key === 'text' ? isColor(v) : posNum(v) !== undefined;

/** the map's nodes in reading order with their depth, root first */
function depths(root: MNode): Map<MNode, number> {
  const depth = new Map<MNode, number>([[root, 0]]);
  for (const n of walk(root)) {
    for (const c of n.children) {
      depth.set(c, depth.get(n)! + 1);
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
    const n = nodes[i];
    const d = depth.get(n)!;
    return {
      id,
      label: n.text,
      kind: d === 0 ? 'root' : d === 1 ? 'branch' : 'node',
      depth: d,
      tone: n.tone,
      fields: NODE_FIELDS,
      values: {
        text: n.text,
        ...(n.shape ? { shape: n.shape } : {}),
        ...(n.ink ? { 'text-color': n.ink } : {}),
        ...(n.size !== undefined ? { 'font-size': `${n.size}` } : {}),
        ...(n.weight !== undefined ? { 'font-weight': `${n.weight}` } : {}),
      },
      actions: d === 0 ? ['add'] : ['up', 'down', 'remove', 'add'],
      adds: d === 0 ? 'branch' : 'node',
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
  const k = nodes.findIndex((n) => n.line === line);
  return k < 0 ? {} : { node: nodes[k], id: nodeParts(nodes)[k] };
}

/** a node's line with one field set; null when the value does not fit or would not read back */
function setField(body: string[], n: MNode, key: string, value: string | null): PartChange | null {
  const line = body[n.line];
  if (line === undefined) {
    return null;
  }
  const [head, props] = splitNode(line);
  let out: string;
  let text = n.text;
  if (key === 'text') {
    if (!value) {
      return null;
    }
    text = value;
    // the tail stays exactly as written
    out = leadOf(head) + value + line.slice(head.length);
  } else {
    const tk = TAIL_KEY[key];
    if (!tk || (value && !fits(tk, value))) {
      return null;
    }
    const next = { ...props };
    if (value) {
      next[tk] = value;
    } else {
      delete next[tk];
    }
    const p = serializeProps(next);
    out = head.trimEnd() + (p ? ` [${p}]` : '');
  }
  if (out === line) {
    return null;
  }
  const edited = body.map((l, i) => (i === n.line ? out : l));
  const back = reread(edited, n.line);
  // text that reads back as something else (a bullet, a props tail) is refused
  if (back.node?.text !== text) {
    return null;
  }
  return { body: edited, id: back.id };
}

/**
 * One edit to the map body:
 * - a node: its text and props tail (shape, text colour, font size and
 *   weight, colour); up and down swap it with a sibling, remove drops it,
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
  const n = edit.id === undefined ? root : nodes[ids.indexOf(edit.id)];
  if (!n) {
    return null;
  }
  switch (edit.op) {
    case 'set':
      return setField(body, n, edit.key, edit.value?.trim() || null);
    case 'up':
    case 'down': {
      const p = parentOf(nodes, n);
      const r = p && moveBlock(body, p.children, n, edit.op === 'up');
      return r ? { body: r.body, id: reread(r.body, r.line).id } : null;
    }
    case 'remove':
      return n === root ? null : { body: removeBlock(body, n) };
    case 'add': {
      const base = edit.id === undefined || n === root ? 'New branch' : 'New idea';
      const r = addChild(
        body,
        n,
        freshText(
          nodes.map((x) => x.text),
          base,
        ),
      );
      return { body: r.body, id: reread(r.body, r.line).id };
    }
  }
}
