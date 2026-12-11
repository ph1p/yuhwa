/**
 * Lookup tables for what plugins add to the drawing pipeline: node shapes,
 * edge markers and hooks. Kept apart from plugin.ts so shapes/route/render can
 * read them without importing the registry.
 */
import type { Box, Diagram, Layout, Point, Side } from './types.ts';
import { headSize } from './route.ts';

/** A node shape: `[shape: cloud]` */
export interface ShapeKind {
  name: string;
  /** SVG path data for the outline inside `box` */
  path(box: Box, radius: number): string;
  /** grow the content size (text) into the outer size; defaults to a rounded box's padding */
  size?(contentWidth: number, contentHeight: number): { w: number; h: number };
  /** extra strokes drawn over the fill (a lid, a fold) */
  detail?(box: Box): string | null;
  /** other tools' names for the shape (`db` for `cylinder`): not accepted, the linter names the shape to write */
  aliases?: string[];
  /** moves the label down (px) inside the outline, e.g. below a cylinder's lid */
  textOffset?: number;
  /** corners of the box in text output (`--format text`); `none` draws no outline. Default `round` */
  textCorners?: 'round' | 'square' | 'diamond' | 'none';
  /**
   * where an edge meets the outline on `side`; `t` in [-1, 1] slides along
   * that side. Defaults to the bounding box; `portOn` builds one for other
   * outlines.
   */
  port?(box: Box, side: Side, t: number): Point;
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
export const AFTER_LAYOUT: ((layout: Layout, diagram: Diagram) => void)[] = [];
export const POST_RENDER: ((svg: string, diagram: Diagram, layout: Layout) => string)[] = [];

/**
 * An edge end marker with its tip at `at`, pointing along `angle`: any
 * registered marker (the built-in ones come from the `markers` plugin). `length` is the marker's length; graph
 * edges size it from the stroke width, panels pass their own.
 */
export function renderHead(
  at: Point,
  angle: number,
  kind: string,
  color: string,
  width: number,
  length: number = headSize(width),
): string {
  const marker = MARKER_KINDS.get(kind);
  return marker ? marker.render(at, angle, { color, width, size: length }) : '';
}
