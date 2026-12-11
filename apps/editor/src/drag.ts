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
export type Snap = (v: number, e?: Keys) => number;

export function snapToGrid(v: number, e?: Keys, enabled = true): number {
  return enabled && !e?.altKey ? Math.round(v / GRID) * GRID : Math.round(v);
}

export type BoxDragFeedback = {
  origin: Box;
  atOrigin: boolean;
  guides: { from: Point; to: Point }[];
};

/** p: the pointer in diagram units; d: how far it moved since the drag began */
export type Move = (p: Point, d: Point, e: Keys) => BoxDragFeedback | void;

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
 * `L` is the layout the drag started from.
 */
export class Drags {
  private diagram: Diagram;
  private L: Layout;
  private snap: Snap;
  constructor(diagram: Diagram, L: Layout, snap: Snap) {
    this.diagram = diagram;
    this.L = L;
    this.snap = snap;
  }

  /** Freeze every node at its current position so manual moves are stable. */
  pinAll(): void {
    for (const n of this.L.nodes.values()) {
      const o = (this.diagram.layout.nodes[n.id] ??= {});
      if (o.x === undefined || o.y === undefined) {
        o.x = Math.round(n.x);
        o.y = Math.round(n.y);
      }
    }
  }

  edgeOverride(key: string): EdgeOverride {
    return (this.diagram.layout.edges[key] ??= {});
  }

  nearestSide(id: string, p: Point): Side {
    const n = this.L.nodes.get(id)!;
    const dx = (p.x - (n.x + n.w / 2)) / (n.w / 2);
    const dy = (p.y - (n.y + n.h / 2)) / (n.h / 2);
    if (Math.abs(dx) > Math.abs(dy)) {
      return dx > 0 ? 'right' : 'left';
    }
    return dy > 0 ? 'bottom' : 'top';
  }

  /** The layout entry of a node or panel, pinned where it is drawn now. */
  pinned(id: string, isNode: boolean): { o: { x?: number; y?: number }; w: number; h: number } {
    if (isNode) {
      this.pinAll();
    }
    const box = isNode ? this.L.nodes.get(id)! : this.L.panels.find((x) => x.decl.id === id)!.box;
    const o = isNode
      ? (this.diagram.layout.nodes[id] ??= {})
      : (((this.diagram.layout.panels ??= {})[id] ??= {}).at ??= { x: box.x, y: box.y });
    o.x ??= box.x;
    o.y ??= box.y;
    return { o, w: box.w, h: box.h };
  }

  /** Drag a box with its starting point and nearby boxes as additional snap targets. */
  centre(id: string, isNode: boolean, tolerance = 0): Move {
    const { o, w, h } = this.pinned(id, isNode);
    const boxAtStart = isNode ? this.L.nodes.get(id)! : this.L.panels.find((p) => p.decl.id === id)!.box;
    const origin = { x: boxAtStart.x, y: boxAtStart.y, w, h };
    const targets: Box[] = [...this.L.nodes.values()].filter((n) => !isNode || n.id !== id);
    for (const p of this.L.panels) {
      // Moving a node can reflow panels that have no pinned position.
      if (isNode ? this.diagram.layout.panels?.[p.decl.id]?.at : p.decl.id !== id) {
        targets.push(p.box);
      }
    }
    return (_p, d, ev) => {
      const box = { ...origin, x: origin.x + d.x, y: origin.y + d.y };
      const limit = ev.altKey ? 0 : tolerance;
      const homeX = Math.abs(d.x) <= limit / 2;
      const homeY = Math.abs(d.y) <= limit / 2;
      const x = limit && !homeX ? alignment(box, targets, 'x', limit) : undefined;
      const y = limit && !homeY ? alignment(box, targets, 'y', limit) : undefined;
      box.x = o.x = homeX ? origin.x : (x?.position ?? Math.round(this.snap(box.x + w / 2, ev) - w / 2));
      box.y = o.y = homeY ? origin.y : (y?.position ?? Math.round(this.snap(box.y + h / 2, ev) - h / 2));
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
  part(panelId: string, h: PanelHandle): Move {
    const parts = (((this.diagram.layout.panels ??= {})[panelId] ??= {}).parts ??= {});
    const o0 = parts[h.part] ?? { x: 0, y: 0 };
    // the stored offset is whatever gets the handle onto the grid
    const by = (from: number, dd: number, ev: Keys) => Math.round(this.snap(from + dd, ev) - from);
    return (_p, d, ev) => {
      const a = h.axis ?? 'xy';
      // a one-axis offset is a single number along that axis, kept in x
      parts[h.part] =
        a === 'xy'
          ? { x: o0.x + by(h.x, d.x, ev), y: o0.y + by(h.y, d.y, ev) }
          : { x: o0.x + by(h[a], d[a], ev), y: 0 };
    };
  }

  /** a panel's frame: its `width` / `height` props, which layout reads as the smallest size */
  panelSize(decl: PanelDecl, box: Box): Move {
    const { w: w0, h: h0 } = box;
    return (_p, d, ev) => {
      decl.props.width = String(Math.max(40, this.snap(w0 + d.x, ev)));
      decl.props.height = String(Math.max(24, this.snap(h0 + d.y, ev)));
    };
  }

  resize(id: string): Move {
    const n = this.L.nodes.get(id)!;
    this.pinAll();
    const o = this.diagram.layout.nodes[id];
    const x = o.x!;
    const y = o.y!;
    return (_p, d, ev) => {
      o.w = Math.max(24, this.snap(x + n.w + d.x, ev) - x);
      o.h = Math.max(16, this.snap(y + n.h + d.y, ev) - y);
    };
  }

  /** waypoint `i` of an edge; `insert` adds one there first, at `start` (the midpoint handles) */
  via(key: string, i: number, insert: Point | null): Move {
    const e0 = this.L.edges.find((x) => x.key === key)!;
    this.pinAll();
    const o = this.edgeOverride(key);
    if (insert) {
      keepSides(o, e0);
    }
    const via = (o.via = e0.via.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })));
    if (insert) {
      via.splice(i, 0, { x: Math.round(insert.x), y: Math.round(insert.y) });
    }
    const p0 = { ...via[i] };
    return (_p, d, ev) => {
      via[i] = { x: this.snap(p0.x + d.x, ev), y: this.snap(p0.y + d.y, ev) };
    };
  }

  /** an edge end (0: from, 1: to): attaches to the side of its node nearest the pointer */
  port(key: string, i: 0 | 1): Move {
    const e0 = this.L.edges.find((x) => x.key === key)!;
    const o = this.edgeOverride(key);
    const nodeId = i === 0 ? e0.decl.from : e0.decl.to;
    return (p) => {
      const ports: [Side | 'auto', Side | 'auto'] = o.ports ? [...o.ports] : ['auto', 'auto'];
      ports[i] = this.nearestSide(nodeId, p);
      o.ports = ports;
    };
  }

  label(key: string): Move {
    const o = this.edgeOverride(key);
    const l0 = o.label ? { ...o.label } : { x: 0, y: 0 };
    return (_p, d) => {
      o.label = { x: Math.round(l0.x + d.x), y: Math.round(l0.y + d.y) };
    };
  }

  /** dragging the line itself bends it: a waypoint goes on the segment nearest `start` once it moves */
  bend(key: string, start: Point): Move {
    const e0 = this.L.edges.find((x) => x.key === key)!;
    let o: EdgeOverride | null = null;
    let idx = 0;
    return (_p, d, ev) => {
      if (!o) {
        this.pinAll();
        o = this.edgeOverride(key);
        keepSides(o, e0);
        o.via = e0.via.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
        idx = segmentAt(e0, start);
        o.via.splice(idx, 0, { x: Math.round(start.x), y: Math.round(start.y) });
      }
      o.via![idx] = { x: this.snap(start.x + d.x, ev), y: this.snap(start.y + d.y, ev) };
    };
  }

  /** a group moves its nodes, nested groups included, and the bends of edges inside it */
  group(id: string): Move {
    const { diagram } = this;
    this.pinAll();
    const members = [...diagram.nodes.values()]
      .filter((n) => groupPath(diagram, n.group).includes(id))
      .map((n) => n.id);
    const starts = members.map((m) => ({ ...diagram.layout.nodes[m] }));
    const viaStarts = Object.entries(diagram.layout.edges)
      .filter(([k]) => {
        const e = diagram.edges.find((x) => x.key === k);
        return e && members.includes(e.from) && members.includes(e.to);
      })
      .map(([k, o]) => ({ o, via: (o.via ?? []).map((p) => ({ ...p })), k }));
    return (_p, d, ev) => {
      const dx = this.snap(d.x, ev);
      const dy = this.snap(d.y, ev);
      members.forEach((m, i) => {
        diagram.layout.nodes[m].x = starts[i].x! + dx;
        diagram.layout.nodes[m].y = starts[i].y! + dy;
      });
      for (const v of viaStarts) {
        v.o.via = v.via.map((p) => ({ x: p.x + dx, y: p.y + dy }));
      }
    };
  }
}

/**
 * The first waypoint would let the router pick new sides, so the edge would
 * jump away from the pointer. Keep the sides it is drawn with.
 */
function keepSides(o: EdgeOverride, e: LaidEdge): void {
  if (e.manualVia || e.decl.from === e.decl.to) {
    return;
  }
  const [a, b] = o.ports ?? ['auto', 'auto'];
  o.ports = [a === 'auto' ? e.sides[0] : a, b === 'auto' ? e.sides[1] : b];
}

/** distance along the drawn path to the point on it nearest `p`, searched from `from` on */
function along(pts: Point[], p: Point, from = 0): number {
  let best = Infinity;
  let at = from;
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (run + l >= from) {
      const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (l * l))) : 0;
      const d = Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.y - (a.y + t * (b.y - a.y)));
      if (d < best) {
        best = d;
        at = Math.max(from, run + t * l);
      }
    }
    run += l;
  }
  return at;
}

/** the point `s` along the drawn path */
function pointAlong(pts: Point[], s: number): Point {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (s <= l && l > 0) {
      return { x: a.x + ((b.x - a.x) * s) / l, y: a.y + ((b.y - a.y) * s) / l };
    }
    s -= l;
  }
  return { ...pts[pts.length - 1] };
}

/** where start, each waypoint and end sit along the drawn path */
function stops(e: LaidEdge): number[] {
  const out = [0];
  for (const v of e.via) {
    out.push(along(e.samples, v, out[out.length - 1]));
  }
  out.push(along(e.samples, e.end, out[out.length - 1]));
  return out;
}

/** one point per segment between waypoints, halfway along the drawn curve, not the straight chord */
export function midHandles(e: LaidEdge): Point[] {
  const s = stops(e);
  return s.slice(1).map((b, i) => pointAlong(e.samples, (s[i] + b) / 2));
}

/** which segment between waypoints the point `p` on the drawn path falls in */
export function segmentAt(e: LaidEdge, p: Point): number {
  const s = stops(e);
  const at = along(e.samples, p);
  let i = 0;
  while (i < s.length - 2 && at > s[i + 1]) {
    i++;
  }
  return i;
}
