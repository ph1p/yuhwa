/**
 * A footer strip under the diagram, items spread edge to edge:
 *
 *   footer: **landfall** v2.4 | `eu-central-1` | updated {green | 2 min ago}
 */
import type { Decoration, YuhwaPlugin, Measure } from '../plugin.ts';
import { f, nodeInk, parseInline, segsW, splitBars, tspans, approxMeasure } from '../plugin.ts';

/** item widths from the last measure, so render places them with the real metrics */
const measured = new Map<string, number[]>();
const cacheKey = (value: string, fontSize: number, mono: boolean) => `${fontSize}|${mono}|${value}`;

function widths(items: string[], fontSize: number, mono: boolean, measure: Measure): number[] {
  return items.map((item) => segsW(parseInline(item), fontSize, mono, measure));
}

const footerDec: Decoration = {
  name: 'footer',
  setting: 'footer',
  measure(value, theme, measure) {
    const items = splitBars(value).filter(Boolean);
    if (!items.length) {
      return null;
    }
    const fontSize = theme.fontSize * 0.82;
    const itemWidths = widths(items, fontSize, theme.mono, measure);
    if (measured.size > 64) {
      measured.clear();
    }
    measured.set(cacheKey(value, fontSize, theme.mono), itemWidths);
    const w = itemWidths.reduce((sum, width) => sum + width, 0) + fontSize * 3 * (items.length - 1);
    return { bottom: fontSize * 2.8, w };
  },
  render(value, area, theme, { pad }) {
    const items = splitBars(value).filter(Boolean);
    const fontSize = theme.fontSize * 0.82;
    const y = area.y + area.h * 0.55;
    const ink = nodeInk(theme);
    const x0 = area.x + pad;
    const x1 = area.x + area.w - pad;
    const out = [`<path d="M${f(x0)},${f(area.y)}H${f(x1)}" stroke="${theme.group.stroke}" stroke-width="1"/>`];
    // place by measured widths and spread the leftover space into the gaps
    const itemWidths =
      measured.get(cacheKey(value, fontSize, theme.mono)) ?? widths(items, fontSize, theme.mono, approxMeasure);
    const count = items.length;
    const gap = count > 1 ? (x1 - x0 - itemWidths.reduce((sum, width) => sum + width, 0)) / (count - 1) : 0;
    let x = x0;
    items.forEach((item, index) => {
      out.push(
        `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" font-size="${f(fontSize)}" xml:space="preserve">${tspans(parseInline(item), ink, theme, true)}</text>`,
      );
      x += itemWidths[index] + gap;
    });
    return `<g class="footer">${out.join('')}</g>`;
  },
};

export const footer: YuhwaPlugin = {
  name: 'footer',
  description: 'Adds the footer setting, a bar of text along the bottom of the diagram.',
  decorations: [footerDec],
};
