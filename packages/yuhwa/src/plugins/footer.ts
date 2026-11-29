/**
 * A footer strip under the diagram, items spread edge to edge:
 *
 *   footer: **landfall** v2.4 | `eu-central-1` | updated {green: 2 min ago}
 */
import type { Decoration, YuhwaPlugin } from '../core/plugin.ts';
import { f, parseInline, tspans } from '../core/inline.ts';

const split = (v: string) =>
  v
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);

const footerDec: Decoration = {
  name: 'footer',
  setting: 'footer',
  measure(v, theme, m) {
    const items = split(v);
    if (!items.length) return null;
    const fs = theme.fontSize * 0.82;
    const w =
      items.reduce((a, it) => a + m(it.replace(/[*`~[\]{}]/g, ''), fs, 400, theme.mono), 0) +
      fs * 3 * (items.length - 1);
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
    items.forEach((it, i) => {
      const n = items.length;
      const [x, anchor] =
        n === 1
          ? [x0, 'start']
          : i === 0
            ? [x0, 'start']
            : i === n - 1
              ? [x1, 'end']
              : [x0 + ((x1 - x0) * i) / (n - 1), 'middle'];
      out.push(
        `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" text-anchor="${anchor}" font-size="${f(fs)}" xml:space="preserve">${tspans(parseInline(it), ink, theme, true)}</text>`,
      );
    });
    return `<g class="footer">${out.join('')}</g>`;
  },
};

export const footer: YuhwaPlugin = {
  name: 'footer',
  decorations: [footerDec],
};
