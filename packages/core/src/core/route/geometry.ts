/** Point and box maths, and sampling and drawing an edge's path. */
import type { Box, Point, Side } from '../types.ts';
import { type Geo } from './types.ts';
import { dedupe } from './paths.ts';

/** the four sides of a box (lint's `SIDES` adds `auto`) */
export const SIDES: Side[] = ['top', 'right', 'bottom', 'left'];

export const center = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
export const add = (p: Point, q: Point, k = 1): Point => ({ x: p.x + q.x * k, y: p.y + q.y * k });
export const sub = (p: Point, q: Point): Point => ({ x: p.x - q.x, y: p.y - q.y });
const len = (p: Point) => Math.hypot(p.x, p.y);
export const norm = (p: Point): Point => {
  const l = len(p) || 1;
  return { x: p.x / l, y: p.y / l };
};
export const dist = (p: Point, q: Point): number => len(sub(p, q));
const r2 = (n: number) => Math.round(n * 100) / 100;
export const hits = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export const inside = (a: Box, b: Box): boolean =>
  a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
// ---- geometry helpers --------------------------------------------------------

export function sample(g: Geo): Point[] {
  if (g.kind === 'poly') {
    return g.pts.map((p) => ({ ...p }));
  }
  const out: Point[] = [];
  for (const [p0, c1, c2, p1] of g.segs) {
    for (let i = out.length ? 1 : 0; i <= 16; i++) {
      out.push(bezier(p0, c1, c2, p1, i / 16));
    }
  }
  return out;
}

function bezier(p0: Point, c1: Point, c2: Point, p1: Point, t: number): Point {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p1.x,
    y: u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p1.y,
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
  let half = total * t;
  for (let i = 1; i < pts.length; i++) {
    const l = dist(pts[i - 1], pts[i]);
    if (half <= l && l > 0) {
      const t = half / l;
      return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t };
    }
    half -= l;
  }
  return pts[0] ?? { x: 0, y: 0 };
}

export function pathData(g: Geo): string {
  if (g.kind === 'cubic') {
    let s = `M${r2(g.segs[0][0].x)},${r2(g.segs[0][0].y)}`;
    for (const [, c1, c2, p1] of g.segs) {
      s += `C${r2(c1.x)},${r2(c1.y)} ${r2(c2.x)},${r2(c2.y)} ${r2(p1.x)},${r2(p1.y)}`;
    }
    return s;
  }
  const p = dedupe(g.pts);
  let s = `M${r2(p[0].x)},${r2(p[0].y)}`;
  for (let i = 1; i < p.length - 1; i++) {
    const prev = p[i - 1];
    const c = p[i];
    const next = p[i + 1];
    const r = Math.min(g.radius, dist(prev, c) / 2, dist(c, next) / 2);
    if (r < 0.5) {
      s += `L${r2(c.x)},${r2(c.y)}`;
      continue;
    }
    const a = add(c, norm(sub(prev, c)), r);
    const b = add(c, norm(sub(next, c)), r);
    s += `L${r2(a.x)},${r2(a.y)}Q${r2(c.x)},${r2(c.y)} ${r2(b.x)},${r2(b.y)}`;
  }
  const last = p[p.length - 1];
  return s + `L${r2(last.x)},${r2(last.y)}`;
}
