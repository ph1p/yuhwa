/** Ishikawa edits: the parts an editor lists and the body changes it asks for. */
import type { PanelPart, PartChange, PartEdit } from '../../plugin.ts';
import { onlyColor, setTrailingProp, splitTrailingProps } from '../../plugin.ts';
import { walk } from '../shared.ts';
import { addChild, freshText, leadOf, moveBlock, parentOf, removeBlock } from '../mindmap/outline.ts';
import { nodeParts, parseIshikawa, type Fish, type FNode } from './parse.ts';

/** what a node is at `depth`, and what its `add` adds */
const KINDS = ['effect', 'category', 'cause'];
const ADDS = ['category', 'cause', 'sub-cause'];
const kindAt = (d: number) => KINDS[Math.min(d, 2)];

/** the parts: the effect, then each category with its causes in reading order */
export function ishikawaParts(root: Fish): PanelPart[] {
  if (!root) {
    return [];
  }
  const nodes = walk(root);
  const depth = new Map<FNode, number>([[root, 0]]);
  for (const n of nodes) {
    for (const c of n.children) {
      depth.set(c, depth.get(n)! + 1);
    }
  }
  return nodeParts(nodes).map((id, i): PanelPart => {
    const n = nodes[i];
    const d = depth.get(n)!;
    return {
      id,
      label: n.text,
      kind: kindAt(d),
      depth: d,
      tone: n.tone,
      fields: { text: 'text' },
      values: { text: n.text },
      actions: d === 0 ? ['add'] : ['up', 'down', 'remove', 'add'],
      adds: ADDS[Math.min(d, 2)],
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
  const k = nodes.findIndex((n) => n.line === line);
  return k < 0 ? {} : { node: nodes[k], id: nodeParts(nodes)[k] };
}

/** a node's text or colour set; text that would not read back plain is quoted, else refused */
function setField(body: string[], n: FNode, key: string, value: string | null): PartChange | null {
  const line = body[n.line];
  if (line === undefined) {
    return null;
  }
  const write = (out: string, text: string): PartChange | null => {
    if (out === line) {
      return null;
    }
    const edited = body.map((l, i) => (i === n.line ? out : l));
    const back = reread(edited, n.line);
    return back.node?.text === text ? { body: edited, id: back.id } : null;
  };
  if (key === 'color') {
    return write(setTrailingProp(line, 'color', value, onlyColor), n.text);
  }
  // the same text again changes nothing (and must not fall through to quoting it)
  if (key !== 'text' || !value || value === n.text) {
    return null;
  }
  // the colour tail stays exactly as written
  const [head] = splitTrailingProps(line, onlyColor);
  const tail = line.slice(head.length);
  const lead = leadOf(head);
  return write(lead + value + tail, value) ?? (value.includes('"') ? null : write(`${lead}"${value}"${tail}`, value));
}

/**
 * One edit to the fishbone body:
 * - the effect, a category or a cause: its text and colour; up and down swap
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
  const n = edit.id === undefined ? root : nodes[nodeParts(nodes).indexOf(edit.id)];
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
      const base = n === root ? 'New category' : parentOf(nodes, n) === root ? 'New cause' : 'New sub-cause';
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
