/**
 * A legend strip under the diagram that explains classes, tones and arrows:
 *
 *   legend: .svc Service | .store Datastore | --> async call | red Deprecated
 *
 * Each item starts with a swatch: a class (`.svc`, drawn with the class's
 * colours and shape), a tone or colour name (`red`, `#f97316`) or an arrow
 * (`->`, `-->`, `..>`, `=>`, `--`). The rest of the item is its label, with
 * inline markup.
 */
import type { Decoration, YuhwaPlugin } from '../core/plugin.ts';
import type { Diagram, NodeDecl } from '../core/types.ts';
import type { Theme } from '../core/theme.ts';
import { approxMeasure, type Measure } from '../core/measure.ts';
import { f, parseInline, segsW, tspans } from '../core/inline.ts';
import { effectiveProps, resolveNodeStyle } from '../core/style.ts';
import { normalizeShape, shapePath } from '../core/shapes.ts';
import { resolveColor } from '../core/theme.ts';

interface Item {
  kind: 'class' | 'color' | 'arrow';
  key: string;
  label: string;
}

const ARROW = /^(<->|==>|=>|-->|\.\.>|->|--)$/;

function items(v: string): Item[] {
  return v
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const [key, ...rest] = s.split(/\s+/);
      const label = rest.join(' ');
      if (key.startsWith('.')) return { kind: 'class', key: key.slice(1), label: label || key.slice(1) };
      if (ARROW.test(key)) return { kind: 'arrow', key, label };
      return { kind: 'color', key, label: label || key };
    });
}

const metrics = (theme: Theme) => {
  const fs = theme.fontSize * 0.82;
  return { fs, sw: fs * 1.6, sh: fs * 1.05, gap: fs * 0.5, space: fs * 1.6 };
};

function widths(list: Item[], theme: Theme, m: Measure): number[] {
  const { fs, sw, gap } = metrics(theme);
  return list.map((it) => sw + gap + segsW(parseInline(it.label), fs, theme.mono, m));
}

function swatch(it: Item, x: number, y: number, theme: Theme, d: Diagram): string {
  const { sw, sh } = metrics(theme);
  if (it.kind === 'arrow') {
    const color = theme.edge.stroke;
    const w = it.key.startsWith('=') ? theme.edgeWidth * 2 : theme.edgeWidth;
    const dash = it.key.startsWith('-->')
      ? ` stroke-dasharray="${f(w * 3)} ${f(w * 2.5)}"`
      : it.key.startsWith('..')
        ? ` stroke-dasharray="${f(w)} ${f(w * 2)}"`
        : '';
    const head = it.key.endsWith('>');
    const L = 5 + w * 1.5;
    const x1 = x + sw;
    return (
      `<path d="M${f(x)},${f(y)}H${f(x1 - (head ? L * 0.6 : 0))}" stroke="${color}" stroke-width="${f(w)}"${dash} fill="none"/>` +
      (head
        ? `<path d="M${f(x1)},${f(y)}L${f(x1 - L)},${f(y - L * 0.5)}L${f(x1 - L)},${f(y + L * 0.5)}Z" fill="${color}"/>`
        : '') +
      (it.key.startsWith('<')
        ? `<path d="M${f(x)},${f(y)}L${f(x + L)},${f(y - L * 0.5)}L${f(x + L)},${f(y + L * 0.5)}Z" fill="${color}"/>`
        : '')
    );
  }
  const box = { x, y: y - sh / 2, w: sw, h: sh };
  if (it.kind === 'class') {
    const decl: NodeDecl = { id: '', label: '', props: {}, classes: [it.key], implicit: false };
    const p = effectiveProps(d, decl);
    const s = resolveNodeStyle(d, decl, p, theme);
    const shape = normalizeShape(p.shape ?? d.settings.shape);
    const path = shapePath(shape === 'text' ? 'rounded' : shape, box, Math.min(s.radius, 4));
    return `<path d="${path}" fill="${s.fill}" stroke="${s.stroke}" stroke-width="1.2"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}/>`;
  }
  const tone = theme.tone(it.key);
  const fill = tone?.fill ?? resolveColor(it.key, theme, 400) ?? theme.node.fill;
  const stroke = tone?.stroke ?? resolveColor(it.key, theme, 600) ?? theme.node.stroke;
  return `<rect x="${f(box.x)}" y="${f(box.y)}" width="${f(box.w)}" height="${f(box.h)}" rx="3" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`;
}

/** split the items into rows no wider than `max` */
function rows(ws: number[], max: number, space: number): number[][] {
  const out: number[][] = [[]];
  let w = 0;
  ws.forEach((iw, i) => {
    const row = out[out.length - 1];
    if (row.length && w + space + iw > max) {
      out.push([i]);
      w = iw;
    } else {
      row.push(i);
      w += (row.length > 1 ? space : 0) + iw;
    }
  });
  return out;
}

// legend rows wrap past this width
const MAX_W = 760;

const legendDec: Decoration = {
  name: 'legend',
  setting: 'legend',
  measure(v, theme) {
    const list = items(v);
    if (!list.length) return null;
    const { fs, space } = metrics(theme);
    // the approximate measure on both sides, so measure and render agree on rows
    const ws = widths(list, theme, approxMeasure);
    const total = ws.reduce((a, b) => a + b, 0) + space * (ws.length - 1);
    const n = rows(ws, MAX_W, space).length;
    return { bottom: fs * 1.4 + n * fs * 1.9, w: Math.min(total, MAX_W) };
  },
  render(v, area, theme, { pad, d }) {
    const list = items(v);
    const { fs, gap, space, sw } = metrics(theme);
    const ws = widths(list, theme, approxMeasure);
    const ink = { text: theme.node.text, sub: theme.node.sub, stroke: theme.node.stroke };
    const out: string[] = [];
    rows(ws, Math.min(MAX_W, area.w - pad * 2), space).forEach((row, r) => {
      let x = area.x + pad;
      const y = area.y + fs * 1.4 + r * fs * 1.9;
      for (const i of row) {
        const it = list[i];
        out.push(swatch(it, x, y, theme, d));
        if (it.label)
          out.push(
            `<text x="${f(x + sw + gap)}" y="${f(y)}" dominant-baseline="central" font-size="${f(fs)}" xml:space="preserve">${tspans(parseInline(it.label), ink, theme, true)}</text>`,
          );
        x += ws[i] + space;
      }
    });
    return `<g class="legend">${out.join('')}</g>`;
  },
};

export const legend: YuhwaPlugin = {
  name: 'legend',
  decorations: [legendDec],
};
