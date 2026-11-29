/**
 * Lookup tables for what plugins add to the drawing pipeline: node shapes,
 * edge markers and hooks. Kept apart from plugin.ts so shapes/route/render can
 * read them without importing the registry.
 */
import type { Box, Diagram, Layout, Point } from './types.ts';
import { f } from './inline.ts';
import { headSize } from './route.ts';

/** A node shape: `[shape: cloud]` */
export interface ShapeKind {
  name: string;
  /** SVG path data for the outline inside `b` */
  path(b: Box, radius: number): string;
  /** grow the content size (text) into the outer size; defaults to a rounded box's padding */
  size?(cw: number, ch: number): { w: number; h: number };
  /** extra strokes drawn over the fill (a lid, a fold) */
  detail?(b: Box): string | null;
}

/** An edge end marker: `[head: cross]`, `[tail: crow]` */
export interface MarkerKind {
  name: string;
  /**
   * SVG for the marker. `at` is the tip, `angle` the direction of travel into
   * the tip (radians), `size` the default arrow length for this line width.
   */
  render(at: Point, angle: number, ctx: { color: string; width: number; size: number }): string;
  /** how far the line stops short of the tip, px (default: 0) */
  inset?: number | ((size: number, width: number) => number);
}

export const SHAPE_KINDS: Map<string, ShapeKind> = new Map();
export const MARKER_KINDS: Map<string, MarkerKind> = new Map();
export const AFTER_LAYOUT: ((L: Layout, d: Diagram) => void)[] = [];
export const POST_RENDER: ((svg: string, d: Diagram, L: Layout) => string)[] = [];

/**
 * An edge end marker with its tip at `at`, pointing along `angle`: arrow,
 * open, dot, diamond, bar or a plugin's marker. `L` is its length; graph
 * edges size it from the stroke width, panels pass their own.
 */
export function renderHead(
  at: Point,
  angle: number,
  kind: string,
  color: string,
  w: number,
  L: number = headSize(w),
): string {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // local frame: x points along travel direction (towards tip), y perpendicular
  const P = (x: number, y: number) => `${f(at.x + x * cos - y * sin)},${f(at.y + x * sin + y * cos)}`;
  switch (kind) {
    case 'arrow':
      return `<path d="M${P(0, 0)}L${P(-L, L * 0.5)}Q${P(-L * 0.78, 0)} ${P(-L, -L * 0.5)}Z" fill="${color}" stroke="${color}" stroke-width="${f(w * 0.5)}" stroke-linejoin="round"/>`;
    case 'open':
      return `<path d="M${P(-L * 0.95, L * 0.55)}L${P(0, 0)}L${P(-L * 0.95, -L * 0.55)}" fill="none" stroke="${color}" stroke-width="${f(w)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 'dot': {
      const r = L * 0.36;
      return `<circle cx="${P(-r, 0).split(',')[0]}" cy="${P(-r, 0).split(',')[1]}" r="${f(r)}" fill="${color}"/>`;
    }
    case 'diamond':
      return `<path d="M${P(0, 0)}L${P(-L * 0.8, L * 0.45)}L${P(-L * 1.6, 0)}L${P(-L * 0.8, -L * 0.45)}Z" fill="${color}"/>`;
    case 'bar':
      return `<path d="M${P(-4, L * 0.6)}L${P(-4, -L * 0.6)}" stroke="${color}" stroke-width="${f(w * 1.2)}" stroke-linecap="round"/>`;
    default: {
      const m = MARKER_KINDS.get(kind);
      return m ? m.render(at, angle, { color, width: w, size: L }) : '';
    }
  }
}
