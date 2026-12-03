/**
 * Mermaid `block` / `block-beta` → yuhwa nodes and groups pinned on a grid.
 *
 * Mermaid fills each block row by row, `columns` items wide; an item spans
 * `:n` columns. The converter works the grid out and writes it as a
 * `layout { }` block of pins (`id at x y size w h`), so the picture keeps its
 * rows and columns. Nested blocks become groups, edges stay edges.
 */
import { FlowStatementReader } from './flowchart/read.ts';
import { GROUP_HEADER as HEADER } from '../../core/metrics.ts';
import { Graph } from './graph.ts';
import { type Converter, type Ctx, type Line, DIRECTION_RE, cleanLabel, readLines } from './util.ts';

/** one cell or run of cells in a block */
type Item =
  | { kind: 'node'; id: string; span: number; lines: number; width: number }
  | { kind: 'space'; span: number }
  | { kind: 'block'; block: Block; span: number };

interface Block {
  /** group id; undefined for the diagram itself */
  id?: string;
  columns?: number;
  items: Item[];
}

const GAP = 16;
/** group padding written on every block, and the header band yuhwa keeps above it */
const PAD = 12;
const MIN_CELL = 80;
const LINE_H = 20;

const ARROWS: Record<string, string> = {
  right: '➡',
  left: '⬅',
  up: '⬆',
  down: '⬇',
  x: '⬌',
  y: '⬍',
};

/** shapes the reader approximates; Mermaid names them by their brackets */
const APPROX: [RegExp, string][] = [
  [/^[\w-]+\[\[/, 'subroutine'],
  [/^[\w-]+\(\(\(/, 'double circle'],
  [/^[\w-]+>/, 'asymmetric'],
  [/^[\w-]+\[[/\\].*[/\\]\]/, 'trapezoid'],
];

const BLOCK_RE = /^block(?::([\w-]+))?(?::(\d+))?$/;
const SPACE_RE = /^space(?::(\d+))?$/;
const ARROW_RE = /^([\w-]+)<\[(.*)\]>\(\s*(\w+)(?:\s*,\s*(\w+))?\s*\)(?::(\d+))?$/;
const WIDTH_RE = /^(.*?[\])}>]|[\w-]+):(\d+)$/;
const LINK_RE = /(^|[\s\])}])(--|==|-\.|~~~)/;

export const block: Converter = (lines, ctx) => {
  const g = new Graph();
  if (ctx.title) {
    g.settings.push(`title: ${JSON.stringify(ctx.title)}`);
  }
  const root: Block = { items: [] };
  const stack: Block[] = [root];
  const known = new Map<string, Extract<Item, { kind: 'node' }>>();
  const late: Line[] = [];
  let anon = 0;
  let arrows = false;

  const addNode = (token: string, l: Line): void => {
    const warn = (m: string) => ctx.warn(l.line, m);
    const parent = stack.at(-1)!;
    const arrow = token.match(ARROW_RE);
    if (arrow) {
      const [, raw, label, dir, dir2, span] = arrow;
      if (dir2) {
        warn(`block arrow "${raw}" points one way only`);
      }
      const glyph = ARROWS[dir.toLowerCase()];
      if (!glyph) {
        warn(`block arrow direction "${dir}" is not known`);
      }
      arrows = true;
      const node = g.node(raw, parent.id);
      const text = cleanLabel(label);
      node.label = [glyph, text].filter(Boolean).join(' ');
      node.classes.push('arrow');
      push(parent, raw, node.label, Number(span ?? 1));
      return;
    }
    const sized = token.match(WIDTH_RE);
    const body = sized ? sized[1] : token;
    const span = sized ? Number(sized[2]) : 1;
    for (const [re, name] of APPROX) {
      if (re.test(body)) {
        ctx.warnOnce(`block-shape:${name}`, l.line, `the ${name} shape is drawn as the nearest yuhwa shape`);
      }
    }
    const read = new FlowStatementReader(body, (raw) => g.id(raw), warn).read();
    const first = read?.nodes[0];
    if (!first) {
      return;
    }
    const raw = body.match(/^[\w-]+/)?.[0] ?? first.id;
    const node = g.node(raw, parent.id);
    node.label = first.label ?? node.label ?? raw;
    if (first.shape) {
      node.props.push(`shape: ${first.shape}`);
    }
    node.classes.push(...first.classes);
    push(parent, raw, node.label, span);
  };

  const push = (parent: Block, raw: string, label: string, span: number): void => {
    const id = g.id(raw);
    const old = known.get(id);
    if (old) {
      // a second mention moves nothing: Mermaid keeps the first place
      return;
    }
    const textLines = label.split('\n');
    const width = Math.max(...textLines.map((t) => t.length)) * 7.5 + 32;
    const item = { kind: 'node' as const, id, span, lines: textLines.length, width };
    known.set(id, item);
    parent.items.push(item);
  };

  readLines({ lines, index: 0 }, ctx, (l) => {
    const text = l.text.replace(/;$/, '');
    if (g.styling(l, ctx)) {
      return true;
    }
    const columns = text.match(/^columns\s+(\d+|auto)$/);
    if (columns) {
      stack.at(-1)!.columns = columns[1] === 'auto' ? undefined : Math.max(1, Number(columns[1]));
      return true;
    }
    if (DIRECTION_RE.test(text)) {
      ctx.warnOnce('block-direction', l.line, 'direction has no effect on a block diagram and was skipped');
      return true;
    }
    if (LINK_RE.test(text.replace(/"[^"]*"/g, '""'))) {
      late.push(l);
      return true;
    }
    for (const token of tokens(text)) {
      if (token === 'end') {
        if (stack.length > 1) {
          stack.pop();
        } else {
          ctx.warn(l.line, 'unmatched "end" was skipped');
        }
        continue;
      }
      const blk = token.match(BLOCK_RE);
      if (blk) {
        const parent = stack.at(-1)!;
        const raw = blk[1] ?? `block${++anon}`;
        const grp = g.group(raw, parent.id);
        grp.label = '';
        grp.props.push(`padding: ${PAD}`);
        const child: Block = { id: grp.id, items: [] };
        parent.items.push({ kind: 'block', block: child, span: Number(blk[2] ?? 1) });
        stack.push(child);
        continue;
      }
      const space = token.match(SPACE_RE);
      if (space) {
        stack.at(-1)!.items.push({ kind: 'space', span: Number(space[1] ?? 1) });
        continue;
      }
      addNode(token, l);
    }
    return true;
  });
  if (stack.length > 1) {
    ctx.warn(lines.at(-1)?.line ?? 1, 'a block was not closed with "end"');
  }

  // edges last, so every block is known; edges to a block end on its first node
  for (const l of late) {
    const read = new FlowStatementReader(
      l.text.replace(/;$/, ''),
      (raw) => g.id(raw),
      (m) => ctx.warn(l.line, m),
    ).read();
    if (!read) {
      continue;
    }
    for (const n of read.nodes) {
      if (!known.has(n.id) && !g.groups.has(n.id)) {
        ctx.warn(l.line, `"${n.id}" is not in a block; it was added at the end`);
        const node = g.node(n.id);
        node.label = n.label ?? n.id;
        push(root, n.id, node.label, 1);
      }
    }
    for (const e of read.edges) {
      const from = endpoint(g, e.from, l, ctx);
      const to = endpoint(g, e.to, l, ctx);
      if (from && to) {
        g.edge(from, to, e.arrow, e.label, e.props);
      }
    }
  }

  if (arrows) {
    ctx.warnOnce('block-arrow', 1, 'block arrows are drawn as an arrow sign next to their label');
    g.classDefs.push('.arrow [shape: text, font-size: 18]');
  }
  const cell = cellWidth(root);
  const columns = cols(root);
  place(root, 0, 0, columns * cell + (columns - 1) * GAP, g.layout);
  return g.emit();
};

/** an edge end: a node, or the first node inside a block */
function endpoint(g: Graph, id: string, l: Line, ctx: Ctx): string | undefined {
  if (g.nodes.has(id)) {
    return id;
  }
  if (g.groups.has(id)) {
    ctx.warnOnce('block-edge', l.line, 'edges to a nested block end on its first node');
    const first = (gid: string): string | undefined =>
      [...g.nodes.values()].find((n) => n.group === gid)?.id ??
      [...g.groups.values()]
        .filter((c) => c.parent === gid)
        .map((c) => first(c.id))
        .find(Boolean);
    const target = first(id);
    if (!target) {
      ctx.warn(l.line, `block "${id}" is empty, so its edge was skipped`);
    }
    return target;
  }
  return undefined;
}

/** a line split at spaces outside brackets and quotes */
function tokens(text: string): string[] {
  const out: string[] = [];
  let cur = '';
  let depth = 0;
  let quote = false;
  for (const c of text) {
    if (c === '"') {
      quote = !quote;
    } else if (!quote && '[({<'.includes(c)) {
      depth++;
    } else if (!quote && '])}>'.includes(c)) {
      depth = Math.max(0, depth - 1);
    }
    if (/\s/.test(c) && !quote && depth === 0) {
      if (cur) {
        out.push(cur);
      }
      cur = '';
    } else {
      cur += c;
    }
  }
  if (cur) {
    out.push(cur);
  }
  return out;
}

/** the column count: `columns n`, or every item in one row */
const cols = (b: Block): number =>
  b.columns ??
  Math.max(
    1,
    b.items.reduce((sum, i) => sum + i.span, 0),
  );

/** the narrowest cell that fits every item of the block */
function cellWidth(b: Block): number {
  const c = cols(b);
  let cell = MIN_CELL;
  for (const item of b.items) {
    const span = Math.min(item.span, c);
    let need = 0;
    if (item.kind === 'node') {
      need = item.width;
    } else if (item.kind === 'block') {
      const inner = cols(item.block);
      need = inner * cellWidth(item.block) + (inner - 1) * GAP + 2 * PAD;
    }
    cell = Math.max(cell, (need - (span - 1) * GAP) / span);
  }
  return Math.ceil(cell);
}

/** pins every item of the block inside the box at x, y, `width` wide; returns the height used */
function place(b: Block, x: number, y: number, width: number, out: string[]): number {
  const c = cols(b);
  const cell = (width - (c - 1) * GAP) / c;
  let col = 0;
  let top = y;
  let rowH = 0;
  for (const item of b.items) {
    const span = Math.min(item.span, c);
    if (col + span > c) {
      top += rowH + GAP;
      col = 0;
      rowH = 0;
    }
    const left = x + col * (cell + GAP);
    const w = span * cell + (span - 1) * GAP;
    if (item.kind === 'node') {
      const h = 36 + item.lines * LINE_H;
      out.push(`${item.id} at ${r(left)} ${r(top)} size ${r(w)} ${h}`);
      rowH = Math.max(rowH, h);
    } else if (item.kind === 'block') {
      const inner = place(item.block, left + PAD, top + PAD + HEADER, w - 2 * PAD, out);
      rowH = Math.max(rowH, inner + 2 * PAD + HEADER);
    } else {
      rowH = Math.max(rowH, 56);
    }
    col += span;
  }
  return top + rowH - y;
}

const r = (n: number): number => Math.round(n);
