/**
 * Chart rows for card bodies.
 *
 *   bars: 3, 5, 4, 8, 6           small bar chart
 *   bars [green]: 3, 5, 4, 8, 6   … in a colour
 *   spark: 3, 5, 4, 8, 6          sparkline with a soft area
 *   progress: 72% Disk            labelled progress bar
 *   progress [amber]: 9/12 Tasks  fractions work too
 *   stat: 99.9% uptime | 42ms p95 KPI columns (value, then label)
 */
import type { YuhwaPlugin, RowKind, RowPaint, Seg } from '../plugin.ts';
import {
  esc,
  f,
  inkColor,
  parseInline,
  segsW,
  splitBars,
  splitHead,
  renderSegs,
  textEl,
  COLOR_TOKEN,
} from '../plugin.ts';

const nums = (s: string) =>
  s
    .split(/[\s,]+/)
    .map(Number)
    .filter((v) => Number.isFinite(v));

/** smallest and largest value; loops, since spreading 100k+ values overflows the stack */
function extent(values: number[]): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    if (v < lo) {
      lo = v;
    }
    if (v > hi) {
      hi = v;
    }
  }
  return [lo, hi];
}

const toneOf = (c: string | undefined, ctx: RowPaint) => inkColor(c, ctx.theme, ctx.theme.accent);

/** `name [color]: rest`: a colour name, `#hex`, `rgb(…)`, `hsl(…)` or CSS name in `[ ]` */
const head = (name: string, line: string) =>
  line.match(new RegExp(`^${name}(?:\\s*\\[\\s*(${COLOR_TOKEN})\\s*\\])?:\\s*(.*)$`));

// ---- bars ---------------------------------------------------------------------

interface BarsRow {
  kind: 'bars';
  values: number[];
  color?: string;
}

const bars: RowKind<BarsRow> = {
  kind: 'bars',
  syntax: 'bars [color]: 3, 5, 4, 8, 6',
  parse(line) {
    const m = head('bars', line);
    return m ? { kind: 'bars', values: nums(m[2]), color: m[1] } : null;
  },
  measure: (r, { fs }) => ({ w: r.values.length * fs * 0.85, h: fs * 3.4 }),
  render(r, box, ctx) {
    const { fs } = ctx;
    const max = Math.max(extent(r.values)[1], 0) || 1;
    const base = box.y + box.h - fs * 0.35;
    const full = box.h - fs * 0.7;
    const color = toneOf(r.color, ctx);
    return r.values
      .map((v, k) => {
        const bh = Math.max(1.5, (Math.max(0, v) / max) * full);
        return `<rect x="${f(box.x + k * fs * 0.85)}" y="${f(base - bh)}" width="${f(fs * 0.55)}" height="${f(bh)}" rx="1.5" fill="${color}"/>`;
      })
      .join('');
  },
};

// ---- spark --------------------------------------------------------------------

interface SparkRow {
  kind: 'spark';
  values: number[];
  color?: string;
}

const spark: RowKind<SparkRow> = {
  kind: 'spark',
  syntax: 'spark [color]: 3, 5, 4, 8, 6',
  parse(line) {
    const m = head('spark', line);
    return m ? { kind: 'spark', values: nums(m[2]), color: m[1] } : null;
  },
  measure: (r, { fs }) => ({ w: Math.max(fs * 8, r.values.length * fs * 0.9), h: fs * 3.2 }),
  render(r, box, ctx) {
    if (!r.values.length) {
      return '';
    }
    // a single value draws a flat line
    const v = r.values.length === 1 ? [r.values[0], r.values[0]] : r.values;
    const { fs } = ctx;
    const [lo, hi] = extent(v);
    // halve before subtracting so -1e308..1e308 does not overflow to Infinity
    const span = hi / 2 - lo / 2;
    const top = box.y + fs * 0.45;
    const bottom = box.y + box.h - fs * 0.45;
    const at = (y: number) => (span ? (y / 2 - lo / 2) / span : 0.5);
    const pts = v.map((y, i) => [box.x + (i / (v.length - 1)) * box.w, bottom - at(y) * (bottom - top)] as const);
    const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${f(x)},${f(y)}`).join('');
    const c = toneOf(r.color, ctx);
    const [lx, ly] = pts[pts.length - 1];
    return (
      `<path d="${line}L${f(box.x + box.w)},${f(bottom)}L${f(box.x)},${f(bottom)}Z" fill="${c}" fill-opacity="0.14"/>` +
      `<path d="${line}" fill="none" stroke="${c}" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round"/>` +
      `<circle cx="${f(lx)}" cy="${f(ly)}" r="2.6" fill="${c}"/>`
    );
  },
};

// ---- progress -----------------------------------------------------------------

interface ProgressRow {
  kind: 'progress';
  ratio: number;
  value: string;
  label: Seg[];
  color?: string;
}

const progress: RowKind<ProgressRow> = {
  kind: 'progress',
  syntax: 'progress [color]: 72% Label',
  parse(line) {
    const m = head('progress', line);
    if (!m) {
      return null;
    }
    const v = m[2].match(/^(\d+(?:\.\d+)?)\s*(%|\/\s*(\d+(?:\.\d+)?))?\s*(.*)$/);
    if (!v) {
      return { kind: 'progress', ratio: 0, value: '', label: parseInline(m[2]), color: m[1] };
    }
    const n = Number(v[1]);
    const ratio = v[3] ? n / (Number(v[3]) || 1) : n / 100;
    const value = v[3] ? `${v[1]}/${v[3]}` : `${v[1]}%`;
    return { kind: 'progress', ratio: Math.max(0, Math.min(1, ratio)), value, label: parseInline(v[4]), color: m[1] };
  },
  measure: (r, { fs, lh, mono, measure }) => ({
    w: segsW(r.label, fs, mono, measure) + fs * 2 + measure(r.value, fs, 600, mono),
    h: lh + fs * 0.7,
  }),
  render(r, box, ctx) {
    const { fs, lh, col, theme } = ctx;
    const cy = box.y + lh * 0.5;
    const ty = box.y + lh + fs * 0.05;
    const th = fs * 0.42;
    const c = toneOf(r.color, ctx);
    return (
      renderSegs(r.label, box.x, cy, fs, col, theme) +
      textEl(box.x + box.w, cy, fs, col.sub, esc(r.value), ' text-anchor="end" font-weight="600"') +
      `<rect x="${f(box.x)}" y="${f(ty)}" width="${f(box.w)}" height="${f(th)}" rx="${f(th / 2)}" fill="${col.stroke}" fill-opacity="0.45"/>` +
      (r.ratio > 0
        ? `<rect x="${f(box.x)}" y="${f(ty)}" width="${f(Math.max(th, box.w * r.ratio))}" height="${f(th)}" rx="${f(th / 2)}" fill="${c}"/>`
        : '')
    );
  },
};

// ---- stat ---------------------------------------------------------------------

interface StatRow {
  kind: 'stat';
  items: { value: Seg[]; label: Seg[] }[];
  color?: string;
  /** item widths, set by measure */
  ws?: number[];
}

const STAT_BIG = 1.75;

const stat: RowKind<StatRow> = {
  kind: 'stat',
  syntax: 'stat [color]: 99.9% uptime | 42ms p95',
  parse(line) {
    const m = head('stat', line);
    if (!m) {
      return null;
    }
    const items = splitBars(m[2])
      .filter(Boolean)
      .map((s) => {
        const [value, label] = splitHead(s);
        return { value: parseInline(value), label: parseInline(label) };
      });
    return { kind: 'stat', items, color: m[1] };
  },
  measure(r, { fs, mono, measure }) {
    const big = fs * STAT_BIG;
    r.ws = r.items.map((it) =>
      Math.max(segsW(it.value, big, mono, measure, 700), segsW(it.label, fs * 0.9, mono, measure)),
    );
    const w = r.ws.reduce((a, b) => a + b, 0);
    return { w: w + fs * 2.4 * Math.max(0, r.items.length - 1), h: big * 1.25 + fs * 1.5 };
  },
  render(r, box, ctx) {
    const { fs, col, theme } = ctx;
    const big = fs * STAT_BIG;
    const n = r.items.length;
    const ws = r.ws ?? r.items.map(() => box.w / n);
    // spread the slack into the gaps so the dividers sit midway between items
    const gap = n > 1 ? (box.w - ws.reduce((a, b) => a + b, 0)) / (n - 1) : 0;
    const out: string[] = [];
    const vc = r.color ? { ...col, text: toneOf(r.color, ctx) } : col;
    let x = box.x;
    r.items.forEach((it, i) => {
      if (i > 0) {
        const dx = x - gap / 2;
        out.push(
          `<path d="M${f(dx)},${f(box.y + fs * 0.3)}V${f(box.y + box.h - fs * 0.3)}" stroke="${col.stroke}" stroke-width="1"/>`,
        );
      }
      out.push(renderSegs(it.value, x, box.y + big * 0.62, big, vc, theme, false, 700));
      out.push(renderSegs(it.label, x, box.y + big * 1.25 + fs * 0.6, fs * 0.9, col, theme, true));
      x += ws[i] + gap;
    });
    return out.join('');
  },
};

export const charts: YuhwaPlugin = {
  name: 'charts',
  rows: [bars, spark, progress, stat],
};
