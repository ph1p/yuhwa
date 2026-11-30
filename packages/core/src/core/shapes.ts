import type { Box, Point, ShapeName, Side } from './types.ts';
import { SHAPE_KINDS } from './extend.ts';
import { table } from './guard.ts';

export const SHAPES: ShapeName[] = [
  'rounded',
  'box',
  'pill',
  'circle',
  'ellipse',
  'diamond',
  'hexagon',
  'cylinder',
  'parallelogram',
  'document',
  'note',
  'text',
];

export const SHAPE_ALIASES: Record<string, ShapeName> = table({
  rect: 'box',
  rectangle: 'box',
  square: 'box',
  round: 'rounded',
  stadium: 'pill',
  capsule: 'pill',
  oval: 'ellipse',
  rhombus: 'diamond',
  decision: 'diamond',
  database: 'cylinder',
  db: 'cylinder',
  storage: 'cylinder',
  doc: 'document',
  io: 'parallelogram',
  sticky: 'note',
  label: 'text',
  plain: 'text',
  none: 'text',
});

export function normalizeShape(s: string | undefined): ShapeName {
  if (!s) return 'rounded';
  const k = s.toLowerCase();
  if ((SHAPES as string[]).includes(k) || SHAPE_KINDS.has(k)) return k as ShapeName;
  return SHAPE_ALIASES[k] ?? 'rounded';
}

/** Grow a content box (text size) into the outer size for a shape. */
export function sizeForShape(shape: ShapeName, cw: number, ch: number): { w: number; h: number } {
  const custom = SHAPE_KINDS.get(shape);
  if (custom?.size) return custom.size(cw, ch);
  const padX = 22;
  const padY = 14;
  let w = cw + padX * 2;
  let h = ch + padY * 2;
  switch (shape) {
    case 'circle': {
      const d = Math.max(Math.hypot(cw, ch) + 16, 64);
      return { w: d, h: d };
    }
    case 'ellipse':
      return { w: Math.max((cw + 16) * 1.42, 90), h: Math.max((ch + 12) * 1.42, 50) };
    case 'diamond':
      return { w: Math.max(cw * 1.6 + 40, 100), h: Math.max(ch * 1.8 + 32, 70) };
    case 'hexagon':
      h = Math.max(h, 48);
      return { w: w + h * 0.4, h };
    case 'cylinder':
      return { w: Math.max(w, 96), h: Math.max(h + 18, 66) };
    case 'parallelogram':
      return { w: w + 24, h: Math.max(h, 48) };
    case 'document':
      return { w: Math.max(w, 96), h: Math.max(h + 10, 56) };
    case 'note':
      return { w: Math.max(w + 8, 96), h: Math.max(h, 48) };
    case 'pill':
      return { w: Math.max(w + 8, 96), h: Math.max(h, 44) };
    case 'text':
      return { w: cw + 12, h: ch + 8 };
    default:
      return { w: Math.max(w, 96), h: Math.max(h, 48) };
  }
}

/** Vertical offset of the text centre inside a shape (e.g. below a cylinder's lid). */
export function textOffset(shape: ShapeName): number {
  if (shape === 'cylinder') return 5;
  if (shape === 'document') return -4;
  return 0;
}

const f = (n: number) => (Math.round(n * 100) / 100).toString();

/** SVG path data for the outline of a shape. */
export function shapePath(shape: ShapeName, b: Box, radius: number): string {
  const custom = SHAPE_KINDS.get(shape);
  if (custom) return custom.path(b, radius);
  const { x, y, w, h } = b;
  const r = Math.min(radius, w / 2, h / 2);
  switch (shape) {
    case 'box':
      return rectPath(x, y, w, h, Math.min(r, 3));
    case 'pill':
      return rectPath(x, y, w, h, h / 2);
    case 'circle':
    case 'ellipse': {
      const rx = w / 2;
      const ry = h / 2;
      const cx = x + rx;
      return `M${f(cx - rx)},${f(y + ry)}a${f(rx)},${f(ry)} 0 1,0 ${f(rx * 2)},0a${f(rx)},${f(ry)} 0 1,0 ${f(-rx * 2)},0Z`;
    }
    case 'diamond':
      return `M${f(x + w / 2)},${f(y)}L${f(x + w)},${f(y + h / 2)}L${f(x + w / 2)},${f(y + h)}L${f(x)},${f(y + h / 2)}Z`;
    case 'hexagon': {
      const i = Math.min(h * 0.3, w / 4);
      return `M${f(x + i)},${f(y)}L${f(x + w - i)},${f(y)}L${f(x + w)},${f(y + h / 2)}L${f(x + w - i)},${f(y + h)}L${f(x + i)},${f(y + h)}L${f(x)},${f(y + h / 2)}Z`;
    }
    case 'parallelogram': {
      const s = Math.min(16, w / 5);
      return `M${f(x + s)},${f(y)}L${f(x + w)},${f(y)}L${f(x + w - s)},${f(y + h)}L${f(x)},${f(y + h)}Z`;
    }
    case 'cylinder': {
      const ry = Math.min(9, h / 6);
      const rx = w / 2;
      return (
        `M${f(x)},${f(y + ry)}a${f(rx)},${f(ry)} 0 0,1 ${f(w)},0` +
        `L${f(x + w)},${f(y + h - ry)}a${f(rx)},${f(ry)} 0 0,1 ${f(-w)},0Z`
      );
    }
    case 'document': {
      const wv = Math.min(8, h / 6);
      return (
        `M${f(x + r)},${f(y)}L${f(x + w - r)},${f(y)}Q${f(x + w)},${f(y)} ${f(x + w)},${f(y + r)}` +
        `L${f(x + w)},${f(y + h - wv)}C${f(x + w * 0.75)},${f(y + h - wv * 3)} ${f(x + w * 0.25)},${f(y + h + wv)} ${f(x)},${f(y + h - wv)}` +
        `L${f(x)},${f(y + r)}Q${f(x)},${f(y)} ${f(x + r)},${f(y)}Z`
      );
    }
    case 'note': {
      const c = Math.min(14, w / 5, h / 3);
      return `M${f(x)},${f(y)}L${f(x + w - c)},${f(y)}L${f(x + w)},${f(y + c)}L${f(x + w)},${f(y + h)}L${f(x)},${f(y + h)}Z`;
    }
    default:
      return rectPath(x, y, w, h, r);
  }
}

/** Extra decoration strokes (cylinder lid line, note fold) drawn over the fill. */
export function shapeDetail(shape: ShapeName, b: Box): string | null {
  const custom = SHAPE_KINDS.get(shape);
  if (custom) return custom.detail?.(b) ?? null;
  const { x, y, w, h } = b;
  if (shape === 'cylinder') {
    const ry = Math.min(9, h / 6);
    return `M${f(x)},${f(y + ry)}a${f(w / 2)},${f(ry)} 0 0,0 ${f(w)},0`;
  }
  if (shape === 'note') {
    const c = Math.min(14, w / 5, h / 3);
    return `M${f(x + w - c)},${f(y)}L${f(x + w - c)},${f(y + c)}L${f(x + w)},${f(y + c)}`;
  }
  return null;
}

function rectPath(x: number, y: number, w: number, h: number, r: number): string {
  if (r <= 0) return `M${f(x)},${f(y)}h${f(w)}v${f(h)}h${f(-w)}Z`;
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

/** How much of a side can host ports (fraction of the side's half-length). */
function portSpread(shape: ShapeName): number {
  if (shape === 'circle' || shape === 'ellipse' || shape === 'diamond') return 0.45;
  if (shape === 'hexagon' || shape === 'pill') return 0.55;
  return 0.75;
}

/**
 * Point on the outline of a shape for a port on `side`.
 * `t` in [-1, 1] slides the port along that side (0 = centre).
 */
export function portPoint(shape: ShapeName, b: Box, side: Side, t: number): Point {
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const a = b.w / 2;
  const bb = b.h / 2;
  const s = Math.max(-1, Math.min(1, t)) * portSpread(shape);
  const horiz = side === 'top' || side === 'bottom';
  const sign = side === 'bottom' || side === 'right' ? 1 : -1;
  // u = offset along the side, v = distance from centre to boundary
  const u = s * (horiz ? a : bb);
  let v: number;
  const rel = s; // relative position along side
  switch (shape) {
    case 'circle':
    case 'ellipse':
      v = (horiz ? bb : a) * Math.sqrt(Math.max(0, 1 - rel * rel));
      break;
    case 'diamond':
      v = (horiz ? bb : a) * (1 - Math.abs(rel));
      break;
    case 'hexagon':
      if (horiz) v = bb;
      else {
        const i = Math.min(b.h * 0.3, b.w / 4);
        v = a - i * Math.abs(rel);
      }
      break;
    case 'pill':
      if (horiz) v = bb;
      else {
        const r = bb;
        v = a - r + Math.sqrt(Math.max(0, r * r - u * u));
      }
      break;
    case 'cylinder':
      if (horiz) {
        // lid / base are ellipses of height 2*ry
        const ry = Math.min(9, b.h / 6);
        v = bb - ry + ry * Math.sqrt(Math.max(0, 1 - rel * rel));
      } else v = a;
      break;
    default:
      v = horiz ? bb : a;
  }
  if (horiz) return { x: cx + u, y: cy + sign * v };
  return { x: cx + sign * v, y: cy + u };
}
