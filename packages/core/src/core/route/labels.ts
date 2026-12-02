/** Edge labels and ends: where the label sits, and trimming the line for arrow heads. */
import type { Box, HeadKind, Point } from '../types.ts';
import { MARKER_KINDS } from '../extend.ts';
import { type Geo, type Item, type RouteCtx } from './types.ts';
import { add, dist, hits, inside, norm, pointAt, sub } from './geometry.ts';

const LABEL_TRIES = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74];
/**
 * Where along the edge the label goes: the middle, unless that lands on a
 * node, a group header or straddles a group border; then the nearest clear spot.
 */
export function labelSpot(samples: Point[], boxAt: (p: Point) => Box, it: Item, ctx: RouteCtx): Point {
  let best = pointAt(samples, 0.5);
  let bestCost = Infinity;
  for (const t of LABEL_TRIES) {
    const p = pointAt(samples, t);
    const b = boxAt(p);
    let cost = Math.abs(t - 0.5);
    for (const o of ctx.obstacles) {
      if (hits(b, o)) {
        cost += 4;
      }
    }
    for (const g of ctx.groups ?? []) {
      if (hits(b, g.header)) {
        cost += 3;
      } else if (hits(b, g.box) && !inside(b, g.box)) {
        cost += 2;
      }
    }
    if (cost < bestCost) {
      bestCost = cost;
      best = p;
    }
    if (cost < 1) {
      break;
    }
  }
  return best;
}

export const headSize = (w: number): number => 7 + w * 2;

export function trimFor(kind: HeadKind, hl: number, w: number): number {
  const m = MARKER_KINDS.get(kind);
  if (!m) {
    return 0;
  }
  return typeof m.inset === 'function' ? m.inset(hl, w) : (m.inset ?? 0);
}

/** Unit direction the path travels at its start or end (pointing outwards at the end, inwards at the start reversed). */
export function endDirection(g: Geo, which: 'start' | 'end'): Point {
  if (g.kind === 'poly') {
    const p = g.pts;
    if (which === 'end') {
      for (let i = p.length - 2; i >= 0; i--) {
        if (dist(p[i], p[p.length - 1]) > 0.5) {
          return norm(sub(p[p.length - 1], p[i]));
        }
      }
    } else {
      for (let i = 1; i < p.length; i++) {
        if (dist(p[i], p[0]) > 0.5) {
          return norm(sub(p[0], p[i]));
        }
      }
    }
    return { x: 1, y: 0 };
  }
  if (which === 'end') {
    const [p0, , c2, p1] = g.segs[g.segs.length - 1];
    return norm(sub(p1, dist(c2, p1) > 0.5 ? c2 : p0));
  }
  const [p0, c1, , p1] = g.segs[0];
  return norm(sub(p0, dist(c1, p0) > 0.5 ? c1 : p1));
}

export function trim(g: Geo, which: 'start' | 'end', amount: number): void {
  if (amount <= 0) {
    return;
  }
  if (g.kind === 'poly') {
    const p = g.pts;
    const [i, j] = which === 'end' ? [p.length - 1, p.length - 2] : [0, 1];
    const seg = dist(p[i], p[j]);
    if (seg < 0.5) {
      return;
    }
    p[i] = add(p[i], norm(sub(p[j], p[i])), Math.min(amount, seg * 0.9));
    return;
  }
  if (which === 'end') {
    const s = g.segs[g.segs.length - 1];
    const dir = norm(sub(dist(s[2], s[3]) > 0.5 ? s[2] : s[0], s[3]));
    s[3] = add(s[3], dir, amount);
    if (dist(s[2], s[3]) < amount) {
      s[2] = add(s[3], dir, amount);
    }
  } else {
    const s = g.segs[0];
    const dir = norm(sub(dist(s[1], s[0]) > 0.5 ? s[1] : s[3], s[0]));
    s[0] = add(s[0], dir, amount);
  }
}
