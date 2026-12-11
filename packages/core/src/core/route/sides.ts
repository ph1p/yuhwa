/** Which side of a node an edge leaves by, and steering around obstacles. */
import type { Box, Direction, Point, Side } from '../types.ts';
import { portPoint, SIDE_NORMAL } from '../shapes.ts';
import { type EdgeEnd } from './types.ts';
import { center, hits, sample } from './geometry.ts';
import { smoothRoute } from './paths.ts';

/** Choose the side of `box` facing `target`. */
export function autoSide(box: Box, target: Point, other: Box | null, dir: Direction): Side {
  const boxCenter = center(box);
  const dx = target.x - boxCenter.x;
  const dy = target.y - boxCenter.y;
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
function altSide(box: Box, target: Point, side: Side): Side {
  const boxCenter = center(box);
  if (side === 'left' || side === 'right') {
    return target.y >= boxCenter.y ? 'bottom' : 'top';
  }
  return target.x >= boxCenter.x ? 'right' : 'left';
}

/** `side`, the facing side on the other axis, and the far side too: two top ports arc over what sits between */
function turns(side: Side, box: Box, to: Point) {
  const alt = altSide(box, to, side);
  return [side, alt, OPPOSITE[alt]];
}

/** Pick the side combination whose provisional curve crosses the fewest other nodes. */
export function avoidObstacles(
  source: EdgeEnd,
  target: EdgeEnd,
  fromSide: Side,
  toSide: Side,
  freeFrom: boolean,
  freeTo: boolean,
  obstacles: Box[],
): [Side, Side] {
  // a curve between source and target stays near their joint box: skip far obstacles
  const margin = 80;
  const x = Math.min(source.x, target.x) - margin;
  const y = Math.min(source.y, target.y) - margin;
  const near = {
    x,
    y,
    w: Math.max(source.x + source.w, target.x + target.w) + margin - x,
    h: Math.max(source.y + source.h, target.y + target.h) + margin - y,
  };
  const others = obstacles.filter((obstacle) => obstacle !== source && obstacle !== target && hits(obstacle, near));
  if (!others.length) {
    return [fromSide, toSide];
  }
  const fromSides = freeFrom ? turns(fromSide, source, center(target)) : [fromSide];
  const toSides = freeTo ? turns(toSide, target, center(source)) : [toSide];
  // fewest side changes first: the first pair that crosses nothing wins
  const pairs = fromSides.flatMap((fromChoice) => toSides.map((toChoice): [Side, Side] => [fromChoice, toChoice]));
  const changes = ([fromChoice, toChoice]: [Side, Side]) => +(fromChoice !== fromSide) + +(toChoice !== toSide);
  pairs.sort((left, right) => changes(left) - changes(right));
  let best = pairs[0];
  let bestHits = Infinity;
  for (const pair of pairs) {
    const [fromChoice, toChoice] = pair;
    const startPoint = portPoint(source.shape, source, fromChoice, 0);
    const endPoint = portPoint(target.shape, target, toChoice, 0);
    const pts = sample({
      kind: 'cubic',
      segs: smoothRoute(startPoint, SIDE_NORMAL[fromChoice], endPoint, SIDE_NORMAL[toChoice], []),
    });
    let hits = 0;
    for (const obstacle of others) {
      if (
        pts.some(
          (point) =>
            point.x > obstacle.x + 2 &&
            point.x < obstacle.x + obstacle.w - 2 &&
            point.y > obstacle.y + 2 &&
            point.y < obstacle.y + obstacle.h - 2,
        )
      ) {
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
