/**
 * The built-in edge end markers, `[head: name]` / `[tail: name]`. `none` is
 * core: it means no marker. Every drawn marker comes from a plugin, these
 * included.
 */
import type { MarkerKind, YuhwaPlugin, Point } from '../plugin.ts';
import { f } from '../plugin.ts';

/** a point in the marker's frame: x runs along the line towards the tip, y across it */
const frame = (at: Point, angle: number) => {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return (x: number, y: number) => `${f(at.x + x * cos - y * sin)},${f(at.y + x * sin + y * cos)}`;
};

const kinds: MarkerKind[] = [
  {
    name: 'arrow',
    inset: (size) => size * 0.8,
    render(at, angle, { color, width, size }) {
      const point = frame(at, angle);
      return `<path d="M${point(0, 0)}L${point(-size, size * 0.5)}Q${point(-size * 0.78, 0)} ${point(-size, -size * 0.5)}Z" fill="${color}" stroke="${color}" stroke-width="${f(width * 0.5)}" stroke-linejoin="round"/>`;
    },
  },
  {
    name: 'open',
    inset: (_size, width) => width * 0.8,
    render(at, angle, { color, width, size }) {
      const point = frame(at, angle);
      return `<path d="M${point(-size * 0.95, size * 0.55)}L${point(0, 0)}L${point(-size * 0.95, -size * 0.55)}" fill="none" stroke="${color}" stroke-width="${f(width)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    },
  },
  {
    name: 'dot',
    inset: (size) => size * 0.7,
    render(at, angle, { color, size }) {
      const radius = size * 0.36;
      const [cx, cy] = frame(at, angle)(-radius, 0).split(',');
      return `<circle cx="${cx}" cy="${cy}" r="${f(radius)}" fill="${color}"/>`;
    },
  },
  {
    name: 'diamond',
    inset: (size) => size * 1.6,
    render(at, angle, { color, size }) {
      const point = frame(at, angle);
      return `<path d="M${point(0, 0)}L${point(-size * 0.8, size * 0.45)}L${point(-size * 1.6, 0)}L${point(-size * 0.8, -size * 0.45)}Z" fill="${color}"/>`;
    },
  },
  {
    name: 'bar',
    render(at, angle, { color, width, size }) {
      const point = frame(at, angle);
      return `<path d="M${point(-4, size * 0.6)}L${point(-4, -size * 0.6)}" stroke="${color}" stroke-width="${f(width * 1.2)}" stroke-linecap="round"/>`;
    },
  },
];

export const markers: YuhwaPlugin = {
  name: 'markers',
  description: 'Adds the edge end markers: arrow, open, dot, diamond and bar.',
  markers: kinds,
};
