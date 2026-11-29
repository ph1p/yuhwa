/**
 * Lookup tables for what plugins add to the drawing pipeline: node shapes,
 * edge markers and hooks. Kept apart from plugin.ts so shapes/route/render can
 * read them without importing the registry.
 */
import type { Box, Diagram, Layout, Point } from './types.ts';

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
