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
const writeName = (name: string): string => (/^["'\-*+]|[[\]]|\/\/|^\s|\s$/.test(name) ? quote(name) : name);

/** `p`'s line written out again from its name and props */
const writeItem = (p: TreeItem, name: string, props: Props): string => {
  const s = serializeProps(props);
  return p.lead + writeName(name) + (s ? ` [${s}]` : '');
};

export const reparse = (body: string[]): Tree => parseTree(body, {}, () => {});

/** the items `p` sits among: its parent's children, else the top level */
export const siblingsOf = (tree: Tree, p: TreeItem): TreeItem[] => parentOf(tree.all, p)?.children ?? tree.roots;

/** whether `x` is `p` or anyone under it */
export function within(p: TreeItem, x: TreeItem): boolean {
  return p === x || p.children.some((c) => within(c, x));
}

/**
 * `p` and everyone under it moved to body line `at` (a line index in `body`
 * before the move), its line starting with `lead`; the lines under it keep
 * their indentation relative to `p`
 */
function moveTo(body: string[], p: TreeItem, at: number, lead = p.lead): string[] {
  const end = blockEnd(p);
  const pad = (s: string) => s.slice(0, s.length - (s.match(/[-*+]\s+$/)?.[0].length ?? 0));
  const [from, to] = [pad(p.lead), pad(lead)];
  const block = body.slice(p.line, end).map((line, k) => {
    if (!k) {
      return lead + line.slice(p.lead.length);
    }
    if (!line.trim()) {
      return line;
    }
    return line.startsWith(from) ? to + line.slice(from.length) : to + line.trimStart();
  });
  const out = [...body];
  out.splice(p.line, end - p.line);
  out.splice(at > p.line ? at - (end - p.line) : at, 0, ...block);
  return out;
}

/** `p` made the last child of `parent`; null onto itself or anyone under it */
export function reparent(body: string[], tree: Tree, id: string, parentId: string): string[] | null {
  const p = tree.all.find((x) => x.id === id);
  const parent = tree.all.find((x) => x.id === parentId);
  if (!p || !parent || within(p, parent)) {
    return null;
  }
  return moveTo(body, p, blockEnd(parent), childLead(body, parent));
}

/** `p` moved to place `k` among its siblings (counted without it) */
export function reorder(body: string[], tree: Tree, id: string, k: number): string[] | null {
  const p = tree.all.find((x) => x.id === id);
  if (!p) {
    return null;
  }
  const rest = siblingsOf(tree, p).filter((x) => x !== p);
  const at = k < rest.length ? rest[Math.max(0, k)].line : rest.length ? blockEnd(rest[rest.length - 1]) : p.line;
  return moveTo(body, p, at);
}

export function editTree(body: string[], edit: PartEdit, tree: Tree): PartChange | null {
  const p = edit.id === undefined ? undefined : tree.all.find((x) => x.id === edit.id);
  /** the new body, and the id of the item now on body line `line` */
  const done = (out: string[], line?: number, back?: Tree): PartChange => {
    if (line === undefined) {
      return { body: out };
    }
    return { body: out, id: (back ?? reparse(out)).all.find((x) => x.line === line)?.id };
  };
  switch (edit.op) {
    case 'set': {
      // core already refuses line breaks and keys the part does not offer
      if (!p) {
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
      let name = p.name;
      const props: Props = { ...p.props };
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
      out[p.line] = writeItem(p, name, props);
      // a line that reads back as something else (another name, lost props, a new level) is refused
      const back = reparse(out);
      const now = back.all.find((x) => x.line === p.line);
      if (
        !now ||
        now.name !== name ||
        now.depth !== p.depth ||
        (now.sub ?? null) !== ((key === 'sub' ? value : p.sub) ?? null) ||
        (key === 'color' && (now.tone ?? null) !== value)
      ) {
        return null;
      }
      return done(out, p.line, back);
    }
    case 'up':
    case 'down': {
      const r = p && moveBlock(body, siblingsOf(tree, p), p, edit.op === 'up');
      return r ? done(r.body, r.line) : null;
    }
    case 'remove':
      return p ? done(removeBlock(body, p)) : null;
    case 'add': {
      if (edit.id !== undefined && !p) {
        return null;
      }
      const text = freshText(
        tree.all.map((x) => x.name),
        'New item',
      );
      if (p) {
        const r = addChild(body, p, text);
        return done(r.body, r.line);
      }
      const last = tree.roots[tree.roots.length - 1];
      const line = last ? blockEnd(last) : body.length;
      const out = [...body];
      out.splice(line, 0, (tree.roots[0]?.lead ?? '') + text);
      return done(out, line);
    }
  }
}
