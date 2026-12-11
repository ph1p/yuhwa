/** Edits from the visual editor, written back into the tree body. */
import type { PanelOption, PartChange, PartEdit, Props } from '../../plugin.ts';
import { isSafeCss, quote, serializeProps } from '../../plugin.ts';
import { addChild, blockEnd, childLead, freshText, moveBlock, parentOf, removeBlock } from '../mindmap/outline.ts';
import { type Tree, type TreeItem, parseTree } from './parse.ts';

/** the fields an editor offers for an item */
export const ITEM_FIELDS: Record<string, PanelOption> = {
  text: 'text',
  sub: 'text',
  aside: 'flag',
  dashed: 'flag',
};

/** a name as written on its line: quoted when it would read as something else */
const writeName = (name: string) => (/^["'\-*+]|[[\]]|\/\/|^\s|\s$/.test(name) ? quote(name) : name);

/** `item`'s line written out again from its name and props */
const writeItem = (item: TreeItem, name: string, props: Props) => {
  const serialized = serializeProps(props);
  return item.lead + writeName(name) + (serialized ? ` [${serialized}]` : '');
};

export const reparse = (body: string[]): Tree => parseTree(body, {}, () => {});

/** the items `item` sits among: its parent's children, else the top level */
export const siblingsOf = (tree: Tree, item: TreeItem): TreeItem[] => parentOf(tree.all, item)?.children ?? tree.roots;

/** whether `other` is `item` or anyone under it */
export function within(item: TreeItem, other: TreeItem): boolean {
  return item === other || item.children.some((child) => within(child, other));
}

/**
 * `item` and everyone under it moved to body line `at` (a line index in `body`
 * before the move), its line starting with `lead`; the lines under it keep
 * their indentation relative to `item`
 */
function moveTo(body: string[], item: TreeItem, at: number, lead = item.lead) {
  const end = blockEnd(item);
  const pad = (text: string) => text.slice(0, text.length - (text.match(/[-*+]\s+$/)?.[0].length ?? 0));
  const [from, to] = [pad(item.lead), pad(lead)];
  const block = body.slice(item.line, end).map((line, k) => {
    if (!k) {
      return lead + line.slice(item.lead.length);
    }
    if (!line.trim()) {
      return line;
    }
    return line.startsWith(from) ? to + line.slice(from.length) : to + line.trimStart();
  });
  const out = [...body];
  out.splice(item.line, end - item.line);
  out.splice(at > item.line ? at - (end - item.line) : at, 0, ...block);
  return out;
}

/** item `id` made the last child of `parentId`; null onto itself or anyone under it */
export function reparent(body: string[], tree: Tree, id: string, parentId: string): string[] | null {
  const item = tree.all.find((other) => other.id === id);
  const parent = tree.all.find((other) => other.id === parentId);
  if (!item || !parent || within(item, parent)) {
    return null;
  }
  return moveTo(body, item, blockEnd(parent), childLead(body, parent));
}

/** item `id` moved to place `k` among its siblings (counted without it) */
export function reorder(body: string[], tree: Tree, id: string, k: number): string[] | null {
  const item = tree.all.find((other) => other.id === id);
  if (!item) {
    return null;
  }
  const rest = siblingsOf(tree, item).filter((other) => other !== item);
  const at = k < rest.length ? rest[Math.max(0, k)].line : rest.length ? blockEnd(rest[rest.length - 1]) : item.line;
  return moveTo(body, item, at);
}

export function editTree(body: string[], edit: PartEdit, tree: Tree): PartChange | null {
  const item = edit.id === undefined ? undefined : tree.all.find((other) => other.id === edit.id);
  /** the new body, and the id of the item now on body line `line` */
  const done = (out: string[], line?: number, back?: Tree): PartChange => {
    if (line === undefined) {
      return { body: out };
    }
    return { body: out, id: (back ?? reparse(out)).all.find((other) => other.line === line)?.id };
  };
  switch (edit.op) {
    case 'set': {
      // core already refuses line breaks and keys the part does not offer
      if (!item) {
        return null;
      }
      const { key } = edit;
      const value = edit.value?.trim() || null;
      if (key === 'color' && value && !isSafeCss(value)) {
        return null;
      }
      if (ITEM_FIELDS[key] === 'flag' && value && value !== 'true') {
        return null;
      }
      let name = item.name;
      const props: Props = { ...item.props };
      if (key === 'text') {
        if (!value) {
          return null;
        }
        name = value;
      } else if (value) {
        props[key] = value;
      } else {
        delete props[key];
      }
      const out = [...body];
      out[item.line] = writeItem(item, name, props);
      // a line that reads back as something else (another name, lost props, a new level) is refused
      const back = reparse(out);
      const now = back.all.find((other) => other.line === item.line);
      if (
        !now ||
        now.name !== name ||
        now.depth !== item.depth ||
        (now.sub ?? null) !== ((key === 'sub' ? value : item.sub) ?? null) ||
        (key === 'color' && (now.tone ?? null) !== value)
      ) {
        return null;
      }
      return done(out, item.line, back);
    }
    case 'up':
    case 'down': {
      const moved = item && moveBlock(body, siblingsOf(tree, item), item, edit.op === 'up');
      return moved ? done(moved.body, moved.line) : null;
    }
    case 'remove':
      return item ? done(removeBlock(body, item)) : null;
    case 'add': {
      if (edit.id !== undefined && !item) {
        return null;
      }
      const text = freshText(
        tree.all.map((other) => other.name),
        'New item',
      );
      if (item) {
        const added = addChild(body, item, text);
        return done(added.body, added.line);
      }
      const last = tree.roots[tree.roots.length - 1];
      const line = last ? blockEnd(last) : body.length;
      const out = [...body];
      out.splice(line, 0, (tree.roots[0]?.lead ?? '') + text);
      return done(out, line);
    }
  }
}
