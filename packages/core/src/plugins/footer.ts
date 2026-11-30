/**
 * A footer strip under the diagram, items spread edge to edge:
 *
 *   footer: **landfall** v2.4 | `eu-central-1` | updated {green: 2 min ago}
 */
import type { Decoration, YuhwaPlugin } from '../core/plugin.ts';
import { f, parseInline, segsW, tspans } from '../core/inline.ts';
import { approxMeasure, type Measure } from '../core/measure.ts';

const split = (v: string) =>
  v
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);

/** item widths from the last measure, so render places them with the real metrics */
const measured = new Map<string, number[]>();
const key = (v: string, fs: number, mono: boolean) => `${fs}|${mono}|${v}`;

function widths(items: string[], fs: number, mono: boolean, m: Measure): number[] {
  return items.map((it) => segsW(parseInline(it), fs, mono, m));
}

const footerDec: Decoration = {
  name: 'footer',
  setting: 'footer',
  measure(v, theme, m) {
    const items = split(v);
    if (!items.length) return null;
    const fs = theme.fontSize * 0.82;
    const ws = widths(items, fs, theme.mono, m);
    if (measured.size > 64) measured.clear();
    measured.set(key(v, fs, theme.mono), ws);
    const w = ws.reduce((a, b) => a + b, 0) + fs * 3 * (items.length - 1);
    return { bottom: fs * 2.8, w };
  },
  render(v, area, theme, { pad }) {
    const items = split(v);
    const fs = theme.fontSize * 0.82;
    const y = area.y + area.h * 0.55;
    const ink = { text: theme.node.text, sub: theme.node.sub, stroke: theme.node.stroke };
    const x0 = area.x + pad;
    const x1 = area.x + area.w - pad;
    const out = [`<path d="M${f(x0)},${f(area.y)}H${f(x1)}" stroke="${theme.group.stroke}" stroke-width="1"/>`];
    // place by measured widths and spread the leftover space into the gaps
    const ws = measured.get(key(v, fs, theme.mono)) ?? widths(items, fs, theme.mono, approxMeasure);
    const n = items.length;
    const gap = n > 1 ? (x1 - x0 - ws.reduce((a, b) => a + b, 0)) / (n - 1) : 0;
    let x = x0;
    items.forEach((it, i) => {
      out.push(
        `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" font-size="${f(fs)}" xml:space="preserve">${tspans(parseInline(it), ink, theme, true)}</text>`,
      );
      x += ws[i] + gap;
    });
    return `<g class="footer">${out.join('')}</g>`;
  },
};

export const footer: YuhwaPlugin = {
  name: 'footer',
  decorations: [footerDec],
};
