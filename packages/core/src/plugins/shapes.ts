/**
 * The built-in node shapes, `[shape: name]`. Core only knows how to draw a
 * rounded box; every named shape, its aliases and its outline for edge ports
 * come from here, the same way a third-party plugin adds one.
 */
import type { ShapeKind, YuhwaPlugin } from '../plugin.ts';
import { f, portOn, rectPath } from '../plugin.ts';

/** the content box grown by the default padding, before a shape's minimums */
const pad = (cw: number, ch: number) => ({ w: cw + 44, h: ch + 28 });

/** a port on an ellipse that fills the box */
const ellipsePort: ShapeKind['port'] = (b, side, t) =>
  portOn(b, side, t, 0.45, (horiz, rel) => (horiz ? b.h / 2 : b.w / 2) * Math.sqrt(Math.max(0, 1 - rel * rel)));

const ellipsePath: ShapeKind['path'] = ({ x, y, w, h }) => {
  const rx = w / 2;
  const ry = h / 2;
  const cx = x + rx;
  return `M${f(cx - rx)},${f(y + ry)}a${f(rx)},${f(ry)} 0 1,0 ${f(rx * 2)},0a${f(rx)},${f(ry)} 0 1,0 ${f(-rx * 2)},0Z`;
};

/** head height of `person`, figure height of `actor` */
const HEAD = 30;
const FIGURE = 62;

const round = (b: { w: number; h: number }, radius: number) => Math.min(radius, b.w / 2, b.h / 2);

const kinds: ShapeKind[] = [
  {
    name: 'rounded',
    aliases: ['round'],
    path: (b, radius) => rectPath(b.x, b.y, b.w, b.h, round(b, radius)),
  },
  {
    name: 'box',
    aliases: ['rect', 'rectangle', 'square'],
    textCorners: 'square',
    path: (b, radius) => rectPath(b.x, b.y, b.w, b.h, Math.min(round(b, radius), 3)),
  },
  {
    name: 'pill',
    aliases: ['stadium', 'capsule'],
    size: (cw, ch) => {
      const { w, h } = pad(cw, ch);
      return { w: Math.max(w + 8, 96), h: Math.max(h, 44) };
    },
    path: (b) => rectPath(b.x, b.y, b.w, b.h, b.h / 2),
    port: (b, side, t) =>
      portOn(b, side, t, 0.55, (horiz, _rel, u) => {
        if (horiz) {
          return b.h / 2;
        }
        const r = b.h / 2;
        return b.w / 2 - r + Math.sqrt(Math.max(0, r * r - u * u));
      }),
  },
  {
    name: 'circle',
    size: (cw, ch) => {
      const d = Math.max(Math.hypot(cw, ch) + 16, 64);
      return { w: d, h: d };
    },
    path: ellipsePath,
    port: ellipsePort,
  },
  {
    name: 'ellipse',
    aliases: ['oval'],
    size: (cw, ch) => ({ w: Math.max((cw + 16) * 1.42, 90), h: Math.max((ch + 12) * 1.42, 50) }),
    path: ellipsePath,
    port: ellipsePort,
  },
  {
    name: 'diamond',
    aliases: ['rhombus', 'decision'],
    textCorners: 'diamond',
    size: (cw, ch) => ({ w: Math.max(cw * 1.6 + 40, 100), h: Math.max(ch * 1.8 + 32, 70) }),
    path: ({ x, y, w, h }) =>
      `M${f(x + w / 2)},${f(y)}L${f(x + w)},${f(y + h / 2)}L${f(x + w / 2)},${f(y + h)}L${f(x)},${f(y + h / 2)}Z`,
    port: (b, side, t) => portOn(b, side, t, 0.45, (horiz, rel) => (horiz ? b.h / 2 : b.w / 2) * (1 - Math.abs(rel))),
  },
  {
    name: 'hexagon',
    size: (cw, ch) => {
      const { w, h: h0 } = pad(cw, ch);
      const h = Math.max(h0, 48);
      return { w: w + h * 0.4, h };
    },
    path: ({ x, y, w, h }) => {
      const i = Math.min(h * 0.3, w / 4);
      return `M${f(x + i)},${f(y)}L${f(x + w - i)},${f(y)}L${f(x + w)},${f(y + h / 2)}L${f(x + w - i)},${f(y + h)}L${f(x + i)},${f(y + h)}L${f(x)},${f(y + h / 2)}Z`;
    },
    port: (b, side, t) =>
      portOn(b, side, t, 0.55, (horiz, rel) =>
        horiz ? b.h / 2 : b.w / 2 - Math.min(b.h * 0.3, b.w / 4) * Math.abs(rel),
      ),
  },
  {
    name: 'cylinder',
    aliases: ['database', 'db', 'storage'],
    textOffset: 5,
    size: (cw, ch) => {
      const { w, h } = pad(cw, ch);
      return { w: Math.max(w, 96), h: Math.max(h + 18, 66) };
    },
    path: ({ x, y, w, h }) => {
      const ry = Math.min(9, h / 6);
      const rx = w / 2;
      return (
        `M${f(x)},${f(y + ry)}a${f(rx)},${f(ry)} 0 0,1 ${f(w)},0` +
        `L${f(x + w)},${f(y + h - ry)}a${f(rx)},${f(ry)} 0 0,1 ${f(-w)},0Z`
      );
    },
    detail: ({ x, y, w, h }) => {
      const ry = Math.min(9, h / 6);
      return `M${f(x)},${f(y + ry)}a${f(w / 2)},${f(ry)} 0 0,0 ${f(w)},0`;
    },
    port: (b, side, t) =>
      portOn(b, side, t, 0.75, (horiz, rel) => {
        if (!horiz) {
          return b.w / 2;
        }
        // lid and base are ellipses of height 2 * ry
        const ry = Math.min(9, b.h / 6);
        return b.h / 2 - ry + ry * Math.sqrt(Math.max(0, 1 - rel * rel));
      }),
  },
  {
    name: 'parallelogram',
    aliases: ['io'],
    size: (cw, ch) => {
      const { w, h } = pad(cw, ch);
      return { w: w + 24, h: Math.max(h, 48) };
    },
    path: ({ x, y, w, h }) => {
      const s = Math.min(16, w / 5);
      return `M${f(x + s)},${f(y)}L${f(x + w)},${f(y)}L${f(x + w - s)},${f(y + h)}L${f(x)},${f(y + h)}Z`;
    },
  },
  {
    name: 'document',
    aliases: ['doc'],
    textOffset: -4,
    size: (cw, ch) => {
      const { w, h } = pad(cw, ch);
      return { w: Math.max(w, 96), h: Math.max(h + 10, 56) };
    },
    path: (b, radius) => {
      const { x, y, w, h } = b;
      const r = round(b, radius);
      const wv = Math.min(8, h / 6);
      return (
        `M${f(x + r)},${f(y)}L${f(x + w - r)},${f(y)}Q${f(x + w)},${f(y)} ${f(x + w)},${f(y + r)}` +
        `L${f(x + w)},${f(y + h - wv)}C${f(x + w * 0.75)},${f(y + h - wv * 3)} ${f(x + w * 0.25)},${f(y + h + wv)} ${f(x)},${f(y + h - wv)}` +
        `L${f(x)},${f(y + r)}Q${f(x)},${f(y)} ${f(x + r)},${f(y)}Z`
      );
    },
  },
  {
    name: 'note',
    aliases: ['sticky'],
    textCorners: 'square',
    size: (cw, ch) => {
      const { w, h } = pad(cw, ch);
      return { w: Math.max(w + 8, 96), h: Math.max(h, 48) };
    },
    path: ({ x, y, w, h }) => {
      const c = Math.min(14, w / 5, h / 3);
      return `M${f(x)},${f(y)}L${f(x + w - c)},${f(y)}L${f(x + w)},${f(y + c)}L${f(x + w)},${f(y + h)}L${f(x)},${f(y + h)}Z`;
    },
    detail: ({ x, y, w, h }) => {
      const c = Math.min(14, w / 5, h / 3);
      return `M${f(x + w - c)},${f(y)}L${f(x + w - c)},${f(y + c)}L${f(x + w)},${f(y + c)}`;
    },
  },
  {
    // a C4 person: a head over a rounded body, the label in the body
    name: 'person',
    textOffset: HEAD / 2,
    size: (cw, ch) => {
      const { w, h } = pad(cw, ch);
      return { w: Math.max(w, 96), h: Math.max(h, 48) + HEAD };
    },
    path: (b, radius) => {
      const r = HEAD / 2 - 1;
      const cx = b.x + b.w / 2;
      const body = { x: b.x, y: b.y + HEAD, w: b.w, h: b.h - HEAD };
      return (
        rectPath(body.x, body.y, body.w, body.h, Math.max(round(body, radius), 10)) +
        `M${f(cx - r)},${f(b.y + r)}a${f(r)},${f(r)} 0 1,0 ${f(r * 2)},0a${f(r)},${f(r)} 0 1,0 ${f(-r * 2)},0Z`
      );
    },
    // edges from above meet the head; the others meet the body
    port: (b, side, t) =>
      side === 'top'
        ? { x: b.x + b.w / 2 + t * (HEAD / 2 - 4), y: b.y }
        : portOn({ x: b.x, y: b.y + HEAD, w: b.w, h: b.h - HEAD }, side, t),
  },
  {
    // a stick figure with the label under it, for use case actors
    name: 'actor',
    aliases: ['stickman'],
    textOffset: FIGURE / 2,
    size: (cw, ch) => ({ w: Math.max(cw + 16, 56), h: ch + FIGURE + 12 }),
    path: ({ x, y, w }) => {
      const cx = x + w / 2;
      const r = 8;
      const neck = y + 2 * r + 2;
      const hip = neck + 22;
      return (
        `M${f(cx - r)},${f(y + r + 1)}a${f(r)},${f(r)} 0 1,0 ${f(r * 2)},0a${f(r)},${f(r)} 0 1,0 ${f(-r * 2)},0Z` +
        `M${f(cx)},${f(neck)}L${f(cx)},${f(hip)}` +
        `M${f(cx - 15)},${f(neck + 8)}L${f(cx + 15)},${f(neck + 8)}` +
        `M${f(cx)},${f(hip)}L${f(cx - 12)},${f(hip + 18)}M${f(cx)},${f(hip)}L${f(cx + 12)},${f(hip + 18)}`
      );
    },
  },
  {
    name: 'plain',
    aliases: ['label', 'none', 'text'],
    textCorners: 'none',
    size: (cw, ch) => ({ w: cw + 12, h: ch + 8 }),
    path: (b, radius) => rectPath(b.x, b.y, b.w, b.h, round(b, radius)),
  },
];

export const shapes: YuhwaPlugin = { name: 'shapes', shapes: kinds };
