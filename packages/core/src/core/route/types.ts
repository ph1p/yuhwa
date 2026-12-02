/** What routing works on: edge ends, the routing context, the edges being laid and their trunks. */
import type { Box, Curve, Direction, EdgeDecl, HeadKind, Point, ResolvedEdgeStyle, ShapeName, Side } from '../types.ts';
import type { Theme } from '../theme.ts';
import type { Measure } from '../measure.ts';

/** what an edge attaches to: a node, or a panel's outer box */
export type EdgeEnd = Box & { id: string; shape: ShapeName };

export interface RouteCtx {
  theme: Theme;
  measure: Measure;
  direction: Direction;
  defaultCurve: Curve;
  dummyVia: Map<string, Point[]>;
  obstacles: Box[];
  /** group boxes and their header strips: labels slide along the edge to stay off them */
  groups?: { box: Box; header: Box }[];
  /** edges that run in the channels between wrapped rows (`max-width`): always drawn with right angles */
  channels?: Set<string>;
}
export interface Item {
  e: EdgeDecl;
  a: EdgeEnd;
  b: EdgeEnd;
  via: Point[];
  manualVia: boolean;
  sides: [Side, Side];
  t: [number, number];
  style: ResolvedEdgeStyle;
  headKind: HeadKind;
  tailKind: HeadKind;
  labelOff?: Point;
  /** which ends may join a trunk (`merge`), start and end */
  mergeable: [boolean, boolean];
  /** the trunk each end joins, when it is shared with other edges */
  merged: [Trunk | undefined, Trunk | undefined];
}

/**
 * Edges that share an endpoint, side and look run as one line next to that
 * node: the lead edge draws the trunk (and its arrow head), the rest branch
 * off at the junction.
 */
export interface Trunk {
  members: Item[];
  lead: Item;
  /** which end of its members the trunk joins, the node there and the side it leaves by */
  end: 0 | 1;
  node: EdgeEnd;
  side: Side;
  /** how far the trunk runs straight out from the node */
  reach: number;
  /** where the branches meet, set once the ports are spread */
  junction?: Point;
}
export type Geo =
  | { kind: 'poly'; pts: Point[]; radius: number }
  | { kind: 'cubic'; segs: [Point, Point, Point, Point][] };
