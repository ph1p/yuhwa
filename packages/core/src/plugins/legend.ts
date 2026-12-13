/**
 * A legend strip under the diagram that explains classes, tones and arrows:
 *
 *   legend: .svc Service | .store Datastore | --> async call | red Deprecated
 *
 * Each item starts with a swatch: a class (`.svc`, drawn with the class's
 * colors and shape), a tone or color name (`red`, `#f97316`) or an arrow
 * (`->`, `-->`, `..>`, `=>`, `--`). The rest of the item is its label, with
 * inline markup.
 */
import type { Decoration, YuhwaPlugin, Diagram, Theme, Measure, NodeDecl } from '../plugin.ts';
import {
  approxMeasure,
  f,
  nodeInk,
  parseInline,
  segsW,
  splitBars,
  tspans,
  resolveColor,
  effectiveProps,
  resolveNodeStyle,
  normalizeShape,
  shapePath,
} from '../plugin.ts';

interface Item {
  kind: 'class' | 'color' | 'arrow';
  key: string;
  label: string;
}

const ARROW = /^(<-->|<\.\.>|<->|<=>|-->|\.\.>|->|=>|--|==)$/;

function items(value: string): Item[] {
  return splitBars(value)
    .filter(Boolean)
    .map((part) => {
      const [key, ...rest] = part.split(/\s+/);
      const label = rest.join(' ');
      if (ARROW.test(key)) {
        return { kind: 'arrow', key, label };
      }
      if (key.startsWith('.')) {
        return { kind: 'class', key: key.slice(1), label: label || key.slice(1) };
      }
      return { kind: 'color', key, label: label || key };
    });
}

const metrics = (theme: Theme) => {
  const fs = theme.fontSize * 0.82;
  return { fs, sw: fs * 1.6, sh: fs * 1.05, gap: fs * 0.5, space: fs * 1.6 };
};

function widths(list: Item[], theme: Theme, measure: Measure) {
  const { fs, sw, gap } = metrics(theme);
  return list.map((item) => sw + gap + segsW(parseInline(item.label), fs, theme.mono, measure));
}

function swatch(item: Item, x: number, y: number, theme: Theme, diagram: Diagram) {
  const { sw, sh } = metrics(theme);
  if (item.kind === 'arrow') {
    const color = theme.edge.stroke;
    // a start head (`<-->`, `<=>`) does not change the line style
    const line = item.key.replace(/^</, '');
    const width = line.startsWith('=') ? theme.edgeWidth * 2 : theme.edgeWidth;
    const dash = line.startsWith('-->')
      ? ` stroke-dasharray="${f(width * 3)} ${f(width * 2.5)}"`
      : line.startsWith('..')
        ? ` stroke-dasharray="${f(width)} ${f(width * 2)}"`
        : '';
    const head = item.key.endsWith('>');
    const headSize = 5 + width * 1.5;
    const x1 = x + sw;
    return (
      `<path d="M${f(x)},${f(y)}H${f(x1 - (head ? headSize * 0.6 : 0))}" stroke="${color}" stroke-width="${f(width)}"${dash} fill="none"/>` +
      (head
        ? `<path d="M${f(x1)},${f(y)}L${f(x1 - headSize)},${f(y - headSize * 0.5)}L${f(x1 - headSize)},${f(y + headSize * 0.5)}Z" fill="${color}"/>`
        : '') +
      (item.key.startsWith('<')
        ? `<path d="M${f(x)},${f(y)}L${f(x + headSize)},${f(y - headSize * 0.5)}L${f(x + headSize)},${f(y + headSize * 0.5)}Z" fill="${color}"/>`
        : '')
    );
  }
  const box = { x, y: y - sh / 2, w: sw, h: sh };
  if (item.kind === 'class') {
    const decl: NodeDecl = { id: '', label: '', props: {}, classes: [item.key], implicit: false };
    const props = effectiveProps(diagram, decl);
    const style = resolveNodeStyle(props, theme);
    const shape = normalizeShape(props.shape ?? diagram.settings.shape);
    const path = shapePath(shape === 'plain' ? 'rounded' : shape, box, Math.min(style.radius, 4));
    return `<path d="${path}" fill="${style.fill}" stroke="${style.stroke}" stroke-width="1.2"${style.dash ? ` stroke-dasharray="${style.dash}"` : ''}/>`;
  }
  const tone = theme.tone(item.key);
  const fill = tone?.fill ?? resolveColor(item.key, theme, 400) ?? theme.node.fill;
  const stroke = tone?.stroke ?? resolveColor(item.key, theme, 600) ?? theme.node.stroke;
  return `<rect x="${f(box.x)}" y="${f(box.y)}" width="${f(box.w)}" height="${f(box.h)}" rx="3" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`;
}

/** split the items into rows no wider than `max` */
function rows(itemWidths: number[], max: number, space: number) {
  const out: number[][] = [[]];
  let rowWidth = 0;
  itemWidths.forEach((itemWidth, index) => {
    const row = out[out.length - 1];
    if (row.length && rowWidth + space + itemWidth > max) {
      out.push([index]);
      rowWidth = itemWidth;
    } else {
      row.push(index);
      rowWidth += (row.length > 1 ? space : 0) + itemWidth;
    }
  });
  return out;
}

// legend rows wrap past this width
const MAX_W = 760;

const legendDec: Decoration = {
  name: 'legend',
  setting: 'legend',
  measure(value, theme) {
    const list = items(value);
    if (!list.length) {
      return null;
    }
    const { fs, space } = metrics(theme);
    // the approximate measure on both sides, so measure and render agree on rows
    const itemWidths = widths(list, theme, approxMeasure);
    const total = itemWidths.reduce((sum, width) => sum + width, 0) + space * (itemWidths.length - 1);
    const rowCount = rows(itemWidths, MAX_W, space).length;
    return { bottom: fs * 1.4 + rowCount * fs * 1.9, w: Math.min(total, MAX_W) };
  },
  render(value, area, theme, { pad, d: diagram }) {
    const list = items(value);
    const { fs, gap, space, sw } = metrics(theme);
    const itemWidths = widths(list, theme, approxMeasure);
    const ink = nodeInk(theme);
    const out: string[] = [];
    rows(itemWidths, Math.min(MAX_W, area.w - pad * 2), space).forEach((row, rowIndex) => {
      let x = area.x + pad;
      const y = area.y + fs * 1.4 + rowIndex * fs * 1.9;
      for (const index of row) {
        const item = list[index];
        out.push(swatch(item, x, y, theme, diagram));
        if (item.label) {
          out.push(
            `<text x="${f(x + sw + gap)}" y="${f(y)}" dominant-baseline="central" font-size="${f(fs)}" xml:space="preserve">${tspans(parseInline(item.label), ink, theme, true)}</text>`,
          );
        }
        x += itemWidths[index] + space;
      }
    });
    return `<g class="legend">${out.join('')}</g>`;
  },
};

export const legend: YuhwaPlugin = {
  name: 'legend',
  description: 'Adds the legend setting, a key for the colors used in the diagram.',
  decorations: [legendDec],
};
