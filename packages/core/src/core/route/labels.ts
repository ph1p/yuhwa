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
export function labelSpot(samples: Point[], boxAt: (point: Point) => Box, it: Item, ctx: RouteCtx): Point {
  let best = pointAt(samples, 0.5);
  let bestCost = Infinity;
  for (const fraction of LABEL_TRIES) {
    const point = pointAt(samples, fraction);
    const box = boxAt(point);
    let cost = Math.abs(fraction - 0.5);
    for (const obstacle of ctx.obstacles) {
      if (hits(box, obstacle)) {
        cost += 4;
      }
    }
    for (const group of ctx.groups ?? []) {
      if (hits(box, group.header)) {
        cost += 3;
      } else if (hits(box, group.box) && !inside(box, group.box)) {
        cost += 2;
      }
    }
    if (cost < bestCost) {
      bestCost = cost;
      best = point;
    }
    if (cost < 1) {
      break;
    }
  }
  return best;
}

export const headSize = (width: number): number => 7 + width * 2;

export function trimFor(kind: HeadKind, headLength: number, width: number): number {
  const marker = MARKER_KINDS.get(kind);
  if (!marker) {
    return 0;
  }
  return typeof marker.inset === 'function' ? marker.inset(headLength, width) : (marker.inset ?? 0);
}

/** Unit direction the path travels at its start or end (pointing outwards at the end, inwards at the start reversed). */
export function endDirection(geo: Geo, which: 'start' | 'end'): Point {
  if (geo.kind === 'poly') {
    const points = geo.pts;
    if (which === 'end') {
      for (let i = points.length - 2; i >= 0; i--) {
        if (dist(points[i], points[points.length - 1]) > 0.5) {
          return norm(sub(points[points.length - 1], points[i]));
        }
      }
    } else {
      for (let i = 1; i < points.length; i++) {
        if (dist(points[i], points[0]) > 0.5) {
          return norm(sub(points[0], points[i]));
        }
      }
    }
    return { x: 1, y: 0 };
  }
  if (which === 'end') {
    const [p0, , c2, p1] = geo.segs[geo.segs.length - 1];
    return norm(sub(p1, dist(c2, p1) > 0.5 ? c2 : p0));
  }
  const [p0, c1, , p1] = geo.segs[0];
  return norm(sub(p0, dist(c1, p0) > 0.5 ? c1 : p1));
}

export function trim(geo: Geo, which: 'start' | 'end', amount: number): void {
  if (amount <= 0) {
    return;
  }
  if (geo.kind === 'poly') {
    const points = geo.pts;
    const [i, j] = which === 'end' ? [points.length - 1, points.length - 2] : [0, 1];
    const seg = dist(points[i], points[j]);
    if (seg < 0.5) {
      return;
    }
    points[i] = add(points[i], norm(sub(points[j], points[i])), Math.min(amount, seg * 0.9));
    return;
  }
  if (which === 'end') {
    const segment = geo.segs[geo.segs.length - 1];
    const dir = norm(sub(dist(segment[2], segment[3]) > 0.5 ? segment[2] : segment[0], segment[3]));
    segment[3] = add(segment[3], dir, amount);
    if (dist(segment[2], segment[3]) < amount) {
      segment[2] = add(segment[3], dir, amount);
    }
  } else {
    const segment = geo.segs[0];
    const dir = norm(sub(dist(segment[1], segment[0]) > 0.5 ? segment[1] : segment[3], segment[0]));
    segment[0] = add(segment[0], dir, amount);
  }
}
