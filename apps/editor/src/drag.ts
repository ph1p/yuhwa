import {
  GRID,
  groupPath,
  type Box,
  type Diagram,
  type EdgeOverride,
  type LaidEdge,
  type Layout,
  type PanelDecl,
  type PanelHandle,
  type Point,
  type Side,
} from 'yuhwa';

/** the modifier keys a move reads: alt turns snapping off */
export type Keys = { altKey: boolean };
export type Snap = (value: number, keys?: Keys) => number;

export function snapToGrid(value: number, keys?: Keys, enabled = true): number {
  return enabled && !keys?.altKey ? Math.round(value / GRID) * GRID : Math.round(value);
}

export type BoxDragFeedback = {
  origin: Box;
  atOrigin: boolean;
  guides: { from: Point; to: Point }[];
};

/** pointer: the pointer in diagram units; delta: how far it moved since the drag began */
export type Move = (pointer: Point, delta: Point, keys: Keys) => BoxDragFeedback | void;

const anchors = [0, 0.5, 1];

/** Find the closest matching edge or centre along one axis. */
function alignment(box: Box, targets: Box[], axis: 'x' | 'y', tolerance: number) {
  const size = axis === 'x' ? 'w' : 'h';
  let nearest: { target: Box; line: number; position: number } | undefined;
  let distance = tolerance;
  for (const target of targets) {
    for (const anchor of anchors) {
      const line = target[axis] + anchor * target[size];
      const position = line - anchor * box[size];
      const delta = Math.abs(position - box[axis]);
      if (Number.isInteger(position) && delta <= distance && (!nearest || delta < distance)) {
        distance = delta;
        nearest = { target, line, position };
      }
    }
  }
  return nearest;
}

/**
 * What a drag on the canvas does to `diagram.layout`. No DOM: the editor
 * picks a move from what was hit and calls it on every pointer move.
 * `layout` is the layout the drag started from.
 */
export class Drags {
  private diagram: Diagram;
  private layout: Layout;
  private snap: Snap;
  constructor(diagram: Diagram, layout: Layout, snap: Snap) {
    this.diagram = diagram;
    this.layout = layout;
    this.snap = snap;
  }

  /** Freeze every node at its current position so manual moves are stable. */
  pinAll(): void {
    for (const node of this.layout.nodes.values()) {
      const entry = (this.diagram.layout.nodes[node.id] ??= {});
      if (entry.x === undefined || entry.y === undefined) {
        entry.x = Math.round(node.x);
        entry.y = Math.round(node.y);
      }
    }
  }

  edgeOverride(key: string): EdgeOverride {
    return (this.diagram.layout.edges[key] ??= {});
  }

  nearestSide(id: string, point: Point): Side {
    const node = this.layout.nodes.get(id)!;
    const dx = (point.x - (node.x + node.w / 2)) / (node.w / 2);
    const dy = (point.y - (node.y + node.h / 2)) / (node.h / 2);
    if (Math.abs(dx) > Math.abs(dy)) {
      return dx > 0 ? 'right' : 'left';
    }
    return dy > 0 ? 'bottom' : 'top';
  }

  /** The layout entry of a node or panel, pinned where it is drawn now. */
  pinned(id: string, isNode: boolean): { entry: { x?: number; y?: number }; w: number; h: number } {
    if (isNode) {
      this.pinAll();
    }
    const box = isNode ? this.layout.nodes.get(id)! : this.layout.panels.find((panel) => panel.decl.id === id)!.box;
    const entry = isNode
      ? (this.diagram.layout.nodes[id] ??= {})
      : (((this.diagram.layout.panels ??= {})[id] ??= {}).at ??= { x: box.x, y: box.y });
    entry.x ??= box.x;
    entry.y ??= box.y;
    return { entry, w: box.w, h: box.h };
  }

  /** Drag a box with its starting point and nearby boxes as additional snap targets. */
  centre(id: string, isNode: boolean, tolerance = 0): Move {
    const { entry, w, h } = this.pinned(id, isNode);
    const boxAtStart = isNode
      ? this.layout.nodes.get(id)!
      : this.layout.panels.find((panel) => panel.decl.id === id)!.box;
    const origin = { x: boxAtStart.x, y: boxAtStart.y, w, h };
    const targets: Box[] = [...this.layout.nodes.values()].filter((node) => !isNode || node.id !== id);
    for (const panel of this.layout.panels) {
      // Moving a node can reflow panels that have no pinned position.
      if (isNode ? this.diagram.layout.panels?.[panel.decl.id]?.at : panel.decl.id !== id) {
        targets.push(panel.box);
      }
    }
    return (_pointer, delta, keys) => {
      const box = { ...origin, x: origin.x + delta.x, y: origin.y + delta.y };
      const limit = keys.altKey ? 0 : tolerance;
      const homeX = Math.abs(delta.x) <= limit / 2;
      const homeY = Math.abs(delta.y) <= limit / 2;
      const x = limit && !homeX ? alignment(box, targets, 'x', limit) : undefined;
      const y = limit && !homeY ? alignment(box, targets, 'y', limit) : undefined;
      box.x = entry.x = homeX ? origin.x : (x?.position ?? Math.round(this.snap(box.x + w / 2, keys) - w / 2));
      box.y = entry.y = homeY ? origin.y : (y?.position ?? Math.round(this.snap(box.y + h / 2, keys) - h / 2));
      const guides: BoxDragFeedback['guides'] = [];
      const vertical = x ?? (limit && homeX ? alignment(box, targets, 'x', 0) : undefined);
      const horizontal = y ?? (limit && homeY ? alignment(box, targets, 'y', 0) : undefined);
      if (vertical) {
        guides.push({
          from: { x: vertical.line, y: Math.min(box.y, vertical.target.y) },
          to: { x: vertical.line, y: Math.max(box.y + h, vertical.target.y + vertical.target.h) },
        });
      }
      if (horizontal) {
        guides.push({
          from: { x: Math.min(box.x, horizontal.target.x), y: horizontal.line },
          to: { x: Math.max(box.x + w, horizontal.target.x + horizontal.target.w), y: horizontal.line },
        });
      }
      return { origin, atOrigin: box.x === origin.x && box.y === origin.y, guides };
    };
  }

  /** a panel part's handle; the handle itself lands on the grid */
  part(panelId: string, handle: PanelHandle): Move {
    const parts = (((this.diagram.layout.panels ??= {})[panelId] ??= {}).parts ??= {});
    const start = parts[handle.part] ?? { x: 0, y: 0 };
    // the stored offset is whatever gets the handle onto the grid
    const by = (from: number, moved: number, keys: Keys) => Math.round(this.snap(from + moved, keys) - from);
    return (_pointer, delta, keys) => {
      const axis = handle.axis ?? 'xy';
      // a one-axis offset is a single number along that axis, kept in x
      parts[handle.part] =
        axis === 'xy'
          ? { x: start.x + by(handle.x, delta.x, keys), y: start.y + by(handle.y, delta.y, keys) }
          : { x: start.x + by(handle[axis], delta[axis], keys), y: 0 };
    };
  }

  /** a panel's frame: its `width` / `height` props, which layout reads as the smallest size */
  panelSize(decl: PanelDecl, box: Box): Move {
    const { w: startWidth, h: startHeight } = box;
    return (_pointer, delta, keys) => {
      decl.props.width = String(Math.max(40, this.snap(startWidth + delta.x, keys)));
      decl.props.height = String(Math.max(24, this.snap(startHeight + delta.y, keys)));
    };
  }

  resize(id: string): Move {
    const node = this.layout.nodes.get(id)!;
    this.pinAll();
    const entry = this.diagram.layout.nodes[id];
    const x = entry.x!;
    const y = entry.y!;
    return (_pointer, delta, keys) => {
      entry.w = Math.max(24, this.snap(x + node.w + delta.x, keys) - x);
      entry.h = Math.max(16, this.snap(y + node.h + delta.y, keys) - y);
    };
  }

  /** waypoint `index` of an edge; `insert` adds one there first, at that point (the midpoint handles) */
  via(key: string, index: number, insert: Point | null): Move {
    const edge = this.layout.edges.find((candidate) => candidate.key === key)!;
    this.pinAll();
    const override = this.edgeOverride(key);
    if (insert) {
      keepSides(override, edge);
    }
    const via = (override.via = edge.via.map((point) => ({ x: Math.round(point.x), y: Math.round(point.y) })));
    if (insert) {
      via.splice(index, 0, { x: Math.round(insert.x), y: Math.round(insert.y) });
    }
    const start = { ...via[index] };
    return (_pointer, delta, keys) => {
      via[index] = { x: this.snap(start.x + delta.x, keys), y: this.snap(start.y + delta.y, keys) };
    };
  }

  /** an edge end (0: from, 1: to): attaches to the side of its node nearest the pointer */
  port(key: string, end: 0 | 1): Move {
    const edge = this.layout.edges.find((candidate) => candidate.key === key)!;
    const override = this.edgeOverride(key);
    const nodeId = end === 0 ? edge.decl.from : edge.decl.to;
    return (pointer) => {
      const ports: [Side | 'auto', Side | 'auto'] = override.ports ? [...override.ports] : ['auto', 'auto'];
      ports[end] = this.nearestSide(nodeId, pointer);
      override.ports = ports;
    };
  }

  label(key: string): Move {
    const override = this.edgeOverride(key);
    const start = override.label ? { ...override.label } : { x: 0, y: 0 };
    return (_pointer, delta) => {
      override.label = { x: Math.round(start.x + delta.x), y: Math.round(start.y + delta.y) };
    };
  }

  /** dragging the line itself bends it: a waypoint goes on the segment nearest `start` once it moves */
  bend(key: string, start: Point): Move {
    const edge = this.layout.edges.find((candidate) => candidate.key === key)!;
    let override: EdgeOverride | null = null;
    let index = 0;
    return (_pointer, delta, keys) => {
      if (!override) {
        this.pinAll();
        override = this.edgeOverride(key);
        keepSides(override, edge);
        override.via = edge.via.map((point) => ({ x: Math.round(point.x), y: Math.round(point.y) }));
        index = segmentAt(edge, start);
        override.via.splice(index, 0, { x: Math.round(start.x), y: Math.round(start.y) });
      }
      override.via![index] = { x: this.snap(start.x + delta.x, keys), y: this.snap(start.y + delta.y, keys) };
    };
  }

  /** a group moves its nodes, nested groups included, and the bends of edges inside it */
  group(id: string): Move {
    const { diagram } = this;
    return this.nodes(
      [...diagram.nodes.values()].filter((node) => groupPath(diagram, node.group).includes(id)).map((node) => node.id),
    );
  }

  /** move several nodes by the same offset, with the bends of the edges between them */
  nodes(members: string[]): Move {
    const { diagram } = this;
    this.pinAll();
    const starts = members.map((member) => ({ ...diagram.layout.nodes[member] }));
    const viaStarts = Object.entries(diagram.layout.edges)
      .filter(([key]) => {
        const edge = diagram.edges.find((candidate) => candidate.key === key);
        return edge && members.includes(edge.from) && members.includes(edge.to);
      })
      .map(([, override]) => ({ override, via: (override.via ?? []).map((point) => ({ ...point })) }));
    return (_pointer, delta, keys) => {
      const dx = this.snap(delta.x, keys);
      const dy = this.snap(delta.y, keys);
      members.forEach((member, index) => {
        diagram.layout.nodes[member].x = starts[index].x! + dx;
        diagram.layout.nodes[member].y = starts[index].y! + dy;
      });
      for (const start of viaStarts) {
        start.override.via = start.via.map((point) => ({ x: point.x + dx, y: point.y + dy }));
      }
    };
  }
}

/**
 * The first waypoint would let the router pick new sides, so the edge would
 * jump away from the pointer. Keep the sides it is drawn with.
 */
function keepSides(override: EdgeOverride, edge: LaidEdge) {
  if (edge.manualVia || edge.decl.from === edge.decl.to) {
    return;
  }
  const [fromPort, toPort] = override.ports ?? ['auto', 'auto'];
  override.ports = [fromPort === 'auto' ? edge.sides[0] : fromPort, toPort === 'auto' ? edge.sides[1] : toPort];
}

/** distance along the drawn path to the point on it nearest `point`, searched from `from` on */
function along(points: Point[], point: Point, from = 0) {
  let best = Infinity;
  let at = from;
  let run = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (run + length >= from) {
      const t = length
        ? Math.max(0, Math.min(1, ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / (length * length)))
        : 0;
      const distance = Math.hypot(point.x - (a.x + t * (b.x - a.x)), point.y - (a.y + t * (b.y - a.y)));
      if (distance < best) {
        best = distance;
        at = Math.max(from, run + t * length);
      }
    }
    run += length;
  }
  return at;
}

/** the point `distance` along the drawn path */
function pointAlong(points: Point[], distance: number): Point {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (distance <= length && length > 0) {
      return { x: a.x + ((b.x - a.x) * distance) / length, y: a.y + ((b.y - a.y) * distance) / length };
    }
    distance -= length;
  }
  return { ...points[points.length - 1] };
}

/** where start, each waypoint and end sit along the drawn path */
function stops(edge: LaidEdge) {
  const out = [0];
  for (const waypoint of edge.via) {
    out.push(along(edge.samples, waypoint, out[out.length - 1]));
  }
  out.push(along(edge.samples, edge.end, out[out.length - 1]));
  return out;
}

/** one point per segment between waypoints, halfway along the drawn curve, not the straight chord */
export function midHandles(edge: LaidEdge): Point[] {
  const at = stops(edge);
  return at.slice(1).map((end, index) => pointAlong(edge.samples, (at[index] + end) / 2));
}

/** which segment between waypoints the point `point` on the drawn path falls in */
export function segmentAt(edge: LaidEdge, point: Point): number {
  const at = stops(edge);
  const distance = along(edge.samples, point);
  let segment = 0;
  while (segment < at.length - 2 && distance > at[segment + 1]) {
    segment++;
  }
  return segment;
}
