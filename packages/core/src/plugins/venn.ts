/**
 * Venn diagrams as a panel:
 *
 *   venn teams "Team overlap" {
 *     Frontend [blue]: React
 *     Frontend: Design system
 *     Backend [size: 12]: Postgres
 *     Frontend & Backend: APIs
 *     Frontend & Backend & Ops: Ship it
 *   }
 *
 * A line names one set or an overlap of sets joined by `&`, then optional
 * props (`color`, `size`), then `: text` to write in that region. Each line
 * adds one line of text; sets appear in the order they are first named. One,
 * two and three sets are circles, sized by `size` when given (an overlap's
 * `size` sets how far its circles overlap); four sets are four ellipses, which
 * show every overlap. A colour on an overlap tints just that overlap.
 *
 * Draggable part (`layout { teams:size 60 }`): the bottom right corner makes
 * the circles larger.
 */
import type { YuhwaPlugin, PanelCtx, PanelKind, Box } from '../plugin.ts';
import {
  perPass,
  recolor,
  esc,
  f,
  inkColor,
  isColor,
  parseInline,
  parseProps,
  segsW,
  tspans,
  nodeInk,
  setLineProp,
  type Seg,
} from '../plugin.ts';
import { maxOf, partId, unquote, isComment, seriesTone } from './shared.ts';

interface VSet {
  name: string;
  id: string;
  tone?: string;
  size?: number;
  /** body line of its first own line, if any */
  line?: number;
}

interface VRegion {
  /** indexes into `sets`, ascending */
  sets: number[];
  texts: string[];
  tone?: string;
  size?: number;
  line?: number;
}

export interface Venn {
  sets: VSet[];
  /** overlaps of two or more sets, and the text of every region, in order of first mention */
  regions: VRegion[];
}

const MAX_SETS = 4;
const NAME = String.raw`(?:"(?:[^"\\]|\\.)*"|[^:"[\]&])+?`;
const LINE_RE = new RegExp(String.raw`^(${NAME}(?:\s*&\s*${NAME})*)(?:\s*\[([^\]]*)\])?\s*(?::(.*))?$`);
const HEAD_RE = new RegExp(String.raw`^(\s*${NAME}(?:\s*&\s*${NAME})*)(?:\s*\[([^\]]*)\])?(\s*(?::.*)?)$`);

const keyOf = (sets: number[]) => sets.join('&');

function parseVenn(body: string[], _props: Record<string, string>, warn: (i: number, msg: string) => void): Venn {
  const sets: VSet[] = [];
  const regions: VRegion[] = [];
  const byKey = new Map<string, VRegion>();
  const seen = new Set<string>();
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return;
    }
    const m = line.match(LINE_RE);
    if (!m) {
      return warn(i, `venn: cannot read "${line}" (expected "Set: text" or "A & B: text")`);
    }
    const names = m[1].split(/\s*&\s*(?=(?:(?:[^"\\]|\\.)*"(?:[^"\\]|\\.)*")*(?:[^"\\]|\\.)*$)/).map(unquote);
    if (names.some((n) => !n)) {
      return warn(i, `venn: a set name is missing in "${line}"`);
    }
    const props = parseProps(m[2]);
    const idx: number[] = [];
    for (const name of names) {
      let k = sets.findIndex((s) => s.name === name);
      if (k < 0) {
        if (sets.length >= MAX_SETS) {
          return warn(i, `venn: at most ${MAX_SETS} sets, "${name}" is skipped`);
        }
        k = sets.length;
        sets.push({ name, id: partId(name, seen, `s${k + 1}`, /^size$/) });
      }
      if (!idx.includes(k)) {
        idx.push(k);
      }
    }
    idx.sort((a, b) => a - b);
    let tone: string | undefined;
    let size: number | undefined;
    for (const [key, value] of Object.entries(props)) {
      if (key === 'color' && isColor(value)) {
        tone = value;
      } else if (key === 'size' && Number(value) >= 0) {
        size = Number(value);
      } else {
        warn(i, `venn: unknown prop "${key}${value === 'true' ? '' : `: ${value}`}" (use color or size)`);
      }
    }
    const key = keyOf(idx);
    let r = byKey.get(key);
    if (!r) {
      r = { sets: idx, texts: [] };
      byKey.set(key, r);
      regions.push(r);
    }
    r.line ??= i;
    const text = m[3]?.trim();
    if (text) {
      r.texts.push(text);
    }
    if (idx.length === 1) {
      const s = sets[idx[0]];
      s.tone = tone ?? s.tone;
      s.size = size ?? s.size;
      s.line ??= i;
    } else {
      r.tone = tone ?? r.tone;
      r.size = size ?? r.size;
    }
  });
  return { sets, regions };
}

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
  const seg = (r: number, h: number) =>
    r * r * Math.acos(Math.min(1, Math.max(-1, h / r))) - h * Math.sqrt(Math.max(0, r * r - h * h));
  return seg(a, x) + seg(b, y);
}

/** the distance at which two circles share `area`, by bisection (the lens shrinks as they part) */
function distanceFor(a: number, b: number, area: number): number {
  let lo = Math.abs(a - b);
  let hi = a + b;
  for (let it = 0; it < 50; it++) {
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

function shapesFor(v: Venn, R: number): Shape[] {
  const n = v.sets.length;
  if (n === 4) {
    return FOUR.map((s) => ({ cx: s.cx * R, cy: s.cy * R, rx: s.rx * R, ry: s.ry * R, rot: s.rot }));
  }
  const given = v.sets.map((s) => s.size).filter((s): s is number => s !== undefined && s > 0);
  const top = maxOf(given, 0);
  // area units: the largest set is a circle of radius R
  const unit = top > 0 ? (Math.PI * R * R) / top : 0;
  const r = v.sets.map((s) =>
    top > 0 && s.size !== undefined ? R * Math.sqrt(Math.max(s.size, top * 0.02) / top) : R,
  );
  const dist = (i: number, j: number) => {
    const size = v.regions.find((g) => g.sets.length === 2 && g.sets[0] === i && g.sets[1] === j)?.size;
    if (size !== undefined && unit > 0) {
      return size === 0 ? r[i] + r[j] + R * 0.15 : distanceFor(r[i], r[j], size * unit);
    }
    return (r[i] + r[j]) * 0.56;
  };
  const circle = (cx: number, cy: number, rr: number): Shape => ({ cx, cy, rx: rr, ry: rr, rot: 0 });
  if (n === 1) {
    return [circle(0, 0, r[0])];
  }
  const ab = dist(0, 1);
  if (n === 2) {
    return [circle(0, 0, r[0]), circle(ab, 0, r[1])];
  }
  const ac = dist(0, 2);
  const bc = dist(1, 2);
  const x = ab > 0 ? (ac * ac - bc * bc + ab * ab) / (2 * ab) : 0;
  const y = Math.sqrt(Math.max(0, ac * ac - x * x));
  return [circle(0, 0, r[0]), circle(ab, 0, r[1]), circle(x, y, r[2])];
}

/** for one shape: whether p lies inside, and roughly how far it is from the outline */
function prober(s: Shape): (x: number, y: number) => { inside: boolean; gap: number } {
  const t = (-s.rot * Math.PI) / 180;
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  const rmin = Math.min(s.rx, s.ry);
  return (x, y) => {
    const dx = x - s.cx;
    const dy = y - s.cy;
    const u = dx * cos - dy * sin;
    const w = dx * sin + dy * cos;
    const q = Math.sqrt((u / s.rx) ** 2 + (w / s.ry) ** 2);
    const len = Math.hypot(dx, dy);
    // along the ray from the centre: exact for circles, close enough for ellipses
    const gap = q > 0 ? len * Math.abs(1 - 1 / q) : rmin;
    return { inside: q < 1, gap: Math.min(gap, rmin * Math.abs(1 - q)) || gap };
  };
}

function extent(s: Shape) {
  const t = (s.rot * Math.PI) / 180;
  const hx = Math.sqrt((s.rx * Math.cos(t)) ** 2 + (s.ry * Math.sin(t)) ** 2);
  const hy = Math.sqrt((s.rx * Math.sin(t)) ** 2 + (s.ry * Math.cos(t)) ** 2);
  return { x0: s.cx - hx, x1: s.cx + hx, y0: s.cy - hy, y1: s.cy + hy };
}

const geometry = perPass(function geometry(v: Venn, ctx: PanelCtx) {
  const { theme: T, measure } = ctx;
  const fs = ctx.fs * 0.88;
  const lh = fs * 1.3;
  const n = v.sets.length;
  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const texts = v.regions.map((g) => g.texts.map((t) => parseInline(t)));
  // each region's text block width, measured once for every try of `place`
  const widths = texts.map((ls) =>
    maxOf(
      ls.map((segs) => segsW(segs, fs, T.mono, measure)),
      0,
    ),
  );
  const widest = maxOf(widths, 0);
  const R0 = Math.max(fs * 4, Math.max(fs * 6.5, widest * 1.05) + (size.x + size.y) / 2);
  // grow the shapes until every region's text fits inside it, a few times at most
  const place = (R: number) => {
    let fits = true;
    const shapes = shapesFor(v, R);
    const probes = shapes.map(prober);

    // the most open point of each region, from a grid over all shapes
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const s of shapes) {
      const e = extent(s);
      x0 = Math.min(x0, e.x0);
      x1 = Math.max(x1, e.x1);
      y0 = Math.min(y0, e.y0);
      y1 = Math.max(y1, e.y1);
    }
    // sample membership and distance to the nearest outline on a grid
    const step = R / 24;
    const cols = Math.max(1, Math.ceil((x1 - x0) / step));
    const rows = Math.max(1, Math.ceil((y1 - y0) / step));
    const masks = new Int8Array(cols * rows);
    const gaps = new Float64Array(cols * rows);
    // the cells of each mask, in grid order
    const byMask = new Map<number, number[]>();
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let mask = 0;
        let gap = Infinity;
        probes.forEach((probe, k) => {
          const p = probe(x0 + (c + 0.5) * step, y0 + (r + 0.5) * step);
          if (p.inside) {
            mask |= 1 << k;
          }
          gap = Math.min(gap, p.gap);
        });
        const at = r * cols + c;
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
      const c = Math.floor((x - x0) / step);
      const r = Math.floor((y - y0) / step);
      return c < 0 || r < 0 || c >= cols || r >= rows ? -1 : r * cols + c;
    };
    // each region's text goes where its whole box stays inside the region and
    // furthest from any outline; failing that, at the region's most open point
    const spots = v.regions.map((g, i) => {
      const want = g.sets.reduce((a, k) => a | (1 << k), 0);
      const hw = widths[i] / 2 + fs * 0.3;
      const hh = (texts[i].length * lh) / 2;
      const dxs = [-hw, 0, hw];
      const dys = [-hh, 0, hh];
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
  let P = place(R0);
  for (let grow = 1; !P.fits && grow <= 3; grow++) {
    P = place(R0 * (1 + grow * 0.15));
  }
  const { shapes, probes, spots } = P;
  let { x0, x1, y0, y1 } = P;

  // set names just outside their shape, away from the others, preferring the top
  const cx = shapes.reduce((a, s) => a + s.cx, 0) / Math.max(1, n);
  const cy = shapes.reduce((a, s) => a + s.cy, 0) / Math.max(1, n);
  const names = v.sets.map((s) => parseInline(s.name));
  const labels = shapes.map((s, k) => {
    const w = segsW(names[k], fs, T.mono, measure, 700);
    let pick = { x: s.cx, y: extent(s).y0 - fs * 0.9, anchor: 'middle', score: -Infinity };
    for (let a = 0; a < 72; a++) {
      const t = (a / 72) * Math.PI * 2;
      const r = (s.rot * Math.PI) / 180;
      const u = Math.cos(t) * s.rx;
      const vv = Math.sin(t) * s.ry;
      const bx = s.cx + u * Math.cos(r) - vv * Math.sin(r);
      const by = s.cy + u * Math.sin(r) + vv * Math.cos(r);
      const dx = bx - s.cx;
      const dy = by - s.cy;
      const len = Math.hypot(dx, dy) || 1;
      const px = bx + (dx / len) * fs * 0.6;
      const py = by + (dy / len) * fs * 0.6;
      const anchor = dx / len < -0.35 ? 'end' : dx / len > 0.35 ? 'start' : 'middle';
      const lx = anchor === 'end' ? px - w : anchor === 'middle' ? px - w / 2 : px;
      const ly = py + (dy / len) * fs * 0.4;
      // the label box must stay clear of every shape
      const clear = [
        [lx, ly - fs * 0.6],
        [lx + w, ly - fs * 0.6],
        [lx, ly + fs * 0.6],
        [lx + w, ly + fs * 0.6],
        [lx + w / 2, ly],
      ].every(([qx, qy]) => probes.every((probe) => !probe(qx, qy).inside));
      const score = (clear ? 0 : -1e6) + Math.hypot(bx - cx, by - cy) - (by - cy) * 0.6;
      if (score > pick.score) {
        pick = { x: px, y: ly, anchor, score };
      }
    }
    return { ...pick, w };
  });

  // bounds of shapes and labels
  for (const l of labels) {
    const lx = l.anchor === 'end' ? l.x - l.w : l.anchor === 'middle' ? l.x - l.w / 2 : l.x;
    x0 = Math.min(x0, lx);
    x1 = Math.max(x1, lx + l.w);
    y0 = Math.min(y0, l.y - fs * 0.7);
    y1 = Math.max(y1, l.y + fs * 0.7);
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

function shapeEl(s: Shape, ox: number, oy: number, attrs: string): string {
  if (s.rx === s.ry) {
    return `<circle cx="${f(ox + s.cx)}" cy="${f(oy + s.cy)}" r="${f(s.rx)}"${attrs}/>`;
  }
  const x = f(ox + s.cx);
  const y = f(oy + s.cy);
  return `<ellipse cx="${x}" cy="${y}" rx="${f(s.rx)}" ry="${f(s.ry)}" transform="rotate(${f(s.rot)} ${x} ${y})"${attrs}/>`;
}

function renderVenn(v: Venn, box: Box, ctx: PanelCtx): string {
  const T = ctx.theme;
  const G = geometry(v, ctx);
  const ox = box.x + G.ox;
  const oy = box.y + G.oy;
  const opacity = Math.min(1, Math.max(0, Number(ctx.props.opacity ?? (T.dark ? 0.3 : 0.22)) || 0));
  const color = (k: number) => inkColor(seriesTone(v.sets[k].tone, k), T, T.accent);
  const pfx = `${ctx.idPrefix ?? 'yw'}-venn-${Math.round(box.x)}-${Math.round(box.y)}`;
  const out: string[] = [];
  G.shapes.forEach((s, k) => out.push(shapeEl(s, ox, oy, ` fill="${color(k)}" fill-opacity="${f(opacity)}"`)));
  // a coloured overlap: the last set's shape, clipped by each of the others
  const tinted = v.regions.filter((g) => g.sets.length > 1 && g.tone).sort((a, b) => a.sets.length - b.sets.length);
  if (tinted.length) {
    const used = new Set(tinted.flatMap((g) => g.sets.slice(0, -1)));
    out.unshift(
      `<defs>${[...used].map((k) => `<clipPath id="${pfx}-${k}">${shapeEl(G.shapes[k], ox, oy, '')}</clipPath>`).join('')}</defs>`,
    );
    for (const g of tinted) {
      const inner = shapeEl(
        G.shapes[g.sets[g.sets.length - 1]],
        ox,
        oy,
        ` fill="${inkColor(g.tone, T, T.accent)}" fill-opacity="${f(Math.min(1, opacity * 3))}"`,
      );
      out.push(g.sets.slice(0, -1).reduceRight((acc, k) => `<g clip-path="url(#${pfx}-${k})">${acc}</g>`, inner));
    }
  }
  G.shapes.forEach((s, k) => out.push(shapeEl(s, ox, oy, ` fill="none" stroke="${color(k)}" stroke-width="1.5"`)));
  const ink = nodeInk(T);
  v.regions.forEach((g, i) => {
    const spot = G.spots[i];
    if (!spot || !G.texts[i].length) {
      return;
    }
    const top = oy + spot.y - ((G.texts[i].length - 1) * G.lh) / 2;
    G.texts[i].forEach((segs: Seg[], j) => {
      out.push(
        `<text x="${f(ox + spot.x)}" y="${f(top + j * G.lh)}" dominant-baseline="central" text-anchor="middle" font-size="${f(G.fs)}" xml:space="preserve">${tspans(segs, ink, T)}</text>`,
      );
    });
  });
  G.labels.forEach((l, k) => {
    out.push(
      `<text x="${f(ox + l.x)}" y="${f(oy + l.y)}" dominant-baseline="central" text-anchor="${l.anchor}" font-size="${f(G.fs)}" font-weight="700" xml:space="preserve">${tspans(G.names[k], { ...ink, text: color(k) }, T)}<title>${esc(v.sets[k].name)}</title></text>`,
    );
  });
  return out.join('');
}

/** a set name as written: quoted when it would not read back */
const setName = (name: string) => (/[:"[\]&]|^\s|\s$/.test(name) ? JSON.stringify(name) : name);
const regionId = (v: Venn, g: VRegion) => g.sets.map((k) => v.sets[k].id).join('+');
const never = () => false;

export const vennKind: PanelKind<Venn> = {
  name: 'venn',
  guide:
    'one region per line: `Set [color, size: n]: text` for a set, `A & B: text` for an overlap (`A & B & C` too); each line adds a line of text, sets come in order of first mention. 1 to 3 sets are circles, sized by `size`; 4 sets are ellipses.',
  layoutParts: '`size DX DY` makes the circles larger',
  syntax: 'venn id "Title" { Frontend: React; Backend: Postgres; Frontend & Backend: APIs }',
  parse: parseVenn,
  measure(v, ctx) {
    if (!v.sets.length) {
      return { w: 0, h: 0 };
    }
    const G = geometry(v, ctx);
    return { w: G.w, h: G.h };
  },
  render: (v, box, ctx) => (v.sets.length ? renderVenn(v, box, ctx) : ''),
  options: { opacity: 'number' },
  help: { opacity: 'fill opacity of the sets, from 0 to 1' },
  parts: (v) => [
    ...v.sets.map((s) => ({ id: s.id, label: s.name, kind: 'set', tone: s.tone })),
    ...v.regions
      .filter((g) => g.sets.length > 1)
      .map((g) => ({
        id: regionId(v, g),
        label: g.sets.map((k) => v.sets[k].name).join(' & '),
        kind: 'overlap',
        tone: g.tone,
      })),
  ],
  editPart: recolor((body, id, tone, v) => {
    const set = v.sets.findIndex((s) => s.id === id);
    const region = v.regions.find((g) =>
      set >= 0 ? g.sets.length === 1 && g.sets[0] === set : g.sets.length > 1 && regionId(v, g) === id,
    );
    if (set < 0 && !region) {
      return null;
    }
    const line = set >= 0 ? v.sets[set].line : region!.line;
    if (line === undefined) {
      const head = set >= 0 ? setName(v.sets[set].name) : region!.sets.map((k) => setName(v.sets[k].name)).join(' & ');
      return tone ? [...body, `${head} [${tone}]`] : body;
    }
    const out = [...body];
    out[line] = setLineProp(body[line], HEAD_RE, 'color', tone, never);
    return out;
  }),
  handles(v, box, ctx) {
    if (!v.sets.length) {
      return [];
    }
    const G = geometry(v, ctx);
    return [{ part: 'size', x: box.x + G.w, y: box.y + G.h, title: 'resize venn' }];
  },
};

export const venn: YuhwaPlugin = {
  name: 'venn',
  panels: [vennKind],
};
