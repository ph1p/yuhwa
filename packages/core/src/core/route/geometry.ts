/** Point and box maths, and sampling and drawing an edge's path. */
import type { Box, Point, Side } from '../types.ts';
import { type Geo } from './types.ts';
import { dedupe } from './paths.ts';

/** the four sides of a box (lint's `SIDES` adds `auto`) */
export const SIDES: Side[] = ['top', 'right', 'bottom', 'left'];

export const center = (box: Box): Point => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
export const add = (point: Point, offset: Point, scale = 1): Point => ({
  x: point.x + offset.x * scale,
  y: point.y + offset.y * scale,
});
export const sub = (point: Point, other: Point): Point => ({ x: point.x - other.x, y: point.y - other.y });
const magnitude = (vector: Point) => Math.hypot(vector.x, vector.y);
export const norm = (vector: Point): Point => {
  const length = magnitude(vector) || 1;
  return { x: vector.x / length, y: vector.y / length };
};
export const dist = (from: Point, to: Point): number => magnitude(sub(from, to));
const round2 = (value: number) => Math.round(value * 100) / 100;
export const hits = (box: Box, other: Box): boolean =>
  box.x < other.x + other.w && other.x < box.x + box.w && box.y < other.y + other.h && other.y < box.y + box.h;
export const inside = (inner: Box, outer: Box): boolean =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.w <= outer.x + outer.w &&
  inner.y + inner.h <= outer.y + outer.h;

export function sample(geo: Geo): Point[] {
  if (geo.kind === 'poly') {
    return geo.pts.map((point) => ({ ...point }));
  }
  const points: Point[] = [];
  for (const [p0, c1, c2, p1] of geo.segs) {
    for (let i = points.length ? 1 : 0; i <= 16; i++) {
      points.push(bezier(p0, c1, c2, p1, i / 16));
    }
  }
  return points;
}

function bezier(p0: Point, c1: Point, c2: Point, p1: Point, t: number): Point {
  const inverse = 1 - t;
  return {
    x:
      inverse * inverse * inverse * p0.x +
      3 * inverse * inverse * t * c1.x +
      3 * inverse * t * t * c2.x +
      t * t * t * p1.x,
    y:
      inverse * inverse * inverse * p0.y +
      3 * inverse * inverse * t * c1.y +
      3 * inverse * t * t * c2.y +
      t * t * t * p1.y,
  };
}

export function pointAtHalf(pts: Point[]): Point {
  return pointAt(pts, 0.5);
}

/** the point at fraction `t` of the polyline's length */
export function pointAt(pts: Point[], t: number): Point {
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += dist(pts[i - 1], pts[i]);
  }
  let remaining = total * t;
  for (let i = 1; i < pts.length; i++) {
    const segment = dist(pts[i - 1], pts[i]);
    if (remaining <= segment && segment > 0) {
      const fraction = remaining / segment;
      return {
        x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * fraction,
        y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * fraction,
      };
    }
    remaining -= segment;
  }
  return pts[0] ?? { x: 0, y: 0 };
}

export function pathData(geo: Geo): string {
  if (geo.kind === 'cubic') {
    let path = `M${round2(geo.segs[0][0].x)},${round2(geo.segs[0][0].y)}`;
    for (const [, c1, c2, p1] of geo.segs) {
      path += `C${round2(c1.x)},${round2(c1.y)} ${round2(c2.x)},${round2(c2.y)} ${round2(p1.x)},${round2(p1.y)}`;
    }
    return path;
  }
  const points = dedupe(geo.pts);
  let path = `M${round2(points[0].x)},${round2(points[0].y)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const corner = points[i];
    const next = points[i + 1];
    const radius = Math.min(geo.radius, dist(prev, corner) / 2, dist(corner, next) / 2);
    if (radius < 0.5) {
      path += `L${round2(corner.x)},${round2(corner.y)}`;
      continue;
    }
    const entry = add(corner, norm(sub(prev, corner)), radius);
    const exit = add(corner, norm(sub(next, corner)), radius);
    path += `L${round2(entry.x)},${round2(entry.y)}Q${round2(corner.x)},${round2(corner.y)} ${round2(exit.x)},${round2(exit.y)}`;
  }
  const last = points[points.length - 1];
  return path + `L${round2(last.x)},${round2(last.y)}`;
}
