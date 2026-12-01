/**
 * Quadrant charts as a panel:
 *
 *   quadrant prio "Priorities" {
 *     x-axis Low effort -> High effort
 *     y-axis Low value -> High value
 *     q1: Quick wins
 *     q2: Big bets
 *     q3: Fill-ins
 *     q4: Money pit
 *     Search [green]: 0.25, 0.8
 *     Billing: 0.7, 0.65
 *   }
 *
 * `q1` is top right, `q2` top left, `q3` bottom left, `q4` bottom right, as in
 * Mermaid; `q1 [teal]: …` colours a quadrant. A point is `Name [color]?: x, y`
 * with values from 0 to 1, or 0 to 100 when any value is above 1. Point labels
 * move aside so they never overlap each other or the points.
 *
 * Draggable parts (`layout { prio:search 12 -8 }`): a point, by its name in
 * lower case with `-` for spaces when that is unique, else `p<n>`, moves by
 * that many px; `size DX DY` makes the plot larger.
 */
import type { YuhwaPlugin, PanelCtx, PanelKind, Box, PanelHandle, Props } from '../plugin.ts';
import {
  perPass,
  recolor,
  esc,
  f,
  inkColor,
  nodeInk,
  parseInline,
  segsW,
  tspans,
  onlyColor,
  parseProps,
  setLineProp,
  splitTrailingProps,
  ramp,
} from '../plugin.ts';

interface Point {
  name: string;
  id: string;
  x: number;
  y: number;
  tone?: string;
  line: number;
}

interface Quadrant {
  x: [string, string];
  y: [string, string];
  q: { text: string; tone?: string }[];
  points: Point[];
  scale: number;
}

const AXIS_RE = /^([xy])-axis\s*:?\s*(.*)$/i;
const Q_RE = /^q([1-4])(?:\s*\[([^\]]*)\])?\s*:\s*(.*)$/i;
const POINT_RE = /^(.+?)(?:\s*\[([^\]]*)\])?\s*:\s*(-?\d*\.?\d+)\s*%?\s*,\s*(-?\d*\.?\d+)\s*%?$/;
const HEAD_RE = /^(\s*(?:q[1-4]|.+?))(?:\s*\[([^\]]*)\])?(\s*:.*)$/i;
const Q_TONES = ['teal', 'blue', 'slate', 'amber'];

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[*~`{}[\]]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

function parseQuadrant(body: string[], _props: Props, warn: (i: number, msg: string) => void): Quadrant {
  const out: Quadrant = {
    x: ['', ''],
    y: ['', ''],
    q: [{ text: '' }, { text: '' }, { text: '' }, { text: '' }],
    points: [],
    scale: 1,
  };
  const raw: { name: string; x: number; y: number; tone?: string; line: number }[] = [];
  body.forEach((line0, i) => {
    const line = line0.trim();
    if (!line) {
      return;
    }
    const ax = line.match(AXIS_RE);
    if (ax) {
      const [lo, hi = ''] = ax[2].split(/\s*-+>\s*/);
      out[ax[1].toLowerCase() as 'x' | 'y'] = [lo.trim(), hi.trim()];
      return;
    }
    const [core, tail] = splitTrailingProps(line, onlyColor);
    const q = core.match(Q_RE);
    if (q) {
      out.q[+q[1] - 1] = { text: q[3].trim(), tone: tail.color ?? parseProps(q[2]).color };
      return;
    }
    const m = core.match(POINT_RE);
    if (!m) {
      return warn(i, `quadrant: cannot read "${line}" (expected "Name: x, y", "q1: label" or "x-axis low -> high")`);
    }
    raw.push({
      name: m[1].trim().replace(/^"(.*)"$/, '$1'),
      tone: tail.color ?? parseProps(m[2]).color,
      x: +m[3],
      y: +m[4],
      line: i,
    });
  });
  const scale = raw.some((p) => p.x > 1 || p.y > 1) ? 100 : 1;
  out.scale = scale;
  const seen = new Set<string>();
  raw.forEach((p, k) => {
    let x = p.x / scale;
    let y = p.y / scale;
    if (x < 0 || x > 1 || y < 0 || y > 1) {
      warn(p.line, `quadrant: "${p.name}" is outside the chart (values go from 0 to ${scale})`);
      x = Math.min(1, Math.max(0, x));
      y = Math.min(1, Math.max(0, y));
    }
    let id = slug(p.name);
    if (!id || seen.has(id) || /^(p\d+|size)$/.test(id)) {
      id = `p${k + 1}`;
    }
    seen.add(id);
    out.points.push({ name: p.name, id, x, y, tone: p.tone, line: p.line });
  });
  return out;
}

/** replace just the numeric tokens, keeping labels, colour, spacing and percent signs */
function movePoint(body: string[], q: Quadrant, point: Point, x: number, y: number): string[] | null {
  const out = [...body];
  const round = (v: number) => Number(v.toFixed(5));
  // when the last value above 1 disappears, the parser reads the whole panel on a 0–1 scale
  const normalize =
    q.scale === 100 &&
    round(x * 100) <= 1 &&
    round(y * 100) <= 1 &&
    q.points.every((p) => p === point || (p.x <= 0.01 && p.y <= 0.01));
  for (const p of q.points) {
    if (p !== point && !normalize) {
      continue;
    }
    const line = body[p.line];
    const [core] = splitTrailingProps(line, onlyColor);
    const match = new RegExp(POINT_RE, 'd').exec(core.trimEnd());
    if (!match?.indices?.[3] || !match.indices[4]) {
      return null;
    }
    const [a, b] = match.indices[3];
    const [c, d] = match.indices[4];
    const scale = normalize ? 1 : q.scale;
    const nx = round((p === point ? x : p.x) * scale);
    const ny = round((p === point ? y : p.y) * scale);
    out[p.line] = line.slice(0, a) + nx + line.slice(b, c) + ny + line.slice(d);
  }
  return out;
}

const geometry = perPass(function geometry(q: Quadrant, ctx: PanelCtx) {
  const { theme, measure } = ctx;
  const fs = ctx.fs * 0.88;
  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const S = Math.max(fs * 12, fs * 24 + (size.x + size.y) / 2);
  const left = q.y[0] || q.y[1] ? fs * 2 : 0;
  const bottom = q.x[0] || q.x[1] ? fs * 2 : 0;
  const r = fs * 0.38;
  const lfs = fs * 0.9;
  // points in plot coordinates, then labels placed greedily around them
  const pts = q.points.map((p) => {
    const o = ctx.offsets[p.id] ?? { x: 0, y: 0 };
    return {
      x: Math.min(S, Math.max(0, p.x * S + o.x)),
      y: Math.min(S, Math.max(0, (1 - p.y) * S + o.y)),
    };
  });
  type Rect = { x: number; y: number; w: number; h: number };
  const taken: Rect[] = [];
  // a grid over `taken`: each rect sits in the cell of its top left corner, and
  // a query widens by the largest rect, so it checks each nearby rect once
  const cell = fs * 2;
  const grid = new Map<number, Rect[]>();
  let maxW = 0;
  let maxH = 0;
  const take = (a: Rect) => {
    taken.push(a);
    maxW = Math.max(maxW, a.w);
    maxH = Math.max(maxH, a.h);
    const key = Math.floor(a.x / cell) * 0x100000 + Math.floor(a.y / cell);
    const list = grid.get(key);
    if (list) {
      list.push(a);
    } else {
      grid.set(key, [a]);
    }
  };
  for (const p of pts) {
    take({ x: p.x - r, y: p.y - r, w: r * 2, h: r * 2 });
  }
  // the quadrant titles sit at the top of each quadrant
  q.q.forEach((t, k) => {
    if (!t.text) {
      return;
    }
    const w = segsW(parseInline(t.text), fs, theme.mono, measure, 700);
    const cx = k === 0 || k === 3 ? S * 0.75 : S * 0.25;
    const cy = k < 2 ? fs * 1.1 : S / 2 + fs * 1.1;
    take({ x: cx - w / 2, y: cy - fs * 0.6, w, h: fs * 1.2 });
  });
  /** overlap of `c` with everything taken; stops once it reaches `limit` */
  const covered = (c: Rect, limit: number) => {
    let sum = 0;
    const x1 = Math.floor((c.x + c.w) / cell);
    const y0 = Math.floor((c.y - maxH) / cell);
    const y1 = Math.floor((c.y + c.h) / cell);
    for (let cx = Math.floor((c.x - maxW) / cell); cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const list = grid.get(cx * 0x100000 + cy);
        if (!list) {
          continue;
        }
        for (const t of list) {
          const ow = Math.min(c.x + c.w, t.x + t.w) - Math.max(c.x, t.x);
          if (ow <= 0) {
            continue;
          }
          const oh = Math.min(c.y + c.h, t.y + t.h) - Math.max(c.y, t.y);
          if (oh <= 0) {
            continue;
          }
          sum += ow * oh;
          if (sum >= limit) {
            return sum;
          }
        }
      }
    }
    return sum;
  };
  const g = r + 4;
  const labels: Rect[] = q.points.map(() => ({ x: 0, y: 0, w: 0, h: 0 }));
  const order = q.points.map((_, i) => i).sort((a, b) => pts[a].x - pts[b].x || pts[a].y - pts[b].y);
  for (const i of order) {
    const p = pts[i];
    const w = segsW(parseInline(q.points[i].name), lfs, theme.mono, measure);
    const h = lfs * 1.2;
    const cands: Rect[] = [
      { x: p.x + g, y: p.y - h / 2, w, h },
      { x: p.x - g - w, y: p.y - h / 2, w, h },
      { x: p.x - w / 2, y: p.y - g - h, w, h },
      { x: p.x - w / 2, y: p.y + g, w, h },
      { x: p.x + g * 0.7, y: p.y - g * 0.7 - h, w, h },
      { x: p.x + g * 0.7, y: p.y + g * 0.7, w, h },
      { x: p.x - g * 0.7 - w, y: p.y - g * 0.7 - h, w, h },
      { x: p.x - g * 0.7 - w, y: p.y + g * 0.7, w, h },
    ];
    let best = cands[0];
    let bestScore = Infinity;
    for (const c of cands) {
      const out = Math.max(0, -c.x) + Math.max(0, c.x + c.w - S) + Math.max(0, -c.y) + Math.max(0, c.y + c.h - S);
      // a candidate is taken only when it beats the best by 0.01; stop counting once it cannot
      const limit = bestScore - 0.01 - out * h * 4;
      if (limit <= 0) {
        continue;
      }
      const score = covered(c, limit) + out * h * 4;
      if (score < bestScore - 0.01) {
        [best, bestScore] = [c, score];
      }
    }
    labels[i] = best;
    take(best);
  }
  return { fs, lfs, S, left, bottom, r, pts, labels, w: left + S, h: S + bottom };
});

function renderQuadrant(q: Quadrant, box: Box, ctx: PanelCtx): string {
  const T = ctx.theme;
  const G = geometry(q, ctx);
  const { fs, S } = G;
  const px = box.x + G.left;
  const py = box.y;
  const out: string[] = [];
  const ink = nodeInk(T);
  const half = S / 2;
  // quadrants: q1 top right, q2 top left, q3 bottom left, q4 bottom right
  const at = [
    [half, 0],
    [0, 0],
    [0, half],
    [half, half],
  ];
  q.q.forEach((t, k) => {
    const tone = t.tone ?? Q_TONES[k];
    const tc = T.tone(tone);
    const fill = tc?.fill ?? ramp(tone, T.dark ? 900 : 50) ?? T.node.fill;
    out.push(
      `<rect x="${f(px + at[k][0])}" y="${f(py + at[k][1])}" width="${f(half)}" height="${f(half)}" fill="${fill}"/>`,
    );
  });
  q.q.forEach((t, k) => {
    if (!t.text) {
      return;
    }
    const tone = t.tone ?? Q_TONES[k];
    const c = inkColor(tone, T, T.node.sub);
    out.push(
      `<text x="${f(px + at[k][0] + half / 2)}" y="${f(py + at[k][1] + fs * 1.1)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs)}" font-weight="700" xml:space="preserve">${tspans(parseInline(t.text), { ...ink, text: c }, T)}</text>`,
    );
  });
  out.push(
    `<rect x="${f(px)}" y="${f(py)}" width="${f(S)}" height="${f(S)}" fill="none" stroke="${T.group.stroke}" stroke-width="1.5"/>`,
    `<path d="M${f(px + half)},${f(py)}V${f(py + S)}M${f(px)},${f(py + half)}H${f(px + S)}" stroke="${T.group.stroke}" stroke-width="1"/>`,
  );
  const axisText = (x: number, y: number, s: string, rotate: boolean) =>
    s
      ? `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 0.85)}" fill="${T.node.sub}"${rotate ? ` transform="rotate(-90 ${f(x)} ${f(y)})"` : ''}>${esc(s)}</text>`
      : '';
  const ax = py + S + G.bottom / 2;
  out.push(axisText(px + half / 2, ax, q.x[0], false), axisText(px + half * 1.5, ax, q.x[1], false));
  const ay = box.x + G.left / 2;
  out.push(axisText(ay, py + half * 1.5, q.y[0], true), axisText(ay, py + half / 2, q.y[1], true));
  q.points.forEach((p, i) => {
    const c = inkColor(p.tone, T, T.accent);
    const { x, y } = G.pts[i];
    const l = G.labels[i];
    out.push(
      `<circle cx="${f(px + x)}" cy="${f(py + y)}" r="${f(G.r)}" fill="${c}" stroke="${T.background === 'none' ? T.node.fill : T.background}" stroke-width="1.5"/>`,
      `<text x="${f(px + l.x)}" y="${f(py + l.y + l.h / 2)}" dominant-baseline="central" font-size="${f(G.lfs)}" xml:space="preserve">${tspans(parseInline(p.name), ink, T)}</text>`,
    );
  });
  return out.join('');
}

export const quadrantKind: PanelKind<Quadrant> = {
  name: 'quadrant',
  guide:
    '`x-axis Low -> High`, `y-axis Low -> High`, `q1..q4 [color]: label` (q1 top right, counter-clockwise), points `Name [color]: x, y` from 0 to 1.',
  layoutParts:
    'a point by its name (lower case, `-` for spaces), else `p<n>`, moves by `DX DY`; `size DX DY` grows the plot',
  syntax: 'quadrant id "Title" { x-axis Low -> High; q1: Quick wins; Search: 0.3, 0.8 }',
  parse: parseQuadrant,
  measure(q, ctx) {
    const G = geometry(q, ctx);
    return { w: G.w, h: G.h };
  },
  render: renderQuadrant,
  parts: (q) => [
    ...q.q.map((t, k) => ({ id: `q${k + 1}`, label: t.text || `q${k + 1}`, kind: 'quadrant', tone: t.tone })),
    ...q.points.map((p) => ({ id: p.id, label: p.name, kind: 'point', tone: p.tone })),
  ],
  editPart: recolor((body, id, tone, q) => {
    let i: number | undefined;
    const qm = id.match(/^q([1-4])$/);
    if (qm) {
      i = body.findIndex((l) => Q_RE.test(l.trim()) && l.trim()[1] === qm[1]);
      if (i < 0) {
        // no line for that quadrant yet: add one
        const s = tone ? ` [${tone}]` : '';
        return [...body, `q${qm[1]}${s}:`];
      }
    } else {
      i = q.points.find((p) => p.id === id)?.line;
    }
    if (i === undefined) {
      return null;
    }
    const out = [...body];
    out[i] = setLineProp(body[i], HEAD_RE, 'color', tone, onlyColor);
    return out;
  }),
  handles(q, box, ctx) {
    const G = geometry(q, ctx);
    const px = box.x + G.left;
    return [
      ...q.points.map((p, i): PanelHandle => ({
        part: p.id,
        x: px + G.pts[i].x,
        y: box.y + G.pts[i].y,
        title: `move ${p.name}`,
        editPosition: (body, offset) =>
          movePoint(
            body,
            q,
            p,
            Math.min(1, Math.max(0, p.x + offset.x / G.S)),
            Math.min(1, Math.max(0, p.y - offset.y / G.S)),
          ),
      })),
      { part: 'size', x: px + G.S, y: box.y + G.S, title: 'resize' },
    ];
  },
};

export const quadrant: YuhwaPlugin = {
  name: 'quadrant',
  panels: [quadrantKind],
};
