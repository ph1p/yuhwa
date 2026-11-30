/**
 * The built-in edge end markers, `[head: name]` / `[tail: name]`. `none` is
 * core: it means no marker. Every drawn marker comes from a plugin, these
 * included.
 */
import type { MarkerKind, YuhwaPlugin } from '../core/plugin.ts';
import type { Point } from '../core/types.ts';
import { f } from '../core/inline.ts';

/** a point in the marker's frame: x runs along the line towards the tip, y across it */
const frame = (at: Point, angle: number) => {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return (x: number, y: number) => `${f(at.x + x * cos - y * sin)},${f(at.y + x * sin + y * cos)}`;
};

const kinds: MarkerKind[] = [
  {
    name: 'arrow',
    inset: (L) => L * 0.8,
    render(at, angle, { color, width: w, size: L }) {
      const P = frame(at, angle);
      return `<path d="M${P(0, 0)}L${P(-L, L * 0.5)}Q${P(-L * 0.78, 0)} ${P(-L, -L * 0.5)}Z" fill="${color}" stroke="${color}" stroke-width="${f(w * 0.5)}" stroke-linejoin="round"/>`;
    },
  },
  {
    name: 'open',
    inset: (_L, w) => w * 0.8,
    render(at, angle, { color, width: w, size: L }) {
      const P = frame(at, angle);
      return `<path d="M${P(-L * 0.95, L * 0.55)}L${P(0, 0)}L${P(-L * 0.95, -L * 0.55)}" fill="none" stroke="${color}" stroke-width="${f(w)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    },
  },
  {
    name: 'dot',
    inset: (L) => L * 0.7,
    render(at, angle, { color, size: L }) {
      const r = L * 0.36;
      const [cx, cy] = frame(at, angle)(-r, 0).split(',');
      return `<circle cx="${cx}" cy="${cy}" r="${f(r)}" fill="${color}"/>`;
    },
  },
  {
    name: 'diamond',
    inset: (L) => L * 1.6,
    render(at, angle, { color, size: L }) {
      const P = frame(at, angle);
      return `<path d="M${P(0, 0)}L${P(-L * 0.8, L * 0.45)}L${P(-L * 1.6, 0)}L${P(-L * 0.8, -L * 0.45)}Z" fill="${color}"/>`;
    },
  },
  {
    name: 'bar',
    render(at, angle, { color, width: w, size: L }) {
      const P = frame(at, angle);
      return `<path d="M${P(-4, L * 0.6)}L${P(-4, -L * 0.6)}" stroke="${color}" stroke-width="${f(w * 1.2)}" stroke-linecap="round"/>`;
    },
  },
];

export const markers: YuhwaPlugin = { name: 'markers', markers: kinds };
