/**
 * Text output: a diagram as box-drawing characters (`--format text`) or as
 * plain ASCII (`--format ascii`), for terminals, code comments, commit
 * messages and anywhere an image does not fit.
 *
 * Nodes and groups keep the positions the layout gave them, scaled down to a
 * character grid just far enough that every label fits. Edges are redrawn as
 * elbows between the sides the router picked. Panels draw themselves through
 * `PanelKind.text`; a kind without it is named in a one-line placeholder.
 */
import { PANELS } from './registry.ts';
import { SHAPE_KINDS } from './extend.ts';
import { parseInline, plain } from './inline.ts';
import type { Diagram, Layout, LaidEdge, Point, Side } from './types.ts';

export interface TextOptions {
  /** only ASCII characters: `+ - | > v`; default false (box drawing) */
  ascii?: boolean;
}

// connection bits of a cell
export const N = 1;
export const E = 2;
export const S = 4;
export const W = 8;

/** the characters text output draws with; panels with a `text` form reuse them */
export interface Glyphs {
  /** junctions by connection bits */
  join: Record<number, string>;
  /** straight dashed and thick lines */
  dashH: string;
  dashV: string;
  thickH: string;
  thickV: string;
  /** arrow heads by the side of the node they point into */
  head: Record<Side, string>;
  /** box corners: top-left, top-right, bottom-left, bottom-right */
  square: string;
  round: string;
  diamond: string;
  h: string;
  v: string;
}

export const UNICODE: Glyphs = {
  join: {
    [N]: '│',
    [S]: '│',
    [N | S]: '│',
    [E]: '─',
    [W]: '─',
    [E | W]: '─',
    [E | S]: '╭',
    [W | S]: '╮',
    [N | E]: '╰',
    [N | W]: '╯',
    [N | E | S]: '├',
    [N | S | W]: '┤',
    [E | S | W]: '┬',
    [N | E | W]: '┴',
    [N | E | S | W]: '┼',
  },
  dashH: '╌',
  dashV: '╎',
  thickH: '━',
  thickV: '┃',
  head: { top: '▼', bottom: '▲', left: '▶', right: '◀' },
  square: '┌┐└┘',
  round: '╭╮╰╯',
  diamond: '╱╲╲╱',
  h: '─',
  v: '│',
};

export const ASCII: Glyphs = {
  join: {
    [N]: '|',
    [S]: '|',
    [N | S]: '|',
    [E]: '-',
    [W]: '-',
    [E | W]: '-',
  },
  dashH: '.',
  dashV: ':',
  thickH: '=',
  thickV: '#',
  head: { top: 'v', bottom: '^', left: '>', right: '<' },
  square: '++++',
  round: '++++',
  diamond: '/\\\\/',
  h: '-',
  v: '|',
};

/** the text of a label without inline markup */
export const text = (s: string): string => plain(parseInline(s));

class Grid {
  readonly w: number;
  readonly h: number;
  rows: string[][];
  bits: number[][];
  /** cells that hold text, at `y * w + x`: their rows are never squeezed out */
  fixed: Uint8Array;
  /** columns that hold text on any row, even one outside the grid */
  fixedCol: Uint8Array;
  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.rows = Array.from({ length: h }, () => Array<string>(w).fill(' '));
    this.bits = Array.from({ length: h }, () => Array<number>(w).fill(0));
    this.fixed = new Uint8Array(w * h);
    this.fixedCol = new Uint8Array(w);
  }
  inside(x: number, y: number): boolean {
    return y >= 0 && y < this.h && x >= 0 && x < this.w;
  }
  set(x: number, y: number, ch: string): void {
    if (this.inside(x, y)) {
      this.rows[y][x] = ch;
    }
  }
  put(x: number, y: number, s: string): void {
    [...s].forEach((ch, i) => {
      const cx = x + i;
      this.set(cx, y, ch);
      if (cx >= 0 && cx < this.w) {
        this.fixedCol[cx] = 1;
        if (this.inside(cx, y)) {
          this.fixed[y * this.w + cx] = 1;
        }
      }
    });
  }
  /** whether `n` cells from `x` on row `y` are blank and inside the grid */
  free(x: number, y: number, n: number): boolean {
    if (!this.inside(x, y) || !this.inside(x + n - 1, y)) {
      return false;
    }
    for (let i = x; i < x + n; i++) {
      if (this.rows[y][i] !== ' ') {
        return false;
      }
    }
    return true;
  }
  /** joins two neighbouring cells with a line */
  link(a: Point, b: Point): void {
    const d = b.x > a.x ? E : b.x < a.x ? W : b.y > a.y ? S : N;
    const back = d === E ? W : d === W ? E : d === S ? N : S;
    if (this.inside(a.x, a.y)) {
      this.bits[a.y][a.x] |= d;
    }
    if (this.inside(b.x, b.y)) {
      this.bits[b.y][b.x] |= back;
    }
  }
  /**
   * Drops repeats of rows that only carry vertical lines through, and of
   * columns that only carry horizontal lines through (keeping two, so arrows
   * stay readable): the scale that fits the widest label leaves the rest of
   * the diagram airy.
   */
  squeeze(): void {
    const passV = (ch: string) => ' │╎┃|:#'.includes(ch);
    const passH = (ch: string) => ' ─╌━-.='.includes(ch);
    const keepRows: number[] = [];
    for (let y = 0; y < this.h; y++) {
      const prev = keepRows[keepRows.length - 1];
      const same =
        prev !== undefined &&
        this.rows[y].every((ch, x) => ch === this.rows[prev][x] && passV(ch) && !this.fixed[y * this.w + x]);
      if (!same) {
        keepRows.push(y);
      }
    }
    let rows = keepRows.map((y) => this.rows[y]);
    const keepCols: number[] = [];
    for (let x = 0; x < this.w; x++) {
      const [a, b] = keepCols.slice(-2);
      const same = (c: number | undefined) =>
        c !== undefined && !this.fixedCol[x] && rows.every((r) => r[x] === r[c] && passH(r[x]));
      if (!(same(a) && same(b) && b === x - 1 && a === x - 2)) {
        keepCols.push(x);
      }
    }
    rows = rows.map((r) => keepCols.map((x) => r[x]));
    this.rows = rows;
  }
  toString(): string {
    const lines = this.rows.map((r) => r.join('').replace(/\s+$/, ''));
    while (lines.length && !lines[0]) {
      lines.shift();
    }
    while (lines.length && !lines[lines.length - 1]) {
      lines.pop();
    }
    return lines.join('\n');
  }
}

interface Cells {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Draws a laid-out diagram as text. */
export function drawText(d: Diagram, L: Layout, opts: TextOptions = {}): string {
  const g = opts.ascii ? ASCII : UNICODE;
  const out: string[] = [];
  if (d.settings.title) {
    out.push(text(d.settings.title), '');
  }
  const graph = drawGraph(d, L, g);
  if (graph) {
    out.push(graph, '');
  }
  for (const p of L.panels) {
    const kind = PANELS.get(p.decl.kind);
    if (p.decl.label) {
      out.push(text(p.decl.label));
    }
    const lines = !p.decl.failed && kind?.text ? kind.text(p.decl.data, { ascii: !!opts.ascii }) : null;
    out.push(...(lines ?? [`[${p.decl.kind} ${p.decl.id}: no text form]`]), '');
  }
  while (out.length && !out[out.length - 1]) {
    out.pop();
  }
  return out.join('\n') + '\n';
}

function drawGraph(d: Diagram, L: Layout, g: Glyphs): string {
  if (!L.nodes.size) {
    return '';
  }
  // pixels per column and per row: as many as possible while every label still fits
  let sx = 9;
  let sy = 20;
  // each node's text lines and the columns they need
  const texts = new Map<string, { lines: string[]; cols: number }>();
  for (const n of L.nodes.values()) {
    const b = L.blocks.get(n.id);
    const lines = [...(b?.lines ?? [n.decl.label]), ...(b?.sub ?? [])].map(text);
    const cols = Math.max(...lines.map((l) => [...l].length), 1) + 4;
    texts.set(n.id, { lines, cols });
    sx = Math.min(sx, n.w / cols);
    sy = Math.min(sy, n.h / (lines.length + 2));
  }
  // a mostly horizontal edge keeps room for its label beside the line
  for (const e of L.edges) {
    const dx = Math.abs(e.end.x - e.start.x);
    if (e.label && dx > Math.abs(e.end.y - e.start.y)) {
      sx = Math.min(sx, dx / ([...text(e.label.text)].length + 8));
    }
  }
  sx = Math.max(sx, 2.5);
  sy = Math.max(sy, 5);
  // the region nodes, groups and edges occupy, without the title and panels
  let bx = Infinity;
  let by = Infinity;
  for (const p of [...L.nodes.values(), ...L.groups, ...L.edges.flatMap((e) => e.samples)]) {
    bx = Math.min(bx, p.x);
    by = Math.min(by, p.y);
  }
  const col = (x: number) => Math.round((x - bx) / sx);
  const row = (y: number) => Math.round((y - by) / sy);

  // edge ends per node side: each gets its own cell on that side
  const ends = new Map<string, { e: LaidEdge; at: 0 | 1; other: Point }[]>();
  for (const e of L.edges) {
    for (const at of [0, 1] as const) {
      const key = `${at ? e.decl.to : e.decl.from}|${e.sides[at]}`;
      const list = ends.get(key) ?? [];
      list.push({ e, at, other: at ? e.start : e.end });
      ends.set(key, list);
    }
  }
  const nodeCells = new Map<string, Cells>();
  let w = 1;
  let h = 1;
  for (const n of L.nodes.values()) {
    const { lines, cols } = texts.get(n.id)!;
    // as tall as its text, centred where the layout put it
    // taller when more edges leave one side than it has text rows
    const rows = Math.max(lines.length, ends.get(`${n.id}|left`)?.length ?? 0, ends.get(`${n.id}|right`)?.length ?? 0);
    const c: Cells = { x0: col(n.x), y0: row(n.y + n.h / 2) - Math.floor((rows + 2) / 2), x1: 0, y1: 0 };
    c.x1 = c.x0 + Math.max(Math.round(n.w / sx), cols) - 1;
    c.y1 = c.y0 + rows + 1;
    nodeCells.set(n.id, c);
    w = Math.max(w, c.x1 + 2);
    h = Math.max(h, c.y1 + 2);
  }
  const groupCells = [...L.groups]
    .sort((a, b) => a.depth - b.depth)
    .map((gr) => {
      const c: Cells = { x0: col(gr.x), y0: row(gr.y), x1: col(gr.x + gr.w), y1: row(gr.y + gr.h) };
      // a group frames its nodes even where rounding made the nodes wider
      for (const n of L.nodes.values()) {
        const nc = nodeCells.get(n.id)!;
        if (n.x >= gr.x && n.y >= gr.y && n.x + n.w <= gr.x + gr.w && n.y + n.h <= gr.y + gr.h) {
          c.x1 = Math.max(c.x1, nc.x1 + 2);
          c.y1 = Math.max(c.y1, nc.y1 + 1);
        }
      }
      w = Math.max(w, c.x1 + 2);
      h = Math.max(h, c.y1 + 2);
      return { gr, c };
    });
  for (const e of L.edges) {
    for (const p of e.samples) {
      w = Math.max(w, col(p.x) + 2);
      h = Math.max(h, row(p.y) + 2);
    }
  }
  const grid = new Grid(w + 40, h + 2);

  for (const { gr, c } of groupCells) {
    frame(grid, c, g.round, g, '');
    const label = text(gr.lines?.join(' ') ?? gr.decl.label);
    if (label) {
      grid.put(c.x0 + 2, c.y0, ` ${label} `);
    }
  }

  // edges: their lines first, then labels and heads on top
  // per cell at `y * w + x`: the line style (0 none, DASHED, THICK), and whether a solid edge passes, which wins
  const styles = new Uint8Array(grid.w * grid.h);
  const solid = new Uint8Array(grid.w * grid.h);
  const ports = new Map<LaidEdge, Point[]>();
  for (const [key, list] of ends) {
    const [id, side] = key.split('|') as [string, Side];
    const c = nodeCells.get(id);
    if (!c) {
      continue;
    }
    const v = vertical(side);
    // ordered like the far ends, so lines leaving one side do not cross
    list.sort((a, b) => (v ? a.other.x - b.other.x : a.other.y - b.other.y));
    list.forEach(({ e, at }, i) => {
      const pt = at ? e.end : e.start;
      let p = port(c, side, col(pt.x), row(pt.y));
      if (list.length > 1) {
        const lo = (v ? c.x0 : c.y0) + 1;
        const span = (v ? c.x1 : c.y1) - 1 - lo;
        const k = lo + Math.round(((i + 0.5) * (span + 1)) / list.length - 0.5);
        p = port(c, side, v ? k : 0, v ? 0 : k);
      }
      const both = ports.get(e) ?? [];
      both[at] = p;
      ports.set(e, both);
    });
  }
  const cellList = [...nodeCells];
  const routes = L.edges.map((e) => {
    const [s, t] = ports.get(e) ?? [];
    if (!s || !t) {
      return null;
    }
    const others = cellList.filter(([id]) => id !== e.decl.from && id !== e.decl.to).map(([, c]) => c);
    const pts = detour(elbow(s, e.sides[0], t, e.sides[1]), e.sides, others);
    const style = lineStyle(e);
    for (let i = 1; i < pts.length; i++) {
      walk(pts[i - 1], pts[i], (a, b) => {
        grid.link(a, b);
        for (const p of [a, b]) {
          if (!grid.inside(p.x, p.y)) {
            continue;
          }
          const k = p.y * grid.w + p.x;
          if (!style) {
            solid[k] = 1;
          } else if (!styles[k] || style === THICK) {
            styles[k] = style;
          }
        }
      });
    }
    return { e, s, t, pts };
  });
  for (let y = 0; y < grid.h; y++) {
    for (let x = 0; x < grid.w; x++) {
      const bits = grid.bits[y][x];
      if (!bits) {
        continue;
      }
      const k = y * grid.w + x;
      const style = solid[k] ? 0 : styles[k];
      const straightH = (bits & (N | S)) === 0;
      const straightV = (bits & (E | W)) === 0;
      let ch = g.join[bits] ?? '+';
      if (style === THICK && straightH) {
        ch = g.thickH;
      } else if (style === THICK && straightV) {
        ch = g.thickV;
      } else if (style === DASHED && straightH) {
        ch = g.dashH;
      } else if (style === DASHED && straightV) {
        ch = g.dashV;
      }
      grid.set(x, y, ch);
    }
  }

  for (const n of L.nodes.values()) {
    const c = nodeCells.get(n.id)!;
    const { lines } = texts.get(n.id)!;
    const corners = SHAPE_KINDS.get(n.shape)?.textCorners ?? 'round';
    frame(grid, c, corners === 'none' ? g.round : g[corners], g, corners === 'none' ? ' ' : undefined);
    const top = c.y0 + Math.floor((c.y1 - c.y0 + 1 - lines.length) / 2);
    lines.forEach((l, i) => {
      const x = c.x0 + Math.floor((c.x1 - c.x0 + 1 - [...l].length) / 2);
      grid.put(x, top + i, l);
    });
  }

  for (const r of routes) {
    if (!r) {
      continue;
    }
    const { e, s, t, pts } = r;
    const [startHead, endHead] = heads(e);
    if (endHead) {
      grid.set(t.x, t.y, g.head[e.sides[1]]);
    }
    if (startHead) {
      grid.set(s.x, s.y, g.head[e.sides[0]]);
    }
    const label = e.label ? text(e.label.text) : '';
    if (label) {
      placeLabel(grid, pts, label);
    }
  }
  grid.squeeze();
  return grid.toString();
}

const DASHED = 1;
const THICK = 2;

/** how an edge's line is drawn, from its resolved style: 0 solid, DASHED or THICK */
function lineStyle(e: LaidEdge): number {
  return e.style.dash ? DASHED : e.style.width > 2.2 ? THICK : 0;
}

/** whether the edge has a head at its start and at its end */
function heads(e: LaidEdge): [boolean, boolean] {
  const near = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y);
  let start = false;
  let end = false;
  for (const h of e.heads) {
    if (near(h.at, e.end) <= near(h.at, e.start)) {
      end = true;
    } else {
      start = true;
    }
  }
  return [start, end];
}

/** a box outline with its inside cleared; `fill` ' ' draws no outline at all */
function frame(grid: Grid, c: Cells, corners: string, g: Glyphs, fill: string | undefined): void {
  const [tl, tr, bl, br] = [...corners];
  for (let y = c.y0; y <= c.y1; y++) {
    for (let x = c.x0; x <= c.x1; x++) {
      const edgeY = y === c.y0 || y === c.y1;
      const edgeX = x === c.x0 || x === c.x1;
      if (fill === ' ') {
        grid.set(x, y, ' ');
      } else if (edgeY && edgeX) {
        grid.set(x, y, y === c.y0 ? (x === c.x0 ? tl : tr) : x === c.x0 ? bl : br);
      } else if (edgeY) {
        grid.set(x, y, g.h);
      } else if (edgeX) {
        grid.set(x, y, g.v);
      } else if (fill !== '') {
        grid.set(x, y, ' ');
      }
    }
  }
}

/** the cell just outside a node's side, as near the router's point as the side allows */
function port(c: Cells, side: Side, x: number, y: number): Point {
  const cx = Math.min(Math.max(x, c.x0 + 1), c.x1 - 1);
  const cy = Math.min(Math.max(y, c.y0 + 1), c.y1 - 1);
  return side === 'top'
    ? { x: cx, y: c.y0 - 1 }
    : side === 'bottom'
      ? { x: cx, y: c.y1 + 1 }
      : side === 'left'
        ? { x: c.x0 - 1, y: cy }
        : { x: c.x1 + 1, y: cy };
}

const vertical = (s: Side) => s === 'top' || s === 'bottom';

/** the corner points of an orthogonal route from `s` to `t` */
function elbow(s: Point, from: Side, t: Point, to: Side): Point[] {
  if (vertical(from) && vertical(to)) {
    const mid = Math.round((s.y + t.y) / 2);
    return [s, { x: s.x, y: mid }, { x: t.x, y: mid }, t];
  }
  if (!vertical(from) && !vertical(to)) {
    const mid = Math.round((s.x + t.x) / 2);
    return [s, { x: mid, y: s.y }, { x: mid, y: t.y }, t];
  }
  return vertical(from) ? [s, { x: s.x, y: t.y }, t] : [s, { x: t.x, y: s.y }, t];
}

/** calls `step` for each pair of neighbouring cells on the straight line from `a` to `b` */
function walk(a: Point, b: Point, step: (p: Point, q: Point) => void): void {
  let p = a;
  while (p.x !== b.x || p.y !== b.y) {
    const q = { x: p.x + Math.sign(b.x - p.x), y: p.x === b.x ? p.y + Math.sign(b.y - p.y) : p.y };
    step(p, q);
    p = q;
  }
}

const OUT: Record<Side, Point> = {
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

/** the first box a route runs through, if any */
function blocker(pts: Point[], boxes: Cells[]): Cells | undefined {
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const [x0, x1] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
    const [y0, y1] = [Math.min(a.y, b.y), Math.max(a.y, b.y)];
    const hit = boxes.find((c) => x0 <= c.x1 && x1 >= c.x0 && y0 <= c.y1 && y1 >= c.y0);
    if (hit) {
      return hit;
    }
  }
  return undefined;
}

/** a route that crosses another node goes round it: out of both ends, then along a lane beside the node */
function detour(pts: Point[], sides: [Side, Side], boxes: Cells[]): Point[] {
  const hit = blocker(pts, boxes);
  if (!hit) {
    return pts;
  }
  const s = pts[0];
  const t = pts[pts.length - 1];
  const a = { x: s.x + OUT[sides[0]].x, y: s.y + OUT[sides[0]].y };
  const b = { x: t.x + OUT[sides[1]].x, y: t.y + OUT[sides[1]].y };
  // lanes just outside the blocking node, nearest the straight line first
  const lanes = vertical(sides[0])
    ? [hit.x1 + 2, hit.x0 - 2].sort((p, q) => Math.abs(p - s.x) - Math.abs(q - s.x))
    : [hit.y1 + 1, hit.y0 - 1].sort((p, q) => Math.abs(p - s.y) - Math.abs(q - s.y));
  for (const lane of lanes) {
    const route = vertical(sides[0])
      ? [s, a, { x: lane, y: a.y }, { x: lane, y: b.y }, b, t]
      : [s, a, { x: a.x, y: lane }, { x: b.x, y: lane }, b, t];
    if (!blocker(route.slice(1, -1), boxes)) {
      return route;
    }
  }
  return pts;
}

/** writes an edge label at the middle of its route: on a horizontal stretch, or beside a vertical one */
function placeLabel(grid: Grid, pts: Point[], label: string): void {
  let best = 0;
  let at = 1;
  for (let i = 1; i < pts.length; i++) {
    const len = Math.abs(pts[i].x - pts[i - 1].x) + Math.abs(pts[i].y - pts[i - 1].y);
    // prefer the longest horizontal stretch, which can hold the text
    const score = pts[i].y === pts[i - 1].y ? len * 2 : len;
    if (score > best) {
      best = score;
      at = i;
    }
  }
  const a = pts[at - 1];
  const b = pts[at];
  const mx = Math.round((a.x + b.x) / 2);
  const my = Math.round((a.y + b.y) / 2);
  const n = [...label].length;
  // inline only with two line cells left on each side, so the edge still reads as one
  if (a.y === b.y && Math.abs(b.x - a.x) >= n + 6) {
    grid.put(mx - Math.floor(n / 2) - 1, my, ` ${label} `);
    return;
  }
  // beside the line: the first free spot of above, below, right and left
  const spots: Point[] =
    a.y === b.y
      ? [
          { x: mx - Math.floor(n / 2), y: my - 1 },
          { x: mx - Math.floor(n / 2), y: my + 1 },
        ]
      : [
          { x: mx + 2, y: my },
          { x: mx - n - 1, y: my },
          { x: mx + 2, y: my - 1 },
          { x: mx + 2, y: my + 1 },
        ];
  // still no room: further out, then over the line itself
  spots.push(...spots.map((p) => ({ x: p.x, y: p.y + Math.sign(p.y - my || 1) })));
  const spot = spots.find((p) => grid.free(p.x - 1, p.y, n + 2)) ?? { x: mx - Math.floor(n / 2), y: my };
  grid.put(spot.x, spot.y, label);
}
