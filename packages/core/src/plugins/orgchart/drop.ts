/**
 * Where a dragged card lands. The editor writes the drop into the body
 * (`editPosition`), and the render draws a preview of it while the drag is
 * in progress; both read the target from here, so the preview never shows a
 * drop the edit would refuse.
 */
import type { Point } from '../../plugin.ts';
import { siblingsOf } from './edit.ts';
import type { Org, Person } from './parse.ts';
import type { Geometry } from './render.ts';

export type Drop =
  /** `p` becomes the last report of `boss` (an assistant stays one) */
  | { type: 'boss'; boss: Person }
  /**
   * `p` moves to place `k` among its siblings (counted without it); `mark` is
   * where the slot is drawn, in u/v, `across` the axis the bar runs along,
   * and `swap` the assistant whose place it takes
   */
  | { type: 'slot'; k: number; mark: { u: number; v: number }; across: 'u' | 'v'; swap?: Person };

/** the centre of `p`'s card moved by `offset` (x/y), in u/v */
export function droppedAt(org: Org, g: Geometry, p: Person, offset: Point): { u: number; v: number } {
  const from = g.cards.get(p)!;
  const right = org.direction === 'right';
  return { u: from.u + (right ? offset.y : offset.x), v: from.v + (right ? offset.x : offset.y) };
}

/**
 * the drop of `p`'s card moved `offset` away from where it is drawn: onto
 * another card it becomes that person's report, beside its siblings it moves
 * among them; an assistant dropped onto a sibling assistant takes that
 * one's place. Null when the drop changes nothing.
 */
export function dropOf(org: Org, g: Geometry, p: Person, offset: Point): Drop | null {
  const from = g.cards.get(p);
  if (!from) {
    return null;
  }
  const { u, v } = droppedAt(org, g, p, offset);
  const on = (c: { u: number; v: number }) => Math.abs(u - c.u) <= g.bu / 2 && Math.abs(v - c.v) <= g.bv / 2;
  if (on(from)) {
    return null;
  }
  const all = siblingsOf(org, p).filter((x) => x !== p);
  for (const c of g.cards.values()) {
    if (c.p === p || !on(c)) {
      continue;
    }
    if (p.assistant && c.p.assistant && all.includes(c.p)) {
      // onto a sibling assistant: take its place, before it when moving up the list
      const q = c.p;
      const k = all.indexOf(q) + (q.line > p.line ? 1 : 0);
      return { type: 'slot', k, mark: { u: c.u, v: c.v }, across: 'v', swap: q };
    }
    return { type: 'boss', boss: c.p };
  }
  if (p.assistant) {
    return null;
  }
  // a stack runs down a column, a row (or the top level) across
  const stack = g.groups.find((x) => x.stack.includes(p))?.stack;
  const row = stack ?? siblingsOf(org, p).filter((x) => !x.assistant);
  const [along, across] = stack ? [v, u] : [u, v];
  const at = (x: Person) => (stack ? g.cards.get(x)!.v : g.cards.get(x)!.u);
  const off = stack ? from.u : from.v;
  if (Math.abs(across - off) > (stack ? g.bu : g.bv) / 2) {
    return null;
  }
  // the place among the siblings, counted in the whole list (assistants included)
  const others = row.filter((x) => x !== p);
  const before = others.filter((x) => at(x) < along);
  const k = before.length ? all.indexOf(before[before.length - 1]) + 1 : all.indexOf(others[0]);
  // the same place in the row is no move
  const was = others.filter((x) => at(x) < at(p));
  if (k < 0 || (was.length === before.length && was.every((x, i) => x === before[i]))) {
    return null;
  }
  // the slot is drawn halfway between its neighbours, or a gap beyond the end card
  const size = stack ? g.bv : g.bu;
  const gap = g.fs * 0.6;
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
