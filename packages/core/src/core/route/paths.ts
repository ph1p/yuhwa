/** The line itself: smooth curves and orthogonal (right-angle) routes. */
import type { Box, Point } from '../types.ts';
import { add, dist, norm, sub } from './geometry.ts';

export function smoothRoute(S: Point, n0: Point, E: Point, n1: Point, via: Point[]): [Point, Point, Point, Point][] {
  if (!via.length) {
    const dd = dist(S, E);
    // facing away from each other? give the curve more room to turn
    const facing = n0.x * (E.x - S.x) + n0.y * (E.y - S.y) > 0;
    const k = Math.max(28, Math.min(facing ? 160 : 220, dd * (facing ? 0.42 : 0.6)));
    return [[S, add(S, n0, k), add(E, n1, k), E]];
  }
  const P = [S, ...via, E];
  const T: Point[] = P.map((_, i) => {
    if (i === 0) {
      return n0;
    }
    if (i === P.length - 1) {
      return { x: -n1.x, y: -n1.y };
    }
    return norm(sub(P[i + 1], P[i - 1]));
  });
  const segs: [Point, Point, Point, Point][] = [];
  for (let i = 0; i < P.length - 1; i++) {
    const l = dist(P[i], P[i + 1]);
    const k0 = i === 0 ? l * 0.45 : l / 3;
    const k1 = i === P.length - 2 ? l * 0.45 : l / 3;
    segs.push([P[i], add(P[i], T[i], k0), add(P[i + 1], T[i + 1], -k1), P[i + 1]]);
  }
  return segs;
}

// ---- orthogonal routing ------------------------------------------------------

const STUB = 18;

export function orthoRoute(
  S: Point,
  n0: Point,
  E: Point,
  n1: Point,
  via: Point[],
  a: Box,
  b: Box,
  obstacles: Box[],
): Point[] {
  const A = add(S, n0, STUB);
  const B = add(E, n1, STUB);
  const pts: Point[] = [S, A];
  let cur = A;
  let heading: 'h' | 'v' = n0.x !== 0 ? 'h' : 'v';
  for (const T of via) {
    if (Math.abs(T.x - cur.x) < 0.5 || Math.abs(T.y - cur.y) < 0.5) {
      pts.push(T);
    } else if (heading === 'h') {
      pts.push({ x: T.x, y: cur.y }, T);
      heading = 'v';
    } else {
      pts.push({ x: cur.x, y: T.y }, T);
      heading = 'h';
    }
    cur = T;
  }
  const xs = [(cur.x + B.x) / 2, Math.min(a.x, b.x) - 24, Math.max(a.x + a.w, b.x + b.w) + 24];
  const ys = [(cur.y + B.y) / 2, Math.min(a.y, b.y) - 24, Math.max(a.y + a.h, b.y + b.h) + 24];
  const candidates: Point[][] = [[{ x: B.x, y: cur.y }], [{ x: cur.x, y: B.y }]];
  for (const mx of xs) {
    candidates.push([
      { x: mx, y: cur.y },
      { x: mx, y: B.y },
    ]);
  }
  for (const my of ys) {
    candidates.push([
      { x: cur.x, y: my },
      { x: B.x, y: my },
    ]);
  }
  // every candidate stays inside the box around its points: only obstacles reaching into it can be hit
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const q of [...pts, ...candidates.flat(), B, E]) {
    x0 = Math.min(x0, q.x);
    y0 = Math.min(y0, q.y);
    x1 = Math.max(x1, q.x);
    y1 = Math.max(y1, q.y);
  }
  const near = obstacles.filter((o) => o.x < x1 && o.x + o.w > x0 && o.y < y1 && o.y + o.h > y0);
  let best: Point[] | null = null;
  let bestScore = Infinity;
  for (const c of candidates) {
    const full = simplify([...pts, ...c, B, E]);
    const s = scoreOrtho(full, near);
    if (s < bestScore) {
      bestScore = s;
      best = full;
    }
  }
  return best!;
}

export function dedupe(p: Point[]): Point[] {
  const out: Point[] = [];
  for (const q of p) {
    if (!out.length || dist(out[out.length - 1], q) > 0.5) {
      out.push(q);
    }
  }
  return out;
}

function simplify(p: Point[]): Point[] {
  const d = dedupe(p);
  const out: Point[] = [];
  for (let i = 0; i < d.length; i++) {
    if (out.length >= 1 && i < d.length - 1) {
      const prev = out[out.length - 1];
      const next = d[i + 1];
      const v1 = norm(sub(d[i], prev));
      const v2 = norm(sub(next, d[i]));
      // drop straight-through points but keep reversals so they get penalised
      if (Math.abs(v1.x * v2.y - v1.y * v2.x) < 1e-6 && v1.x * v2.x + v1.y * v2.y > 0) {
        continue;
      }
    }
    out.push(d[i]);
  }
  return out;
}

function segHitsBox(p: Point, q: Point, b: Box): boolean {
  const m = 2;
  const x0 = b.x + m;
  const x1 = b.x + b.w - m;
  const y0 = b.y + m;
  const y1 = b.y + b.h - m;
  if (Math.abs(p.y - q.y) < 0.5) {
    if (p.y <= y0 || p.y >= y1) {
      return false;
    }
    return Math.max(p.x, q.x) > x0 && Math.min(p.x, q.x) < x1;
  }
  if (Math.abs(p.x - q.x) < 0.5) {
    if (p.x <= x0 || p.x >= x1) {
      return false;
    }
    return Math.max(p.y, q.y) > y0 && Math.min(p.y, q.y) < y1;
  }
  return false;
}

function scoreOrtho(p: Point[], obstacles: Box[]): number {
  let length = 0;
  let reversals = 0;
  let hits = 0;
  for (let i = 1; i < p.length; i++) {
    length += dist(p[i - 1], p[i]);
    if (i >= 2) {
      const v1 = norm(sub(p[i - 1], p[i - 2]));
      const v2 = norm(sub(p[i], p[i - 1]));
      if (v1.x * v2.x + v1.y * v2.y < -0.5) {
        reversals++;
      }
    }
    for (const o of obstacles) {
      if (segHitsBox(p[i - 1], p[i], o)) {
        hits++;
      }
    }
  }
  return length + (p.length - 2) * 18 + reversals * 600 + hits * 400;
}
