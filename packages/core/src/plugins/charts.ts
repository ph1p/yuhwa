/**
 * Chart rows for card bodies.
 *
 *   bars: 3, 5, 4, 8, 6           small bar chart
 *   bars [green]: 3, 5, 4, 8, 6   … in a color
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

const nums = (text: string) =>
  text
    .split(/[\s,]+/)
    .map(Number)
    .filter((value) => Number.isFinite(value));

/** smallest and largest value; loops, since spreading 100k+ values overflows the stack */
function extent(values: number[]): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const value of values) {
    if (value < lo) {
      lo = value;
    }
    if (value > hi) {
      hi = value;
    }
  }
  return [lo, hi];
}

const toneOf = (color: string | undefined, ctx: RowPaint) => inkColor(color, ctx.theme, ctx.theme.accent);

/** `name [color]: rest`: a color name, `#hex`, `rgb(…)`, `hsl(…)` or CSS name in `[ ]` */
const head = (name: string, line: string) =>
  line.match(new RegExp(`^${name}(?:\\s*\\[\\s*(${COLOR_TOKEN})\\s*\\])?:\\s*(.*)$`));

interface BarsRow {
  kind: 'bars';
  values: number[];
  color?: string;
}

const bars: RowKind<BarsRow> = {
  kind: 'bars',
  syntax: 'bars [color]: 3, 5, 4, 8, 6',
  parse(line) {
    const match = head('bars', line);
    return match ? { kind: 'bars', values: nums(match[2]), color: match[1] } : null;
  },
  measure: (row, { fs }) => ({ w: row.values.length * fs * 0.85, h: fs * 3.4 }),
  render(row, box, ctx) {
    const { fs } = ctx;
    const max = Math.max(extent(row.values)[1], 0) || 1;
    const base = box.y + box.h - fs * 0.35;
    const full = box.h - fs * 0.7;
    const color = toneOf(row.color, ctx);
    return row.values
      .map((value, i) => {
        const barHeight = Math.max(1.5, (Math.max(0, value) / max) * full);
        return `<rect x="${f(box.x + i * fs * 0.85)}" y="${f(base - barHeight)}" width="${f(fs * 0.55)}" height="${f(barHeight)}" rx="1.5" fill="${color}"/>`;
      })
      .join('');
  },
};

interface SparkRow {
  kind: 'spark';
  values: number[];
  color?: string;
}

const spark: RowKind<SparkRow> = {
  kind: 'spark',
  syntax: 'spark [color]: 3, 5, 4, 8, 6',
  parse(line) {
    const match = head('spark', line);
    return match ? { kind: 'spark', values: nums(match[2]), color: match[1] } : null;
  },
  measure: (row, { fs }) => ({ w: Math.max(fs * 8, row.values.length * fs * 0.9), h: fs * 3.2 }),
  render(row, box, ctx) {
    if (!row.values.length) {
      return '';
    }
    // a single value draws a flat line
    const values = row.values.length === 1 ? [row.values[0], row.values[0]] : row.values;
    const { fs } = ctx;
    const [lo, hi] = extent(values);
    // halve before subtracting so -1e308..1e308 does not overflow to Infinity
    const span = hi / 2 - lo / 2;
    const top = box.y + fs * 0.45;
    const bottom = box.y + box.h - fs * 0.45;
    const at = (y: number) => (span ? (y / 2 - lo / 2) / span : 0.5);
    const points = values.map(
      (y, i) => [box.x + (i / (values.length - 1)) * box.w, bottom - at(y) * (bottom - top)] as const,
    );
    const line = points.map(([x, y], i) => `${i ? 'L' : 'M'}${f(x)},${f(y)}`).join('');
    const color = toneOf(row.color, ctx);
    const [lastX, lastY] = points[points.length - 1];
    return (
      `<path d="${line}L${f(box.x + box.w)},${f(bottom)}L${f(box.x)},${f(bottom)}Z" fill="${color}" fill-opacity="0.14"/>` +
      `<path d="${line}" fill="none" stroke="${color}" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round"/>` +
      `<circle cx="${f(lastX)}" cy="${f(lastY)}" r="2.6" fill="${color}"/>`
    );
  },
};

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
    const match = head('progress', line);
    if (!match) {
      return null;
    }
    const amount = match[2].match(/^(\d+(?:\.\d+)?)\s*(%|\/\s*(\d+(?:\.\d+)?))?\s*(.*)$/);
    if (!amount) {
      return { kind: 'progress', ratio: 0, value: '', label: parseInline(match[2]), color: match[1] };
    }
    const done = Number(amount[1]);
    const ratio = amount[3] ? done / (Number(amount[3]) || 1) : done / 100;
    const value = amount[3] ? `${amount[1]}/${amount[3]}` : `${amount[1]}%`;
    return {
      kind: 'progress',
      ratio: Math.max(0, Math.min(1, ratio)),
      value,
      label: parseInline(amount[4]),
      color: match[1],
    };
  },
  measure: (row, { fs, lh, mono, measure }) => ({
    w: segsW(row.label, fs, mono, measure) + fs * 2 + measure(row.value, fs, 600, mono),
    h: lh + fs * 0.7,
  }),
  render(row, box, ctx) {
    const { fs, lh, col, theme } = ctx;
    const labelY = box.y + lh * 0.5;
    const trackY = box.y + lh + fs * 0.05;
    const trackHeight = fs * 0.42;
    const color = toneOf(row.color, ctx);
    return (
      renderSegs(row.label, box.x, labelY, fs, col, theme) +
      textEl(box.x + box.w, labelY, fs, col.sub, esc(row.value), ' text-anchor="end" font-weight="600"') +
      `<rect x="${f(box.x)}" y="${f(trackY)}" width="${f(box.w)}" height="${f(trackHeight)}" rx="${f(trackHeight / 2)}" fill="${col.stroke}" fill-opacity="0.45"/>` +
      (row.ratio > 0
        ? `<rect x="${f(box.x)}" y="${f(trackY)}" width="${f(Math.max(trackHeight, box.w * row.ratio))}" height="${f(trackHeight)}" rx="${f(trackHeight / 2)}" fill="${color}"/>`
        : '')
    );
  },
};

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
    const match = head('stat', line);
    if (!match) {
      return null;
    }
    const items = splitBars(match[2])
      .filter(Boolean)
      .map((part) => {
        const [value, label] = splitHead(part);
        return { value: parseInline(value), label: parseInline(label) };
      });
    return { kind: 'stat', items, color: match[1] };
  },
  measure(row, { fs, mono, measure }) {
    const big = fs * STAT_BIG;
    row.ws = row.items.map((item) =>
      Math.max(segsW(item.value, big, mono, measure, 700), segsW(item.label, fs * 0.9, mono, measure)),
    );
    const total = row.ws.reduce((sum, width) => sum + width, 0);
    return { w: total + fs * 2.4 * Math.max(0, row.items.length - 1), h: big * 1.25 + fs * 1.5 };
  },
  render(row, box, ctx) {
    const { fs, col, theme } = ctx;
    const big = fs * STAT_BIG;
    const count = row.items.length;
    const widths = row.ws ?? row.items.map(() => box.w / count);
    // spread the slack into the gaps so the dividers sit midway between items
    const gap = count > 1 ? (box.w - widths.reduce((sum, width) => sum + width, 0)) / (count - 1) : 0;
    const out: string[] = [];
    const valueColors = row.color ? { ...col, text: toneOf(row.color, ctx) } : col;
    let x = box.x;
    row.items.forEach((item, i) => {
      if (i > 0) {
        const dividerX = x - gap / 2;
        out.push(
          `<path d="M${f(dividerX)},${f(box.y + fs * 0.3)}V${f(box.y + box.h - fs * 0.3)}" stroke="${col.stroke}" stroke-width="1"/>`,
        );
      }
      out.push(renderSegs(item.value, x, box.y + big * 0.62, big, valueColors, theme, false, 700));
      out.push(renderSegs(item.label, x, box.y + big * 1.25 + fs * 0.6, fs * 0.9, col, theme, true));
      x += widths[i] + gap;
    });
    return out.join('');
  },
};

export const charts: YuhwaPlugin = {
  name: 'charts',
  rows: [bars, spark, progress, stat],
};
