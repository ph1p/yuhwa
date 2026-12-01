/**
 * Charts as a panel:
 *
 *   chart traffic "Traffic by region" [type: donut, unit: %] {
 *     EU: 46
 *     US [green]: 31
 *     APAC: 23
 *   }
 *
 * Types: bar (default, horizontal), column, line, pie, donut. `label [color]:
 * value` per line. Pie and donut slices cycle through tones unless given one.
 *
 * Draggable part (`layout { traffic:size 80 40 }`): the bottom right corner
 * makes the plot wider and taller.
 */
import type { YuhwaPlugin, PanelCtx, PanelKind, Box } from '../plugin.ts';
import {
  perPass,
  recolor,
  esc,
  f,
  inkColor,
  ramp,
  onlyColor,
  parseProps,
  setLineProp,
  splitTrailingProps,
} from '../plugin.ts';

interface Item {
  label: string;
  value: number;
  tone?: string;
}

interface ChartData {
  type: 'bar' | 'column' | 'line' | 'pie' | 'donut';
  items: Item[];
}

const TYPES = ['bar', 'column', 'line', 'pie', 'donut'] as const;
const PALETTE = ['blue', 'purple', 'teal', 'amber', 'pink', 'lime', 'orange', 'cyan', 'indigo', 'red', 'green'];
const ITEM_RE = /^(.+?)(?:\s*\[([^\]]+)\])?\s*:\s*(-?\d+(?:\.\d+)?)\s*%?$/;
const HEAD_RE = /^(\s*.+?)(?:\s*\[([^\]]*)\])?(\s*:.*)$/;
/** larger values would overflow sums and scaling to Infinity */
const MAX_VALUE = 1e300;

/** largest of `init` and every value; a loop, since spreading 100k+ values overflows the stack */
function maxOf(values: Iterable<number>, init: number): number {
  let m = init;
  for (const v of values) {
    if (v > m) {
      m = v;
    }
  }
  return m;
}

function parseChart(body: string[], props: Record<string, string>, warn: (i: number, msg: string) => void): ChartData {
  const t = (props.type ?? 'bar') as ChartData['type'];
  if (!TYPES.includes(t)) {
    warn(-1, `chart: unknown type "${props.type}" (use ${TYPES.join(', ')})`);
  }
  const items: Item[] = [];
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) {
      return;
    }
    const [core, tail] = splitTrailingProps(line, onlyColor);
    const m = core.match(ITEM_RE);
    const value = m ? Number(m[3]) : NaN;
    if (m && !(Math.abs(value) <= MAX_VALUE)) {
      warn(i, `chart: "${m[3].slice(0, 24)}…" is too large a number`);
    } else if (m) {
      items.push({
        label: m[1].trim().replace(/^"(.*)"$/, '$1'),
        tone: tail.color ?? parseProps(m[2]).color,
        value,
      });
    } else {
      warn(i, `chart: cannot read "${line}" (expected "label: number")`);
    }
  });
  return { type: TYPES.includes(t) ? t : 'bar', items };
}

const fmt = (v: number, unit = '') => `${Math.abs(v) < 1e15 ? Math.round(v * 100) / 100 : v}${unit}`;

function colorOf(it: Item, i: number, ctx: PanelCtx, multi: boolean): string {
  if (it.tone) {
    return inkColor(it.tone, ctx.theme, ctx.theme.accent);
  }
  if (!multi) {
    return ctx.theme.accent;
  }
  return ramp(PALETTE[i % PALETTE.length], ctx.theme.dark ? 400 : 500)!;
}

const geometry = perPass(function geometry(c: ChartData, ctx: PanelCtx) {
  const { theme, measure, props } = ctx;
  const fs = ctx.fs * 0.88;
  const unit = props.unit ?? '';
  const lw = maxOf(
    c.items.map((it) => measure(it.label, fs, 400, theme.mono)),
    0,
  );
  const vw = maxOf(
    c.items.map((it) => measure(fmt(it.value, unit), fs, 600, theme.mono)),
    0,
  );
  const total = c.items.reduce((a, it) => a + Math.max(0, it.value), 0);
  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const n = Math.max(1, c.items.length);
  const r = Math.max(ctx.fs * 2, ctx.fs * 5.2 + (size.x + size.y) / 4);
  // a % unit already is the share, so skip the extra percent column
  const pctW = unit === '%' ? -10 : measure('100%', fs, 400, theme.mono);
  switch (c.type) {
    case 'pie':
    case 'donut':
      return {
        fs,
        unit,
        lw,
        vw,
        total,
        r,
        colW: 0,
        plotH: 0,
        w: r * 2 + 28 + fs * 1.6 + lw + 14 + vw + 10 + pctW,
        h: Math.max(r * 2, c.items.length * fs * 1.75),
      };
    case 'bar': {
      const barMax = Math.max(ctx.fs * 3, ctx.fs * 14 + size.x);
      const pitch = Math.max(fs * 1.4, fs * 2 + size.y / n);
      return {
        fs,
        unit,
        lw,
        vw,
        total,
        r,
        colW: 0,
        plotH: 0,
        barMax,
        pitch,
        w: lw + 12 + barMax + 10 + vw,
        // the last bar's centre sits at (n-1)*pitch + 0.7fs; keep 0.7fs below it too
        h: (c.items.length - 1) * pitch + fs * 1.4,
      };
    }
    default: {
      const colW = Math.max(fs * 2.5, Math.max(fs * 3, lw + 12, vw + 12) + size.x / n);
      const plotH = Math.max(ctx.fs * 3, ctx.fs * 9 + size.y);
      return { fs, unit, lw, vw, total, r, colW, plotH, w: colW * c.items.length, h: plotH + fs * 3.2 };
    }
  }
});

function arc(cx: number, cy: number, r: number, a0: number, a1: number, ir: number): string {
  const p = (r: number, a: number) => `${f(cx + r * Math.sin(a))},${f(cy - r * Math.cos(a))}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  if (a1 - a0 >= Math.PI * 2 - 1e-6) {
    // full circle: two halves
    const mid = a0 + Math.PI;
    return arc(cx, cy, r, a0, mid, ir) + arc(cx, cy, r, mid, a1, ir);
  }
  return ir
    ? `M${p(r, a0)}A${f(r)},${f(r)} 0 ${large} 1 ${p(r, a1)}L${p(ir, a1)}A${f(ir)},${f(ir)} 0 ${large} 0 ${p(ir, a0)}Z`
    : `M${f(cx)},${f(cy)}L${p(r, a0)}A${f(r)},${f(r)} 0 ${large} 1 ${p(r, a1)}Z`;
}

function renderChart(c: ChartData, box: Box, ctx: PanelCtx): string {
  if (!c.items.length) {
    return '';
  }
  const T = ctx.theme;
  const g = geometry(c, ctx);
  const { fs, unit } = g;
  const out: string[] = [];
  const label = (x: number, y: number, s: string, anchor = 'start', fill = T.node.text, weight = 400, size = fs) =>
    `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" text-anchor="${anchor}" font-size="${f(size)}"${weight !== 400 ? ` font-weight="${weight}"` : ''} fill="${fill}">${esc(s)}</text>`;
  const max =
    maxOf(
      c.items.map((it) => it.value),
      0,
    ) || 1;

  if (c.type === 'pie' || c.type === 'donut') {
    const cx = box.x + g.r;
    const cy = box.y + g.h / 2;
    const ir = c.type === 'donut' ? g.r * 0.6 : 0;
    const bg = T.background === 'none' ? T.node.fill : T.background;
    let a = 0;
    c.items.forEach((it, i) => {
      const v = Math.max(0, it.value);
      if (!v || !g.total) {
        return;
      }
      const a1 = a + (v / g.total) * Math.PI * 2;
      out.push(
        `<path d="${arc(cx, cy, g.r, a, a1, ir)}" fill="${colorOf(it, i, ctx, true)}" stroke="${bg}" stroke-width="2" stroke-linejoin="round"/>`,
      );
      a = a1;
    });
    if (ir) {
      out.push(label(cx, cy - fs * 0.45, fmt(g.total, unit), 'middle', T.node.text, 700, fs * 1.35));
      out.push(label(cx, cy + fs * 0.85, 'total', 'middle', T.node.sub, 400, fs * 0.85));
    }
    const lx = box.x + g.r * 2 + 28;
    const rows = c.items.length * fs * 1.75;
    let y = box.y + (g.h - rows) / 2 + fs * 0.875;
    c.items.forEach((it, i) => {
      out.push(
        `<rect x="${f(lx)}" y="${f(y - fs * 0.45)}" width="${f(fs * 0.9)}" height="${f(fs * 0.9)}" rx="2.5" fill="${colorOf(it, i, ctx, true)}"/>`,
      );
      out.push(label(lx + fs * 1.6, y, it.label));
      out.push(label(lx + fs * 1.6 + g.lw + 14 + g.vw, y, fmt(it.value, unit), 'end', T.node.text, 600));
      if (g.total && unit !== '%') {
        out.push(label(box.x + box.w, y, `${Math.round((Math.max(0, it.value) / g.total) * 100)}%`, 'end', T.node.sub));
      }
      y += fs * 1.75;
    });
    return out.join('');
  }

  if (c.type === 'bar') {
    const bx = box.x + g.lw + 12;
    const { barMax, pitch } = g as { barMax: number; pitch: number };
    c.items.forEach((it, i) => {
      const cy = box.y + i * pitch + fs * 0.7;
      const len = Math.max(2, (Math.max(0, it.value) / max) * barMax);
      out.push(label(bx - 12, cy, it.label, 'end', T.node.sub));
      out.push(
        `<rect x="${f(bx)}" y="${f(cy - fs * 0.55)}" width="${f(barMax)}" height="${f(fs * 1.1)}" rx="3" fill="${T.group.fill}"/>`,
      );
      out.push(
        `<rect x="${f(bx)}" y="${f(cy - fs * 0.55)}" width="${f(len)}" height="${f(fs * 1.1)}" rx="3" fill="${colorOf(it, i, ctx, false)}"/>`,
      );
      out.push(label(bx + barMax + 10, cy, fmt(it.value, unit), 'start', T.node.text, 600));
    });
    return out.join('');
  }

  // column and line share the x axis
  const base = box.y + fs * 1.6 + g.plotH;
  const xAt = (i: number) => box.x + g.colW * (i + 0.5);
  const yAt = (v: number) => base - (Math.max(0, v) / max) * g.plotH;
  for (let k = 1; k <= 3; k++) {
    const y = base - (g.plotH * k) / 4;
    out.push(
      `<path d="M${f(box.x)},${f(y)}H${f(box.x + box.w)}" stroke="${T.group.stroke}" stroke-width="1" stroke-dasharray="2 4" opacity="0.8"/>`,
    );
  }
  if (c.type === 'column') {
    const bw = Math.min(g.colW * 0.62, fs * 3.2);
    c.items.forEach((it, i) => {
      const y = yAt(it.value);
      out.push(
        `<rect x="${f(xAt(i) - bw / 2)}" y="${f(y)}" width="${f(bw)}" height="${f(Math.max(2, base - y))}" rx="3" fill="${colorOf(it, i, ctx, false)}"/>`,
      );
      out.push(label(xAt(i), y - fs * 0.8, fmt(it.value, unit), 'middle', T.node.text, 600));
    });
  } else {
    const pts = c.items.map((it, i) => `${f(xAt(i))},${f(yAt(it.value))}`);
    out.push(
      `<path d="M${f(xAt(0))},${f(base)}L${pts.join('L')}L${f(xAt(c.items.length - 1))},${f(base)}Z" fill="${T.accent}" opacity="0.12"/>`,
    );
    out.push(
      `<path d="M${pts.join('L')}" fill="none" stroke="${T.accent}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`,
    );
    c.items.forEach((it, i) => {
      const color = colorOf(it, i, ctx, false);
      out.push(
        `<circle cx="${f(xAt(i))}" cy="${f(yAt(it.value))}" r="${f(fs * 0.32)}" fill="${T.background === 'none' ? T.node.fill : T.background}" stroke="${color}" stroke-width="2"/>`,
      );
      out.push(label(xAt(i), yAt(it.value) - fs * 0.95, fmt(it.value, unit), 'middle', T.node.text, 600));
    });
  }
  out.push(`<path d="M${f(box.x)},${f(base)}H${f(box.x + box.w)}" stroke="${T.node.stroke}" stroke-width="1"/>`);
  c.items.forEach((it, i) => out.push(label(xAt(i), base + fs * 1.1, it.label, 'middle', T.node.sub)));
  return out.join('');
}

export const chartKind: PanelKind<ChartData> = {
  name: 'chart',
  guide: '`label [color]: number` per line; `unit` is appended to values.',
  layoutParts: '`size DX DY` grows the plot',
  syntax: 'chart id "Title" [type: bar|column|line|pie|donut, unit: %] { label: 42 }',
  parse: parseChart,
  measure(c, ctx) {
    if (!c.items.length) {
      return { w: 0, h: 0 };
    }
    const g = geometry(c, ctx);
    return { w: g.w, h: g.h };
  },
  render: renderChart,
  options: { type: [...TYPES], unit: 'text' },
  parts: (c) => c.items.map((it, i) => ({ id: `i${i + 1}`, label: it.label, kind: 'item', tone: it.tone })),
  editPart: recolor((body, id, tone) => {
    const n = Number(id.slice(1)) - 1;
    const at = body.flatMap((raw, i) => {
      const line = raw.trim();
      return !/^(\/\/|#)/.test(line) && ITEM_RE.test(splitTrailingProps(line, onlyColor)[0]) ? [i] : [];
    });
    const i = at[n];
    if (!/^i\d+$/.test(id) || i === undefined) {
      return null;
    }
    const out = [...body];
    out[i] = setLineProp(body[i], HEAD_RE, 'color', tone, onlyColor);
    return out;
  }),
  handles(c, box, ctx) {
    if (!c.items.length) {
      return [];
    }
    const g = geometry(c, ctx);
    return [{ part: 'size', x: box.x + g.w, y: box.y + g.h, title: 'resize chart' }];
  },
};

export const chart: YuhwaPlugin = {
  name: 'chart',
  panels: [chartKind],
};
