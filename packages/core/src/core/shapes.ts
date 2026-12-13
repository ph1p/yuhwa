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

export function normalizeShape(name: string | undefined): ShapeName {
  if (!name) {
    return 'rounded';
  }
  const lower = name.toLowerCase();
  if (SHAPE_KINDS.has(lower)) {
    return lower as ShapeName;
  }
  return 'rounded';
}

/** the outer size of a rounded box around content of `cw` × `ch`: the default for shapes without `size` */
export function boxSize(contentWidth: number, contentHeight: number): { w: number; h: number } {
  return { w: Math.max(contentWidth + 44, 96), h: Math.max(contentHeight + 28, 48) };
}

/** Grow a content box (text size) into the outer size for a shape. */
export function sizeForShape(shape: ShapeName, contentWidth: number, contentHeight: number): { w: number; h: number } {
  return SHAPE_KINDS.get(shape)?.size?.(contentWidth, contentHeight) ?? boxSize(contentWidth, contentHeight);
}

/** Vertical offset of the text centre inside a shape (e.g. below a cylinder's lid). */
export function textOffset(shape: ShapeName): number {
  return SHAPE_KINDS.get(shape)?.textOffset ?? 0;
}

/** SVG path data for the outline of a shape; a rounded box when no plugin registered it. */
export function shapePath(shape: ShapeName, box: Box, radius: number): string {
  const custom = SHAPE_KINDS.get(shape);
  if (custom) {
    return custom.path(box, radius);
  }
  return rectPath(box.x, box.y, box.w, box.h, Math.min(radius, box.w / 2, box.h / 2));
}

/** Extra decoration strokes (cylinder lid line, note fold) drawn over the fill. */
export function shapeDetail(shape: ShapeName, box: Box): string | null {
  return SHAPE_KINDS.get(shape)?.detail?.(box) ?? null;
}

export function rectPath(x: number, y: number, width: number, height: number, radius: number): string {
  if (radius <= 0) {
    return `M${f(x)},${f(y)}h${f(width)}v${f(height)}h${f(-width)}Z`;
  }
  return (
    `M${f(x + radius)},${f(y)}H${f(x + width - radius)}A${f(radius)},${f(radius)} 0 0 1 ${f(x + width)},${f(y + radius)}` +
    `V${f(y + height - radius)}A${f(radius)},${f(radius)} 0 0 1 ${f(x + width - radius)},${f(y + height)}` +
    `H${f(x + radius)}A${f(radius)},${f(radius)} 0 0 1 ${f(x)},${f(y + height - radius)}` +
    `V${f(y + radius)}A${f(radius)},${f(radius)} 0 0 1 ${f(x + radius)},${f(y)}Z`
  );
}

export const SIDE_NORMAL: Record<Side, Point> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

/**
 * Point on the outline of a box for a port on `side`. `slide` in [-1, 1] slides
 * the port along that side (0 = centre); `spread` is how much of the side can
 * host ports (fraction of its half-length). `depth(horiz, rel, along)` gives the
 * distance from the centre to the outline, for outlines that are not a box:
 * `horiz` is true on the top and bottom sides, `rel` the scaled position along
 * the side and `along` the offset in px.
 */
export function portOn(
  box: Box,
  side: Side,
  slide: number,
  spread = 0.75,
  depth?: (horiz: boolean, rel: number, along: number) => number,
): Point {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const scaled = Math.max(-1, Math.min(1, slide)) * spread;
  const horiz = side === 'top' || side === 'bottom';
  const sign = side === 'bottom' || side === 'right' ? 1 : -1;
  const along = scaled * (horiz ? box.w / 2 : box.h / 2);
  const distance = depth ? depth(horiz, scaled, along) : horiz ? box.h / 2 : box.w / 2;
  if (horiz) {
    return { x: cx + along, y: cy + sign * distance };
  }
  return { x: cx + sign * distance, y: cy + along };
}

/** Point on the outline of a shape for a port on `side`, see `portOn`. */
export function portPoint(shape: ShapeName, box: Box, side: Side, slide: number): Point {
  const custom = SHAPE_KINDS.get(shape);
  return custom?.port ? custom.port(box, side, slide) : portOn(box, side, slide);
}
