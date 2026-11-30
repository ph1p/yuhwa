import {
  groupPath,
  type Diagram,
  type EdgeOverride,
  type Layout,
  type PanelHandle,
  type Point,
  type Side,
} from 'yuhwa';

/** the modifier keys a move reads: alt turns grid snapping off */
export type Keys = { altKey: boolean };
export type Snap = (v: number, e?: Keys) => number;
/** p: the pointer in diagram units; d: how far it moved since the drag began */
export type Move = (p: Point, d: Point, e: Keys) => void;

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
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
    return dy > 0 ? 'bottom' : 'top';
  }

  /** The layout entry of a node or panel, pinned where it is drawn now. */
  pinned(id: string, isNode: boolean): { o: { x?: number; y?: number }; w: number; h: number } {
    if (isNode) this.pinAll();
    const box = isNode ? this.L.nodes.get(id)! : this.L.panels.find((x) => x.decl.id === id)!.box;
    const o = isNode
      ? (this.diagram.layout.nodes[id] ??= {})
      : (((this.diagram.layout.panels ??= {})[id] ??= {}).at ??= { x: box.x, y: box.y });
    o.x ??= box.x;
    o.y ??= box.y;
    return { o, w: box.w, h: box.h };
  }

  /** Drag a node or panel by its centre, so boxes on one grid line share it and edges between them run straight. */
  centre(id: string, isNode: boolean): Move {
    const { o, w, h } = this.pinned(id, isNode);
    const cx = o.x! + w / 2;
    const cy = o.y! + h / 2;
    return (_p, d, ev) => {
      o.x = Math.round(this.snap(cx + d.x, ev) - w / 2);
      o.y = Math.round(this.snap(cy + d.y, ev) - h / 2);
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

  resize(id: string): Move {
    const n = this.L.nodes.get(id)!;
    const w0 = n.w;
    const h0 = n.h;
    this.pinAll();
    return (_p, d, ev) => {
      const o = this.diagram.layout.nodes[id];
      o.w = Math.max(24, this.snap(w0 + d.x, ev));
      o.h = Math.max(16, this.snap(h0 + d.y, ev));
    };
  }

  /** waypoint `i` of an edge; `insert` adds one there first, at `start` (the midpoint handles) */
  via(key: string, i: number, insert: Point | null): Move {
    const e0 = this.L.edges.find((x) => x.key === key)!;
    this.pinAll();
    const o = this.edgeOverride(key);
    const via = (o.via = e0.via.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })));
    if (insert) via.splice(i, 0, { x: Math.round(insert.x), y: Math.round(insert.y) });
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
        o.via = e0.via.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
        const P = [e0.start, ...e0.via, e0.end];
        let best = Infinity;
        for (let s = 0; s < P.length - 1; s++) {
          const dd = segDist(start, P[s], P[s + 1]);
          if (dd < best) {
            best = dd;
            idx = s;
          }
        }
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
      for (const v of viaStarts) v.o.via = v.via.map((p) => ({ x: p.x + dx, y: p.y + dy }));
    };
  }
}

/** distance from p to the segment a–b */
export function segDist(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
