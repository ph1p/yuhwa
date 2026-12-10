import type { Box, Point, ShapeName, Side } from './types.ts';
import { SHAPE_KINDS } from './extend.ts';
import { table } from './guard.ts';
import { f } from './inline.ts';

/**
 * The registered node shapes, in registration order. The built-in ones come
 * from the `shapes` plugin; `use()` adds every plugin's shapes here.
 */
export const SHAPES: ShapeName[] = [];

/**
 * other spellings of a shape (`db` → `cylinder`), filled by `use()` from
 * `ShapeKind.aliases`. They are not accepted: the linter names the shape to write.
 */
export const SHAPE_ALIASES: Record<string, ShapeName> = table({});

export function normalizeShape(s: string | undefined): ShapeName {
  if (!s) {
    return 'rounded';
  }
  const k = s.toLowerCase();
  if (SHAPE_KINDS.has(k)) {
    return k as ShapeName;
  }
  return 'rounded';
}

/** the outer size of a rounded box around content of `cw` × `ch`: the default for shapes without `size` */
export function boxSize(cw: number, ch: number): { w: number; h: number } {
  return { w: Math.max(cw + 44, 96), h: Math.max(ch + 28, 48) };
}

/** Grow a content box (text size) into the outer size for a shape. */
export function sizeForShape(shape: ShapeName, cw: number, ch: number): { w: number; h: number } {
  return SHAPE_KINDS.get(shape)?.size?.(cw, ch) ?? boxSize(cw, ch);
}

/** Vertical offset of the text centre inside a shape (e.g. below a cylinder's lid). */
export function textOffset(shape: ShapeName): number {
  return SHAPE_KINDS.get(shape)?.textOffset ?? 0;
}

/** SVG path data for the outline of a shape; a rounded box when no plugin registered it. */
export function shapePath(shape: ShapeName, b: Box, radius: number): string {
  const custom = SHAPE_KINDS.get(shape);
  if (custom) {
    return custom.path(b, radius);
  }
  return rectPath(b.x, b.y, b.w, b.h, Math.min(radius, b.w / 2, b.h / 2));
}

/** Extra decoration strokes (cylinder lid line, note fold) drawn over the fill. */
export function shapeDetail(shape: ShapeName, b: Box): string | null {
  return SHAPE_KINDS.get(shape)?.detail?.(b) ?? null;
}

export function rectPath(x: number, y: number, w: number, h: number, r: number): string {
  if (r <= 0) {
    return `M${f(x)},${f(y)}h${f(w)}v${f(h)}h${f(-w)}Z`;
  }
  return (
    `M${f(x + r)},${f(y)}H${f(x + w - r)}A${f(r)},${f(r)} 0 0 1 ${f(x + w)},${f(y + r)}` +
    `V${f(y + h - r)}A${f(r)},${f(r)} 0 0 1 ${f(x + w - r)},${f(y + h)}` +
    `H${f(x + r)}A${f(r)},${f(r)} 0 0 1 ${f(x)},${f(y + h - r)}` +
    `V${f(y + r)}A${f(r)},${f(r)} 0 0 1 ${f(x + r)},${f(y)}Z`
  );
}

export const SIDE_NORMAL: Record<Side, Point> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

/**
 * Point on the outline of a box for a port on `side`. `t` in [-1, 1] slides
 * the port along that side (0 = centre); `spread` is how much of the side can
 * host ports (fraction of its half-length). `depth(horiz, rel, u)` gives the
 * distance from the centre to the outline, for outlines that are not a box:
 * `horiz` is true on the top and bottom sides, `rel` the scaled position along
 * the side and `u` the offset in px.
 */
export function portOn(
  b: Box,
  side: Side,
  t: number,
  spread = 0.75,
  depth?: (horiz: boolean, rel: number, u: number) => number,
): Point {
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const s = Math.max(-1, Math.min(1, t)) * spread;
  const horiz = side === 'top' || side === 'bottom';
  const sign = side === 'bottom' || side === 'right' ? 1 : -1;
  // u = offset along the side, v = distance from centre to boundary
  const u = s * (horiz ? b.w / 2 : b.h / 2);
  const v = depth ? depth(horiz, s, u) : horiz ? b.h / 2 : b.w / 2;
  if (horiz) {
    return { x: cx + u, y: cy + sign * v };
  }
  return { x: cx + sign * v, y: cy + u };
}

/** Point on the outline of a shape for a port on `side`, see `portOn`. */
export function portPoint(shape: ShapeName, b: Box, side: Side, t: number): Point {
  const custom = SHAPE_KINDS.get(shape);
  return custom?.port ? custom.port(b, side, t) : portOn(b, side, t);
}
