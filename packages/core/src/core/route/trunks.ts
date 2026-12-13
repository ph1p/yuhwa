/** Trunks: edges sharing an end run as one line to a junction. */
import type { Point } from '../types.ts';
import { portPoint, SIDE_NORMAL } from '../shapes.ts';
import { type Item, type Trunk } from './types.ts';
import { add, center } from './geometry.ts';

/** the point an edge heads for after leaving `end`: its next waypoint or the far node */
export function farEnd(it: Item, end: 0 | 1): Point {
  return end === 0 ? (it.via[0] ?? center(it.b)) : (it.via[it.via.length - 1] ?? center(it.a));
}

/** Join mergeable ends that share node, side and look into trunks. */
export function groupTrunks(items: Item[]): Trunk[] {
  const groups = new Map<string, Trunk>();
  for (const it of items) {
    const { stroke, width, dash, curve, flow, opacity } = it.style;
    const look = [stroke, width, dash, curve, flow, opacity].join('\u0000');
    for (const end of [0, 1] as const) {
      if (!it.mergeable[end]) {
        continue;
      }
      const node = end === 0 ? it.a : it.b;
      const side = it.sides[end];
      const head = end === 0 ? it.tailKind : it.headKind;
      const key = [end, node.id, side, head, look].join('\u0000');
      const trunk = groups.get(key);
      if (trunk) {
        trunk.members.push(it);
      } else {
        groups.set(key, { members: [it], lead: it, end, node, side, reach: 0 });
      }
    }
  }
  const trunks = [...groups.values()].filter((trunk) => trunk.members.length > 1);
  for (const trunk of trunks) {
    for (const member of trunk.members) {
      member.merged[trunk.end] = trunk;
    }
  }
  return trunks;
}

/** shortest trunk worth drawing, and the share of the free run it takes */
const TRUNK_MIN = 16;
const TRUNK_SHARE = 0.4;

/**
 * How far each trunk runs straight out from its node: part way towards the
 * nearest branch target, so every branch has room to turn. Trunks with no
 * room are dropped and their edges drawn on their own; the rest are returned.
 */
export function sizeTrunks(trunks: Trunk[]): Trunk[] {
  return trunks.filter((trunk) => {
    const { end, node } = trunk;
    const port = portPoint(node.shape, node, trunk.side, 0);
    const normal = SIDE_NORMAL[trunk.side];
    const along = (point: Point) => (point.x - port.x) * normal.x + (point.y - port.y) * normal.y;
    const room = Math.min(
      ...trunk.members.map((member) => {
        const via = end === 0 ? member.via[0] : member.via[member.via.length - 1];
        if (via) {
          return along(via);
        }
        const farNode = end === 0 ? member.b : member.a;
        const corners = [
          farNode,
          { x: farNode.x + farNode.w, y: farNode.y },
          { x: farNode.x, y: farNode.y + farNode.h },
          { x: farNode.x + farNode.w, y: farNode.y + farNode.h },
        ];
        return Math.min(...corners.map(along));
      }),
    );
    trunk.reach = room * TRUNK_SHARE;
    if (trunk.reach >= TRUNK_MIN) {
      return true;
    }
    for (const member of trunk.members) {
      member.merged[end] = undefined;
    }
    return false;
  });
}

/** Once the ports are spread: every branch shares the lead's port, the junction sits `reach` out from it. */
export function placeJunctions(trunks: Trunk[]): void {
  for (const trunk of trunks) {
    const { end, lead } = trunk;
    const port = portPoint(trunk.node.shape, trunk.node, trunk.side, lead.t[end]);
    trunk.junction = add(port, SIDE_NORMAL[trunk.side], trunk.reach);
    for (const member of trunk.members) {
      member.t[end] = lead.t[end];
    }
  }
}
