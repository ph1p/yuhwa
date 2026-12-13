/** The line itself: smooth curves and orthogonal (right-angle) routes. */
import type { Box, Point } from '../types.ts';
import { add, dist, norm, sub } from './geometry.ts';

export function smoothRoute(
  startPoint: Point,
  startNormal: Point,
  endPoint: Point,
  endNormal: Point,
  via: Point[],
): [Point, Point, Point, Point][] {
  if (!via.length) {
    const distance = dist(startPoint, endPoint);
    // facing away from each other? give the curve more room to turn
    const facing = startNormal.x * (endPoint.x - startPoint.x) + startNormal.y * (endPoint.y - startPoint.y) > 0;
    const pull = Math.max(28, Math.min(facing ? 160 : 220, distance * (facing ? 0.42 : 0.6)));
    return [[startPoint, add(startPoint, startNormal, pull), add(endPoint, endNormal, pull), endPoint]];
  }
  const points = [startPoint, ...via, endPoint];
  const tangents: Point[] = points.map((_, i) => {
    if (i === 0) {
      return startNormal;
    }
    if (i === points.length - 1) {
      return { x: -endNormal.x, y: -endNormal.y };
    }
    return norm(sub(points[i + 1], points[i - 1]));
  });
  const segs: [Point, Point, Point, Point][] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const length = dist(points[i], points[i + 1]);
    const startPull = i === 0 ? length * 0.45 : length / 3;
    const endPull = i === points.length - 2 ? length * 0.45 : length / 3;
    segs.push([
      points[i],
      add(points[i], tangents[i], startPull),
      add(points[i + 1], tangents[i + 1], -endPull),
      points[i + 1],
    ]);
  }
  return segs;
}

// ---- orthogonal routing ------------------------------------------------------

const STUB = 18;

export function orthoRoute(
  startPoint: Point,
  startNormal: Point,
  endPoint: Point,
  endNormal: Point,
  via: Point[],
  source: Box,
  target: Box,
  obstacles: Box[],
): Point[] {
  const startStub = add(startPoint, startNormal, STUB);
  const endStub = add(endPoint, endNormal, STUB);
  const pts: Point[] = [startPoint, startStub];
  let current = startStub;
  let heading: 'h' | 'v' = startNormal.x !== 0 ? 'h' : 'v';
  for (const waypoint of via) {
    if (Math.abs(waypoint.x - current.x) < 0.5 || Math.abs(waypoint.y - current.y) < 0.5) {
      pts.push(waypoint);
    } else if (heading === 'h') {
      pts.push({ x: waypoint.x, y: current.y }, waypoint);
      heading = 'v';
    } else {
      pts.push({ x: current.x, y: waypoint.y }, waypoint);
      heading = 'h';
    }
    current = waypoint;
  }
  const xs = [
    (current.x + endStub.x) / 2,
    Math.min(source.x, target.x) - 24,
    Math.max(source.x + source.w, target.x + target.w) + 24,
  ];
  const ys = [
    (current.y + endStub.y) / 2,
    Math.min(source.y, target.y) - 24,
    Math.max(source.y + source.h, target.y + target.h) + 24,
  ];
  const candidates: Point[][] = [[{ x: endStub.x, y: current.y }], [{ x: current.x, y: endStub.y }]];
  for (const laneX of xs) {
    candidates.push([
      { x: laneX, y: current.y },
      { x: laneX, y: endStub.y },
    ]);
  }
  for (const laneY of ys) {
    candidates.push([
      { x: current.x, y: laneY },
      { x: endStub.x, y: laneY },
    ]);
  }
  // every candidate stays inside the box around its points: only obstacles reaching into it can be hit
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const point of [...pts, ...candidates.flat(), endStub, endPoint]) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  const near = obstacles.filter(
    (obstacle) =>
      obstacle.x < maxX && obstacle.x + obstacle.w > minX && obstacle.y < maxY && obstacle.y + obstacle.h > minY,
  );
  let best: Point[] | null = null;
  let bestScore = Infinity;
  for (const candidate of candidates) {
    const full = simplify([...pts, ...candidate, endStub, endPoint]);
    const score = scoreOrtho(full, near);
    if (score < bestScore) {
      bestScore = score;
      best = full;
    }
  }
  return best!;
}

export function dedupe(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const point of points) {
    if (!out.length || dist(out[out.length - 1], point) > 0.5) {
      out.push(point);
    }
  }
  return out;
}

function simplify(points: Point[]): Point[] {
  const unique = dedupe(points);
  const out: Point[] = [];
  for (let i = 0; i < unique.length; i++) {
    if (out.length >= 1 && i < unique.length - 1) {
      const prev = out[out.length - 1];
      const next = unique[i + 1];
      const v1 = norm(sub(unique[i], prev));
      const v2 = norm(sub(next, unique[i]));
      // drop straight-through points but keep reversals so they get penalised
      if (Math.abs(v1.x * v2.y - v1.y * v2.x) < 1e-6 && v1.x * v2.x + v1.y * v2.y > 0) {
        continue;
      }
    }
    out.push(unique[i]);
  }
  return out;
}

function segHitsBox(from: Point, to: Point, box: Box): boolean {
  const margin = 2;
  const left = box.x + margin;
  const right = box.x + box.w - margin;
  const top = box.y + margin;
  const bottom = box.y + box.h - margin;
  if (Math.abs(from.y - to.y) < 0.5) {
    if (from.y <= top || from.y >= bottom) {
      return false;
    }
    return Math.max(from.x, to.x) > left && Math.min(from.x, to.x) < right;
  }
  if (Math.abs(from.x - to.x) < 0.5) {
    if (from.x <= left || from.x >= right) {
      return false;
    }
    return Math.max(from.y, to.y) > top && Math.min(from.y, to.y) < bottom;
  }
  return false;
}

function scoreOrtho(points: Point[], obstacles: Box[]): number {
  let length = 0;
  let reversals = 0;
  let hits = 0;
  for (let i = 1; i < points.length; i++) {
    length += dist(points[i - 1], points[i]);
    if (i >= 2) {
      const v1 = norm(sub(points[i - 1], points[i - 2]));
      const v2 = norm(sub(points[i], points[i - 1]));
      if (v1.x * v2.x + v1.y * v2.y < -0.5) {
        reversals++;
      }
    }
    for (const obstacle of obstacles) {
      if (segHitsBox(points[i - 1], points[i], obstacle)) {
        hits++;
      }
    }
  }
  return length + (points.length - 2) * 18 + reversals * 600 + hits * 400;
}
