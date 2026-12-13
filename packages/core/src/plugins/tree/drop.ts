/**
 * Where a dragged card lands. The editor writes the drop into the body
 * (`editPosition`), and the render draws a preview of it while the drag is
 * in progress; both read the target from here, so the preview never shows a
 * drop the edit would refuse.
 */
import type { Point } from '../../plugin.ts';
import { siblingsOf } from './edit.ts';
import type { Tree, TreeItem } from './parse.ts';
import type { Geometry } from './render.ts';

export type Drop =
  /** the item becomes the last child of `parent` (an aside stays one) */
  | { type: 'parent'; parent: TreeItem }
  /**
   * the item moves to place `k` among its siblings (counted without it); `mark` is
   * where the slot is drawn, in u/v, `across` the axis the bar runs along,
   * and `swap` the aside whose place it takes
   */
  | { type: 'slot'; k: number; mark: { u: number; v: number }; across: 'u' | 'v'; swap?: TreeItem };

/** the centre of `item`'s card moved by `offset` (x/y), in u/v */
export function droppedAt(tree: Tree, geo: Geometry, item: TreeItem, offset: Point): { u: number; v: number } {
  const from = geo.cards.get(item)!;
  const right = tree.direction === 'right';
  return { u: from.u + (right ? offset.y : offset.x), v: from.v + (right ? offset.x : offset.y) };
}

/**
 * the drop of `item`'s card moved `offset` away from where it is drawn: onto
 * another card it becomes that item's child, beside its siblings it moves
 * among them; an aside dropped onto a sibling aside takes that
 * one's place. Null when the drop changes nothing.
 */
export function dropOf(tree: Tree, geo: Geometry, item: TreeItem, offset: Point): Drop | null {
  const from = geo.cards.get(item);
  if (!from) {
    return null;
  }
  const { u, v } = droppedAt(tree, geo, item, offset);
  const on = (card: { u: number; v: number }) =>
    Math.abs(u - card.u) <= geo.bu / 2 && Math.abs(v - card.v) <= geo.bv / 2;
  if (on(from)) {
    return null;
  }
  const all = siblingsOf(tree, item).filter((other) => other !== item);
  for (const card of geo.cards.values()) {
    if (card.p === item || !on(card)) {
      continue;
    }
    if (item.aside && card.p.aside && all.includes(card.p)) {
      // onto a sibling aside: take its place, before it when moving up the list
      const target = card.p;
      const k = all.indexOf(target) + (target.line > item.line ? 1 : 0);
      return { type: 'slot', k, mark: { u: card.u, v: card.v }, across: 'v', swap: target };
    }
    return { type: 'parent', parent: card.p };
  }
  if (item.aside) {
    return null;
  }
  // a stack runs down a column, a row (or the top level) across
  const stack = geo.groups.find((group) => group.stack.includes(item))?.stack;
  const row = stack ?? siblingsOf(tree, item).filter((other) => !other.aside);
  const [along, across] = stack ? [v, u] : [u, v];
  const at = (other: TreeItem) => (stack ? geo.cards.get(other)!.v : geo.cards.get(other)!.u);
  const off = stack ? from.u : from.v;
  if (Math.abs(across - off) > (stack ? geo.bu : geo.bv) / 2) {
    return null;
  }
  // the place among the siblings, counted in the whole list (asides included)
  const others = row.filter((other) => other !== item);
  const before = others.filter((other) => at(other) < along);
  const k = before.length ? all.indexOf(before[before.length - 1]) + 1 : all.indexOf(others[0]);
  // the same place in the row is no move
  const was = others.filter((other) => at(other) < at(item));
  if (k < 0 || (was.length === before.length && was.every((other, i) => other === before[i]))) {
    return null;
  }
  // the slot is drawn halfway between its neighbours, or a gap beyond the end card
  const size = stack ? geo.bv : geo.bu;
  const gap = geo.fs * 0.6;
  const prev = before.length ? at(before[before.length - 1]) : undefined;
  const next = before.length < others.length ? at(others[before.length]) : undefined;
  const mid =
    prev !== undefined && next !== undefined
      ? (prev + next) / 2
      : prev !== undefined
        ? prev + size / 2 + gap
        : next! - size / 2 - gap;
  return stack
    ? { type: 'slot', k, mark: { u: from.u, v: mid }, across: 'u' }
    : { type: 'slot', k, mark: { u: mid, v: from.v }, across: 'v' };
}
