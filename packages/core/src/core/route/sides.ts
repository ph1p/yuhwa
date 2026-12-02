/** Which side of a node an edge leaves by, and steering around obstacles. */
import type { Box, Direction, Point, Side } from '../types.ts';
import { portPoint, SIDE_NORMAL } from '../shapes.ts';
import { type EdgeEnd } from './types.ts';
import { center, hits, sample } from './geometry.ts';
import { smoothRoute } from './paths.ts';

/** Choose the side of `box` facing `target`. */
export function autoSide(box: Box, target: Point, other: Box | null, dir: Direction): Side {
  const c = center(box);
  const dx = target.x - c.x;
  const dy = target.y - c.y;
  let hgap = Math.abs(dx) - (box.w + (other?.w ?? 0)) / 2;
  let vgap = Math.abs(dy) - (box.h + (other?.h ?? 0)) / 2;
  if (dir === 'right' || dir === 'left') {
    hgap += 24;
  } else {
    vgap += 24;
  }
  if (hgap >= vgap) {
    return dx >= 0 ? 'right' : 'left';
  }
  return dy >= 0 ? 'bottom' : 'top';
}

export const OPPOSITE: Record<Side, Side> = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };

/** Facing side on the other axis, e.g. right -> top/bottom towards the target. */
function altSide(box: Box, target: Point, s: Side): Side {
  const c = center(box);
  if (s === 'left' || s === 'right') {
    return target.y >= c.y ? 'bottom' : 'top';
  }
  return target.x >= c.x ? 'right' : 'left';
}

/** `s`, the facing side on the other axis, and the far side too: two top ports arc over what sits between */
function turns(s: Side, box: Box, to: Point): Side[] {
  const alt = altSide(box, to, s);
  return [s, alt, OPPOSITE[alt]];
}

/** Pick the side combination whose provisional curve crosses the fewest other nodes. */
export function avoidObstacles(
  a: EdgeEnd,
  b: EdgeEnd,
  s0: Side,
  s1: Side,
  free0: boolean,
  free1: boolean,
  obstacles: Box[],
): [Side, Side] {
  // a curve between a and b stays near their joint box: skip far obstacles
  const m = 80;
  const x = Math.min(a.x, b.x) - m;
  const y = Math.min(a.y, b.y) - m;
  const near = { x, y, w: Math.max(a.x + a.w, b.x + b.w) + m - x, h: Math.max(a.y + a.h, b.y + b.h) + m - y };
  const others = obstacles.filter((o) => o !== a && o !== b && hits(o, near));
  if (!others.length) {
    return [s0, s1];
  }
  const c0 = free0 ? turns(s0, a, center(b)) : [s0];
  const c1 = free1 ? turns(s1, b, center(a)) : [s1];
  // fewest side changes first: the first pair that crosses nothing wins
  const pairs = c0.flatMap((x) => c1.map((y): [Side, Side] => [x, y]));
  const changes = ([x, y]: [Side, Side]) => +(x !== s0) + +(y !== s1);
  pairs.sort((p, q) => changes(p) - changes(q));
  let best = pairs[0];
  let bestHits = Infinity;
  for (const pair of pairs) {
    const [x, y] = pair;
    const S = portPoint(a.shape, a, x, 0);
    const E = portPoint(b.shape, b, y, 0);
    const pts = sample({ kind: 'cubic', segs: smoothRoute(S, SIDE_NORMAL[x], E, SIDE_NORMAL[y], []) });
    let hits = 0;
    for (const o of others) {
      if (pts.some((p) => p.x > o.x + 2 && p.x < o.x + o.w - 2 && p.y > o.y + 2 && p.y < o.y + o.h - 2)) {
        hits++;
      }
    }
    if (!hits) {
      return pair;
    }
    // pairs are sorted: on a tie the earlier pair changes fewer sides
    if (hits < bestHits) {
      [best, bestHits] = [pair, hits];
    }
  }
  return best;
}
