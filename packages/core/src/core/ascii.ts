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
export const text = (label: string): string => plain(parseInline(label));

class Grid {
  readonly w: number;
  readonly h: number;
  rows: string[][];
  bits: number[][];
  /** cells that hold text, at `y * w + x`: their rows are never squeezed out */
  fixed: Uint8Array;
  /** columns that hold text on any row, even one outside the grid */
  fixedCol: Uint8Array;
  constructor(width: number, height: number) {
    this.w = width;
    this.h = height;
    this.rows = Array.from({ length: height }, () => Array<string>(width).fill(' '));
    this.bits = Array.from({ length: height }, () => Array<number>(width).fill(0));
    this.fixed = new Uint8Array(width * height);
    this.fixedCol = new Uint8Array(width);
  }
  inside(x: number, y: number) {
    return y >= 0 && y < this.h && x >= 0 && x < this.w;
  }
  set(x: number, y: number, ch: string) {
    if (this.inside(x, y)) {
      this.rows[y][x] = ch;
    }
  }
  put(x: number, y: number, content: string) {
    [...content].forEach((ch, i) => {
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
  /** whether `count` cells from `x` on row `y` are blank and inside the grid */
  free(x: number, y: number, count: number) {
    if (!this.inside(x, y) || !this.inside(x + count - 1, y)) {
      return false;
    }
    for (let i = x; i < x + count; i++) {
      if (this.rows[y][i] !== ' ') {
        return false;
      }
    }
    return true;
  }
  /** joins two neighbouring cells with a line */
  link(a: Point, b: Point) {
    const direction = b.x > a.x ? E : b.x < a.x ? W : b.y > a.y ? S : N;
    const back = direction === E ? W : direction === W ? E : direction === S ? N : S;
    if (this.inside(a.x, a.y)) {
      this.bits[a.y][a.x] |= direction;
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
  squeeze() {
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
      const [beforeLast, last] = keepCols.slice(-2);
      const same = (kept: number | undefined) =>
        kept !== undefined && !this.fixedCol[x] && rows.every((row) => row[x] === row[kept] && passH(row[x]));
      if (!(same(beforeLast) && same(last) && last === x - 1 && beforeLast === x - 2)) {
        keepCols.push(x);
      }
    }
    rows = rows.map((row) => keepCols.map((x) => row[x]));
    this.rows = rows;
  }
  toString() {
    const lines = this.rows.map((row) => row.join('').replace(/\s+$/, ''));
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
export function drawText(diagram: Diagram, layout: Layout, opts: TextOptions = {}): string {
  const glyphs = opts.ascii ? ASCII : UNICODE;
  const out: string[] = [];
  if (diagram.settings.title) {
    out.push(text(diagram.settings.title), '');
  }
  const graph = drawGraph(diagram, layout, glyphs);
  if (graph) {
    out.push(graph, '');
  }
  for (const panel of layout.panels) {
    const kind = PANELS.get(panel.decl.kind);
    if (panel.decl.label) {
      out.push(text(panel.decl.label));
    }
    const lines = !panel.decl.failed && kind?.text ? kind.text(panel.decl.data, { ascii: !!opts.ascii }) : null;
    out.push(...(lines ?? [`[${panel.decl.kind} ${panel.decl.id}: no text form]`]), '');
  }
  while (out.length && !out[out.length - 1]) {
    out.pop();
  }
  return out.join('\n') + '\n';
}

function drawGraph(diagram: Diagram, layout: Layout, glyphs: Glyphs): string {
  if (!layout.nodes.size) {
    return '';
  }
  // pixels per column and per row: as many as possible while every label still fits
  let scaleX = 9;
  let scaleY = 20;
  // each node's text lines and the columns they need
  const texts = new Map<string, { lines: string[]; cols: number }>();
  for (const node of layout.nodes.values()) {
    const block = layout.blocks.get(node.id);
    const lines = [...(block?.lines ?? [node.decl.label]), ...(block?.sub ?? [])].map(text);
    const cols = Math.max(...lines.map((line) => [...line].length), 1) + 4;
    texts.set(node.id, { lines, cols });
    scaleX = Math.min(scaleX, node.w / cols);
    scaleY = Math.min(scaleY, node.h / (lines.length + 2));
  }
  // a mostly horizontal edge keeps room for its label beside the line
  for (const edge of layout.edges) {
    const dx = Math.abs(edge.end.x - edge.start.x);
    if (edge.label && dx > Math.abs(edge.end.y - edge.start.y)) {
      scaleX = Math.min(scaleX, dx / ([...text(edge.label.text)].length + 8));
    }
  }
  scaleX = Math.max(scaleX, 2.5);
  scaleY = Math.max(scaleY, 5);
  // the region nodes, groups and edges occupy, without the title and panels
  let minX = Infinity;
  let minY = Infinity;
  for (const point of [...layout.nodes.values(), ...layout.groups, ...layout.edges.flatMap((edge) => edge.samples)]) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
  }
  const col = (x: number) => Math.round((x - minX) / scaleX);
  const row = (y: number) => Math.round((y - minY) / scaleY);

  // edge ends per node side: each gets its own cell on that side
  const ends = new Map<string, { edge: LaidEdge; at: 0 | 1; other: Point }[]>();
  for (const edge of layout.edges) {
    for (const at of [0, 1] as const) {
      const key = `${at ? edge.decl.to : edge.decl.from}|${edge.sides[at]}`;
      const list = ends.get(key) ?? [];
      list.push({ edge, at, other: at ? edge.start : edge.end });
      ends.set(key, list);
    }
  }
  const nodeCells = new Map<string, Cells>();
  let width = 1;
  let height = 1;
  for (const node of layout.nodes.values()) {
    const { lines, cols } = texts.get(node.id)!;
    // as tall as its text, centred where the layout put it
    // taller when more edges leave one side than it has text rows
    const rows = Math.max(
      lines.length,
      ends.get(`${node.id}|left`)?.length ?? 0,
      ends.get(`${node.id}|right`)?.length ?? 0,
    );
    const cells = { x0: col(node.x), y0: row(node.y + node.h / 2) - Math.floor((rows + 2) / 2), x1: 0, y1: 0 };
    cells.x1 = cells.x0 + Math.max(Math.round(node.w / scaleX), cols) - 1;
    cells.y1 = cells.y0 + rows + 1;
    nodeCells.set(node.id, cells);
    width = Math.max(width, cells.x1 + 2);
    height = Math.max(height, cells.y1 + 2);
  }
  const groupCells = [...layout.groups]
    .sort((outer, inner) => outer.depth - inner.depth)
    .map((group) => {
      const cells = { x0: col(group.x), y0: row(group.y), x1: col(group.x + group.w), y1: row(group.y + group.h) };
      // a group frames its nodes even where rounding made the nodes wider
      for (const node of layout.nodes.values()) {
        const nodeCell = nodeCells.get(node.id)!;
        if (
          node.x >= group.x &&
          node.y >= group.y &&
          node.x + node.w <= group.x + group.w &&
          node.y + node.h <= group.y + group.h
        ) {
          cells.x1 = Math.max(cells.x1, nodeCell.x1 + 2);
          cells.y1 = Math.max(cells.y1, nodeCell.y1 + 1);
        }
      }
      width = Math.max(width, cells.x1 + 2);
      height = Math.max(height, cells.y1 + 2);
      return { group, cells };
    });
  for (const edge of layout.edges) {
    for (const point of edge.samples) {
      width = Math.max(width, col(point.x) + 2);
      height = Math.max(height, row(point.y) + 2);
    }
  }
  const grid = new Grid(width + 40, height + 2);

  for (const { group, cells } of groupCells) {
    frame(grid, cells, glyphs.round, glyphs, '');
    const label = text(group.lines?.join(' ') ?? group.decl.label);
    if (label) {
      grid.put(cells.x0 + 2, cells.y0, ` ${label} `);
    }
  }

  // edges: their lines first, then labels and heads on top
  // per cell at `y * w + x`: the line style (0 none, DASHED, THICK), and whether a solid edge passes, which wins
  const styles = new Uint8Array(grid.w * grid.h);
  const solid = new Uint8Array(grid.w * grid.h);
  const ports = new Map<LaidEdge, Point[]>();
  for (const [key, list] of ends) {
    const [id, side] = key.split('|') as [string, Side];
    const cells = nodeCells.get(id);
    if (!cells) {
      continue;
    }
    const sideVertical = vertical(side);
    // ordered like the far ends, so lines leaving one side do not cross
    list.sort((left, right) => (sideVertical ? left.other.x - right.other.x : left.other.y - right.other.y));
    list.forEach(({ edge, at }, i) => {
      const target = at ? edge.end : edge.start;
      let cell = port(cells, side, col(target.x), row(target.y));
      if (list.length > 1) {
        const low = (sideVertical ? cells.x0 : cells.y0) + 1;
        const span = (sideVertical ? cells.x1 : cells.y1) - 1 - low;
        const slot = low + Math.round(((i + 0.5) * (span + 1)) / list.length - 0.5);
        cell = port(cells, side, sideVertical ? slot : 0, sideVertical ? 0 : slot);
      }
      const both = ports.get(edge) ?? [];
      both[at] = cell;
      ports.set(edge, both);
    });
  }
  const cellList = [...nodeCells];
  const routes = layout.edges.map((edge) => {
    const [start, end] = ports.get(edge) ?? [];
    if (!start || !end) {
      return null;
    }
    const others = cellList.filter(([id]) => id !== edge.decl.from && id !== edge.decl.to).map(([, cells]) => cells);
    const points = detour(elbow(start, edge.sides[0], end, edge.sides[1]), edge.sides, others);
    const style = lineStyle(edge);
    for (let i = 1; i < points.length; i++) {
      walk(points[i - 1], points[i], (from, to) => {
        grid.link(from, to);
        for (const point of [from, to]) {
          if (!grid.inside(point.x, point.y)) {
            continue;
          }
          const index = point.y * grid.w + point.x;
          if (!style) {
            solid[index] = 1;
          } else if (!styles[index] || style === THICK) {
            styles[index] = style;
          }
        }
      });
    }
    return { edge, start, end, points };
  });
  for (let y = 0; y < grid.h; y++) {
    for (let x = 0; x < grid.w; x++) {
      const bits = grid.bits[y][x];
      if (!bits) {
        continue;
      }
      const index = y * grid.w + x;
      const style = solid[index] ? 0 : styles[index];
      const straightH = (bits & (N | S)) === 0;
      const straightV = (bits & (E | W)) === 0;
      let ch = glyphs.join[bits] ?? '+';
      if (style === THICK && straightH) {
        ch = glyphs.thickH;
      } else if (style === THICK && straightV) {
        ch = glyphs.thickV;
      } else if (style === DASHED && straightH) {
        ch = glyphs.dashH;
      } else if (style === DASHED && straightV) {
        ch = glyphs.dashV;
      }
      grid.set(x, y, ch);
    }
  }

  for (const node of layout.nodes.values()) {
    const cells = nodeCells.get(node.id)!;
    const { lines } = texts.get(node.id)!;
    const corners = SHAPE_KINDS.get(node.shape)?.textCorners ?? 'round';
    frame(
      grid,
      cells,
      corners === 'none' ? glyphs.round : glyphs[corners],
      glyphs,
      corners === 'none' ? ' ' : undefined,
    );
    const top = cells.y0 + Math.floor((cells.y1 - cells.y0 + 1 - lines.length) / 2);
    lines.forEach((line, i) => {
      const x = cells.x0 + Math.floor((cells.x1 - cells.x0 + 1 - [...line].length) / 2);
      grid.put(x, top + i, line);
    });
  }

  for (const route of routes) {
    if (!route) {
      continue;
    }
    const { edge, start, end, points } = route;
    const [startHead, endHead] = heads(edge);
    if (endHead) {
      grid.set(end.x, end.y, glyphs.head[edge.sides[1]]);
    }
    if (startHead) {
      grid.set(start.x, start.y, glyphs.head[edge.sides[0]]);
    }
    const label = edge.label ? text(edge.label.text) : '';
    if (label) {
      placeLabel(grid, points, label);
    }
  }
  grid.squeeze();
  return grid.toString();
}

const DASHED = 1;
const THICK = 2;

/** how an edge's line is drawn, from its resolved style: 0 solid, DASHED or THICK */
function lineStyle(edge: LaidEdge): number {
  return edge.style.dash ? DASHED : edge.style.width > 2.2 ? THICK : 0;
}

/** whether the edge has a head at its start and at its end */
function heads(edge: LaidEdge): [boolean, boolean] {
  const distance = (from: Point, to: Point) => Math.hypot(from.x - to.x, from.y - to.y);
  let start = false;
  let end = false;
  for (const head of edge.heads) {
    if (distance(head.at, edge.end) <= distance(head.at, edge.start)) {
      end = true;
    } else {
      start = true;
    }
  }
  return [start, end];
}

/** a box outline with its inside cleared; `fill` ' ' draws no outline at all */
function frame(grid: Grid, cells: Cells, corners: string, glyphs: Glyphs, fill: string | undefined) {
  const [tl, tr, bl, br] = [...corners];
  for (let y = cells.y0; y <= cells.y1; y++) {
    for (let x = cells.x0; x <= cells.x1; x++) {
      const edgeY = y === cells.y0 || y === cells.y1;
      const edgeX = x === cells.x0 || x === cells.x1;
      if (fill === ' ') {
        grid.set(x, y, ' ');
      } else if (edgeY && edgeX) {
        grid.set(x, y, y === cells.y0 ? (x === cells.x0 ? tl : tr) : x === cells.x0 ? bl : br);
      } else if (edgeY) {
        grid.set(x, y, glyphs.h);
      } else if (edgeX) {
        grid.set(x, y, glyphs.v);
      } else if (fill !== '') {
        grid.set(x, y, ' ');
      }
    }
  }
}

/** the cell just outside a node's side, as near the router's point as the side allows */
function port(cells: Cells, side: Side, x: number, y: number): Point {
  const cx = Math.min(Math.max(x, cells.x0 + 1), cells.x1 - 1);
  const cy = Math.min(Math.max(y, cells.y0 + 1), cells.y1 - 1);
  return side === 'top'
    ? { x: cx, y: cells.y0 - 1 }
    : side === 'bottom'
      ? { x: cx, y: cells.y1 + 1 }
      : side === 'left'
        ? { x: cells.x0 - 1, y: cy }
        : { x: cells.x1 + 1, y: cy };
}

const vertical = (side: Side) => side === 'top' || side === 'bottom';

/** the corner points of an orthogonal route from `start` to `end` */
function elbow(start: Point, from: Side, end: Point, to: Side): Point[] {
  if (vertical(from) && vertical(to)) {
    const mid = Math.round((start.y + end.y) / 2);
    return [start, { x: start.x, y: mid }, { x: end.x, y: mid }, end];
  }
  if (!vertical(from) && !vertical(to)) {
    const mid = Math.round((start.x + end.x) / 2);
    return [start, { x: mid, y: start.y }, { x: mid, y: end.y }, end];
  }
  return vertical(from) ? [start, { x: start.x, y: end.y }, end] : [start, { x: end.x, y: start.y }, end];
}

/** calls `step` for each pair of neighbouring cells on the straight line from `from` to `to` */
function walk(from: Point, to: Point, step: (from: Point, to: Point) => void) {
  let cell = from;
  while (cell.x !== to.x || cell.y !== to.y) {
    const next = {
      x: cell.x + Math.sign(to.x - cell.x),
      y: cell.x === to.x ? cell.y + Math.sign(to.y - cell.y) : cell.y,
    };
    step(cell, next);
    cell = next;
  }
}

const OUT: Record<Side, Point> = {
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

/** the first box a route runs through, if any */
function blocker(points: Point[], boxes: Cells[]): Cells | undefined {
  for (let i = 1; i < points.length; i++) {
    const [from, to] = [points[i - 1], points[i]];
    const [x0, x1] = [Math.min(from.x, to.x), Math.max(from.x, to.x)];
    const [y0, y1] = [Math.min(from.y, to.y), Math.max(from.y, to.y)];
    const hit = boxes.find((box) => x0 <= box.x1 && x1 >= box.x0 && y0 <= box.y1 && y1 >= box.y0);
    if (hit) {
      return hit;
    }
  }
  return undefined;
}

/** a route that crosses another node goes round it: out of both ends, then along a lane beside the node */
function detour(points: Point[], sides: [Side, Side], boxes: Cells[]): Point[] {
  const hit = blocker(points, boxes);
  if (!hit) {
    return points;
  }
  const start = points[0];
  const end = points[points.length - 1];
  const exitStart = { x: start.x + OUT[sides[0]].x, y: start.y + OUT[sides[0]].y };
  const exitEnd = { x: end.x + OUT[sides[1]].x, y: end.y + OUT[sides[1]].y };
  // lanes just outside the blocking node, nearest the straight line first
  const lanes = vertical(sides[0])
    ? [hit.x1 + 2, hit.x0 - 2].sort((first, second) => Math.abs(first - start.x) - Math.abs(second - start.x))
    : [hit.y1 + 1, hit.y0 - 1].sort((first, second) => Math.abs(first - start.y) - Math.abs(second - start.y));
  for (const lane of lanes) {
    const route = vertical(sides[0])
      ? [start, exitStart, { x: lane, y: exitStart.y }, { x: lane, y: exitEnd.y }, exitEnd, end]
      : [start, exitStart, { x: exitStart.x, y: lane }, { x: exitEnd.x, y: lane }, exitEnd, end];
    if (!blocker(route.slice(1, -1), boxes)) {
      return route;
    }
  }
  return points;
}

/** writes an edge label at the middle of its route: on a horizontal stretch, or beside a vertical one */
function placeLabel(grid: Grid, points: Point[], label: string) {
  let best = 0;
  let at = 1;
  for (let i = 1; i < points.length; i++) {
    const len = Math.abs(points[i].x - points[i - 1].x) + Math.abs(points[i].y - points[i - 1].y);
    // prefer the longest horizontal stretch, which can hold the text
    const score = points[i].y === points[i - 1].y ? len * 2 : len;
    if (score > best) {
      best = score;
      at = i;
    }
  }
  const stretchStart = points[at - 1];
  const stretchEnd = points[at];
  const midX = Math.round((stretchStart.x + stretchEnd.x) / 2);
  const midY = Math.round((stretchStart.y + stretchEnd.y) / 2);
  const width = [...label].length;
  // inline only with two line cells left on each side, so the edge still reads as one
  if (stretchStart.y === stretchEnd.y && Math.abs(stretchEnd.x - stretchStart.x) >= width + 6) {
    grid.put(midX - Math.floor(width / 2) - 1, midY, ` ${label} `);
    return;
  }
  // beside the line: the first free spot of above, below, right and left
  const spots =
    stretchStart.y === stretchEnd.y
      ? [
          { x: midX - Math.floor(width / 2), y: midY - 1 },
          { x: midX - Math.floor(width / 2), y: midY + 1 },
        ]
      : [
          { x: midX + 2, y: midY },
          { x: midX - width - 1, y: midY },
          { x: midX + 2, y: midY - 1 },
          { x: midX + 2, y: midY + 1 },
        ];
  // still no room: further out, then over the line itself
  spots.push(...spots.map((candidate) => ({ x: candidate.x, y: candidate.y + Math.sign(candidate.y - midY || 1) })));
  const spot = spots.find((candidate) => grid.free(candidate.x - 1, candidate.y, width + 2)) ?? {
    x: midX - Math.floor(width / 2),
    y: midY,
  };
  grid.put(spot.x, spot.y, label);
}
