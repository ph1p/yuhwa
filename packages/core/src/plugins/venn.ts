/**
 * Venn diagrams as a panel:
 *
 *   venn teams "Team overlap" {
 *     Frontend [blue]: React
 *     Frontend: Design system
 *     Backend [size: 12]: Postgres
 *     Frontend, Backend: APIs
 *     Frontend, Backend, Ops: Ship it
 *   }
 *
 * A line names one set or an overlap of sets joined by `,`, then optional
 * props (`color`, `size`), then `: text` to write in that region. Each line
 * adds one line of text; sets appear in the order they are first named. One,
 * two and three sets are circles, sized by `size` when given (an overlap's
 * `size` sets how far its circles overlap); four sets are four ellipses, which
 * show every overlap. A color on an overlap tints just that overlap.
 *
 * Draggable part (`layout { teams size by 60 }`): the bottom right corner makes
 * the circles larger.
 */
import type { YuhwaPlugin, PanelCtx, PanelEditing, PanelKind, Box } from '../plugin.ts';
import { perPass, esc, f, inkColor, parseInline, plainText, segsW, tspans, nodeInk } from '../plugin.ts';
import { maxOf } from './shared.ts';
import { editVenn, vennParts } from './venn/edit.ts';
import { parseVenn, type Venn } from './venn/parse.ts';

export type { Venn } from './venn/parse.ts';

/** an ellipse: a circle when rx = ry; `rot` in degrees */
interface Shape {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  rot: number;
}

/** area of the lens two circles of radius a and b at distance d share */
function lens(a: number, b: number, d: number): number {
  if (d >= a + b) {
    return 0;
  }
  if (d <= Math.abs(a - b)) {
    return Math.PI * Math.min(a, b) ** 2;
  }
  const x = (d * d + a * a - b * b) / (2 * d);
  const y = d - x;
  const segment = (radius: number, offset: number) =>
    radius * radius * Math.acos(Math.min(1, Math.max(-1, offset / radius))) -
    offset * Math.sqrt(Math.max(0, radius * radius - offset * offset));
  return segment(a, x) + segment(b, y);
}

/** the distance at which two circles share `area`, by bisection (the lens shrinks as they part) */
function distanceFor(a: number, b: number, area: number): number {
  let lo = Math.abs(a - b);
  let hi = a + b;
  for (let iteration = 0; iteration < 50; iteration++) {
    const mid = (lo + hi) / 2;
    if (lens(a, b, mid) > area) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) / 2;
}

/** four ellipses that show all fifteen regions, in units of the base radius */
const FOUR: Shape[] = [
  { cx: -0.6, cy: 0.4, rx: 1.4, ry: 0.8, rot: 45 },
  { cx: 0, cy: 0, rx: 1.32, ry: 0.6, rot: 45 },
  { cx: 0, cy: 0, rx: 1.32, ry: 0.6, rot: -45 },
  { cx: 0.6, cy: 0.4, rx: 1.4, ry: 0.8, rot: -45 },
];

function shapesFor(data: Venn, baseRadius: number): Shape[] {
  const count = data.sets.length;
  if (count === 4) {
    return FOUR.map((shape) => ({
      cx: shape.cx * baseRadius,
      cy: shape.cy * baseRadius,
      rx: shape.rx * baseRadius,
      ry: shape.ry * baseRadius,
      rot: shape.rot,
    }));
  }
  const given = data.sets.map((set) => set.size).filter((size): size is number => size !== undefined && size > 0);
  const top = maxOf(given, 0);
  // area units: the largest set is a circle of radius baseRadius
  const unit = top > 0 ? (Math.PI * baseRadius * baseRadius) / top : 0;
  const radii = data.sets.map((set) =>
    top > 0 && set.size !== undefined ? baseRadius * Math.sqrt(Math.max(set.size, top * 0.02) / top) : baseRadius,
  );
  const dist = (i: number, j: number) => {
    const size = data.regions.find(
      (region) => region.sets.length === 2 && region.sets[0] === i && region.sets[1] === j,
    )?.size;
    if (size !== undefined && unit > 0) {
      return size === 0 ? radii[i] + radii[j] + baseRadius * 0.15 : distanceFor(radii[i], radii[j], size * unit);
    }
    return (radii[i] + radii[j]) * 0.56;
  };
  const circle = (cx: number, cy: number, radius: number): Shape => ({ cx, cy, rx: radius, ry: radius, rot: 0 });
  if (count === 1) {
    return [circle(0, 0, radii[0])];
  }
  const ab = dist(0, 1);
  if (count === 2) {
    return [circle(0, 0, radii[0]), circle(ab, 0, radii[1])];
  }
  const ac = dist(0, 2);
  const bc = dist(1, 2);
  const x = ab > 0 ? (ac * ac - bc * bc + ab * ab) / (2 * ab) : 0;
  const y = Math.sqrt(Math.max(0, ac * ac - x * x));
  return [circle(0, 0, radii[0]), circle(ab, 0, radii[1]), circle(x, y, radii[2])];
}

/** for one shape: whether p lies inside, and roughly how far it is from the outline */
function prober(shape: Shape): (x: number, y: number) => { inside: boolean; gap: number } {
  const angle = (-shape.rot * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const rmin = Math.min(shape.rx, shape.ry);
  return (x, y) => {
    const dx = x - shape.cx;
    const dy = y - shape.cy;
    const localX = dx * cos - dy * sin;
    const localY = dx * sin + dy * cos;
    const scaled = Math.sqrt((localX / shape.rx) ** 2 + (localY / shape.ry) ** 2);
    const len = Math.hypot(dx, dy);
    // along the ray from the centre: exact for circles, close enough for ellipses
    const gap = scaled > 0 ? len * Math.abs(1 - 1 / scaled) : rmin;
    return { inside: scaled < 1, gap: Math.min(gap, rmin * Math.abs(1 - scaled)) || gap };
  };
}

function extent(shape: Shape) {
  const angle = (shape.rot * Math.PI) / 180;
  const halfWidth = Math.sqrt((shape.rx * Math.cos(angle)) ** 2 + (shape.ry * Math.sin(angle)) ** 2);
  const halfHeight = Math.sqrt((shape.rx * Math.sin(angle)) ** 2 + (shape.ry * Math.cos(angle)) ** 2);
  return { x0: shape.cx - halfWidth, x1: shape.cx + halfWidth, y0: shape.cy - halfHeight, y1: shape.cy + halfHeight };
}

const geometry = perPass(function geometry(data: Venn, ctx: PanelCtx) {
  const { theme, measure } = ctx;
  const fs = ctx.fs * 0.88;
  const lh = fs * 1.3;
  const count = data.sets.length;
  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const texts = data.regions.map((region) => region.texts.map((text) => parseInline(text)));
  // each region's text block width, measured once for every try of `place`
  const widths = texts.map((lines) =>
    maxOf(
      lines.map((segs) => segsW(segs, fs, theme.mono, measure)),
      0,
    ),
  );
  const widest = maxOf(widths, 0);
  const baseRadius = Math.max(fs * 4, Math.max(fs * 6.5, widest * 1.05) + (size.x + size.y) / 2);
  // grow the shapes until every region's text fits inside it, a few times at most
  const place = (radius: number) => {
    let fits = true;
    const shapes = shapesFor(data, radius);
    const probes = shapes.map(prober);

    // the most open point of each region, from a grid over all shapes
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const shape of shapes) {
      const bounds = extent(shape);
      x0 = Math.min(x0, bounds.x0);
      x1 = Math.max(x1, bounds.x1);
      y0 = Math.min(y0, bounds.y0);
      y1 = Math.max(y1, bounds.y1);
    }
    // sample membership and distance to the nearest outline on a grid
    const step = radius / 24;
    const cols = Math.max(1, Math.ceil((x1 - x0) / step));
    const rows = Math.max(1, Math.ceil((y1 - y0) / step));
    const masks = new Int8Array(cols * rows);
    const gaps = new Float64Array(cols * rows);
    // the cells of each mask, in grid order
    const byMask = new Map<number, number[]>();
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        let mask = 0;
        let gap = Infinity;
        probes.forEach((probe, k) => {
          const hit = probe(x0 + (col + 0.5) * step, y0 + (row + 0.5) * step);
          if (hit.inside) {
            mask |= 1 << k;
          }
          gap = Math.min(gap, hit.gap);
        });
        const at = row * cols + col;
        masks[at] = mask;
        gaps[at] = gap;
        const list = byMask.get(mask);
        if (list) {
          list.push(at);
        } else {
          byMask.set(mask, [at]);
        }
      }
    }
    const cell = (x: number, y: number) => {
      const col = Math.floor((x - x0) / step);
      const row = Math.floor((y - y0) / step);
      return col < 0 || row < 0 || col >= cols || row >= rows ? -1 : row * cols + col;
    };
    // each region's text goes where its whole box stays inside the region and
    // furthest from any outline; failing that, at the region's most open point
    const spots = data.regions.map((region, i) => {
      const want = region.sets.reduce((acc, k) => acc | (1 << k), 0);
      const halfWidth = widths[i] / 2 + fs * 0.3;
      const halfHeight = (texts[i].length * lh) / 2;
      const dxs = [-halfWidth, 0, halfWidth];
      const dys = [-halfHeight, 0, halfHeight];
      let fit: { x: number; y: number; gap: number } | undefined;
      let open: { x: number; y: number; gap: number } | undefined;
      for (const at of byMask.get(want) ?? []) {
        const x = x0 + ((at % cols) + 0.5) * step;
        const y = y0 + (Math.floor(at / cols) + 0.5) * step;
        if (!open || gaps[at] > open.gap) {
          open = { x, y, gap: gaps[at] };
        }
        let gap = gaps[at];
        for (const dx of dxs) {
          for (const dy of dys) {
            const k = cell(x + dx, y + dy);
            gap = k < 0 || masks[k] !== want ? -1 : Math.min(gap, gaps[k]);
            if (gap < 0) {
              break;
            }
          }
          if (gap < 0) {
            break;
          }
        }
        if (gap >= 0 && (!fit || gap > fit.gap)) {
          fit = { x, y, gap };
        }
      }
      if (!fit) {
        fits = false;
      }
      return fit ?? open;
    });
    return { shapes, probes, spots, fits, x0, x1, y0, y1 };
  };
  let placement = place(baseRadius);
  for (let grow = 1; !placement.fits && grow <= 3; grow++) {
    placement = place(baseRadius * (1 + grow * 0.15));
  }
  const { shapes, probes, spots } = placement;
  let { x0, x1, y0, y1 } = placement;

  // set names just outside their shape, away from the others, preferring the top
  const cx = shapes.reduce((acc, shape) => acc + shape.cx, 0) / Math.max(1, count);
  const cy = shapes.reduce((acc, shape) => acc + shape.cy, 0) / Math.max(1, count);
  const names = data.sets.map((set) => parseInline(set.name));
  const labels = shapes.map((shape, k) => {
    const width = segsW(names[k], fs, theme.mono, measure, 700);
    let pick = { x: shape.cx, y: extent(shape).y0 - fs * 0.9, anchor: 'middle', score: -Infinity };
    for (let step = 0; step < 72; step++) {
      const angle = (step / 72) * Math.PI * 2;
      const rotation = (shape.rot * Math.PI) / 180;
      const ellipseX = Math.cos(angle) * shape.rx;
      const ellipseY = Math.sin(angle) * shape.ry;
      const bx = shape.cx + ellipseX * Math.cos(rotation) - ellipseY * Math.sin(rotation);
      const by = shape.cy + ellipseX * Math.sin(rotation) + ellipseY * Math.cos(rotation);
      const dx = bx - shape.cx;
      const dy = by - shape.cy;
      const len = Math.hypot(dx, dy) || 1;
      const px = bx + (dx / len) * fs * 0.6;
      const py = by + (dy / len) * fs * 0.6;
      const anchor = dx / len < -0.35 ? 'end' : dx / len > 0.35 ? 'start' : 'middle';
      const lx = anchor === 'end' ? px - width : anchor === 'middle' ? px - width / 2 : px;
      const ly = py + (dy / len) * fs * 0.4;
      // the label box must stay clear of every shape
      const clear = [
        [lx, ly - fs * 0.6],
        [lx + width, ly - fs * 0.6],
        [lx, ly + fs * 0.6],
        [lx + width, ly + fs * 0.6],
        [lx + width / 2, ly],
      ].every(([qx, qy]) => probes.every((probe) => !probe(qx, qy).inside));
      const score = (clear ? 0 : -1e6) + Math.hypot(bx - cx, by - cy) - (by - cy) * 0.6;
      if (score > pick.score) {
        pick = { x: px, y: ly, anchor, score };
      }
    }
    return { ...pick, w: width };
  });

  // bounds of shapes and labels
  for (const label of labels) {
    const lx = label.anchor === 'end' ? label.x - label.w : label.anchor === 'middle' ? label.x - label.w / 2 : label.x;
    x0 = Math.min(x0, lx);
    x1 = Math.max(x1, lx + label.w);
    y0 = Math.min(y0, label.y - fs * 0.7);
    y1 = Math.max(y1, label.y + fs * 0.7);
  }
  const pad = 2;
  return {
    fs,
    lh,
    shapes,
    texts,
    spots,
    names,
    labels,
    ox: pad - x0,
    oy: pad - y0,
    w: x1 - x0 + pad * 2,
    h: y1 - y0 + pad * 2,
  };
});

function shapeEl(shape: Shape, ox: number, oy: number, attrs: string): string {
  if (shape.rx === shape.ry) {
    return `<circle cx="${f(ox + shape.cx)}" cy="${f(oy + shape.cy)}" r="${f(shape.rx)}"${attrs}/>`;
  }
  const x = f(ox + shape.cx);
  const y = f(oy + shape.cy);
  return `<ellipse cx="${x}" cy="${y}" rx="${f(shape.rx)}" ry="${f(shape.ry)}" transform="rotate(${f(shape.rot)} ${x} ${y})"${attrs}/>`;
}

function renderVenn(data: Venn, box: Box, ctx: PanelCtx): string {
  const theme = ctx.theme;
  const layout = geometry(data, ctx);
  const ox = box.x + layout.ox;
  const oy = box.y + layout.oy;
  const opacity = Math.min(1, Math.max(0, Number(ctx.props.opacity ?? (theme.dark ? 0.3 : 0.22)) || 0));
  const color = (k: number) => inkColor(ctx.series(k, data.sets[k].tone), theme, theme.accent);
  const prefix = `${ctx.idPrefix ?? 'yw'}-venn-${Math.round(box.x)}-${Math.round(box.y)}`;
  const out: string[] = [];
  layout.shapes.forEach((shape, k) =>
    out.push(shapeEl(shape, ox, oy, ` fill="${color(k)}" fill-opacity="${f(opacity)}"`)),
  );
  // a colored overlap: the last set's shape, clipped by each of the others
  const tinted = data.regions
    .filter((region) => region.sets.length > 1 && region.tone)
    .sort((a, b) => a.sets.length - b.sets.length);
  if (tinted.length) {
    const used = new Set(tinted.flatMap((region) => region.sets.slice(0, -1)));
    out.unshift(
      `<defs>${[...used].map((k) => `<clipPath id="${prefix}-${k}">${shapeEl(layout.shapes[k], ox, oy, '')}</clipPath>`).join('')}</defs>`,
    );
    for (const region of tinted) {
      const inner = shapeEl(
        layout.shapes[region.sets[region.sets.length - 1]],
        ox,
        oy,
        ` fill="${inkColor(region.tone, theme, theme.accent)}" fill-opacity="${f(Math.min(1, opacity * 3))}"`,
      );
      out.push(
        region.sets.slice(0, -1).reduceRight((acc, k) => `<g clip-path="url(#${prefix}-${k})">${acc}</g>`, inner),
      );
    }
  }
  layout.shapes.forEach((shape, k) =>
    out.push(shapeEl(shape, ox, oy, ` fill="none" stroke="${color(k)}" stroke-width="1.5"`)),
  );
  const ink = nodeInk(theme);
  data.regions.forEach((_, i) => {
    const spot = layout.spots[i];
    if (!spot || !layout.texts[i].length) {
      return;
    }
    const top = oy + spot.y - ((layout.texts[i].length - 1) * layout.lh) / 2;
    layout.texts[i].forEach((segs, j) => {
      out.push(
        `<text x="${f(ox + spot.x)}" y="${f(top + j * layout.lh)}" dominant-baseline="central" text-anchor="middle" font-size="${f(layout.fs)}" xml:space="preserve">${tspans(segs, ink, theme)}</text>`,
      );
    });
  });
  layout.labels.forEach((label, k) => {
    out.push(
      `<text x="${f(ox + label.x)}" y="${f(oy + label.y)}" dominant-baseline="central" text-anchor="${label.anchor}" font-size="${f(layout.fs)}" font-weight="700" xml:space="preserve">${tspans(layout.names[k], { ...ink, text: color(k) }, theme)}<title>${esc(data.sets[k].name)}</title></text>`,
    );
  });
  return out.join('');
}

const VENN_EXAMPLE = `venn skills "Data science" {
  Maths: Statistics
  Code [#3b82f6]: Hacking
  Domain: Expertise
  Maths, Code: Machine learning
  Code, Domain: Danger zone
  Maths, Domain: Research
  Maths, Code, Domain [#f59e0b]: **Data science**
}`;

function vennText(data: Venn, opts: { ascii: boolean }): string[] {
  const join = opts.ascii ? ' & ' : ' ∩ ';
  const label = (region: Venn['regions'][number]) =>
    region.sets.map((index) => plainText(data.sets[index].name)).join(join);
  const size = (region: Venn['regions'][number]) => {
    const own = region.sets.length === 1 ? data.sets[region.sets[0]].size : region.size;
    return own === undefined ? '' : ` (size ${own})`;
  };
  return data.regions.map((region) => {
    const texts = region.texts.map(plainText).join('; ');
    return `${label(region)}${size(region)}${texts ? `: ${texts}` : ''}`;
  });
}

export const vennKind: PanelKind<Venn> = {
  name: 'venn',
  title: 'Venn diagram',
  description: 'Overlapping sets and what they share.',
  guide:
    'one region per line: `Set [color, size: n]: text` for a set, `A, B: text` for an overlap (`A, B, C` too); each line adds a line of text, sets come in order of first mention. 1 to 3 sets are circles, sized by `size`; 4 sets are ellipses.',
  layoutParts: '`size DX DY` makes the circles larger',
  syntax: 'venn id "Title" { Frontend: React; Backend: Postgres; Frontend, Backend: APIs }',
  parse: parseVenn,
  example: VENN_EXAMPLE,
  text: vennText,
  measure(data, ctx) {
    if (!data.sets.length) {
      return { w: 0, h: 0 };
    }
    const layout = geometry(data, ctx);
    return { w: layout.w, h: layout.h };
  },
  render: (data, box, ctx) => (data.sets.length ? renderVenn(data, box, ctx) : ''),
  options: { opacity: 'number' },
  help: { opacity: 'fill opacity of the sets, from 0 to 1' },
};

/** The editor's half of {@link vennKind}: drag handles and part edits. */
export const vennEditing: PanelEditing<Venn> = {
  parts: vennParts,
  editPart: editVenn,
  adds: 'set',
  handles(data, box, ctx) {
    if (!data.sets.length) {
      return [];
    }
    const layout = geometry(data, ctx);
    return [{ part: 'size', x: box.x + layout.w, y: box.y + layout.h, title: 'resize venn' }];
  },
};

export const venn: YuhwaPlugin = {
  name: 'venn',
  description: 'Adds the Venn diagram panel.',
  panels: [vennKind],
};
