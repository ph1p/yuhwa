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
  const graph = new Graph();
  if (ctx.title) {
    graph.settings.push(`title: ${JSON.stringify(ctx.title)}`);
  }
  const root: Block = { items: [] };
  const stack: Block[] = [root];
  const known = new Map<string, Extract<Item, { kind: 'node' }>>();
  const late: Line[] = [];
  let anon = 0;
  let arrows = false;

  const addNode = (token: string, line: Line) => {
    const warn = (message: string) => ctx.warn(line.line, message);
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
      const node = graph.node(raw, parent.id);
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
        ctx.warnOnce(`block-shape:${name}`, line.line, `the ${name} shape is drawn as the nearest yuhwa shape`);
      }
    }
    const read = new FlowStatementReader(body, (raw) => graph.id(raw), warn).read();
    const first = read?.nodes[0];
    if (!first) {
      return;
    }
    const raw = body.match(/^[\w-]+/)?.[0] ?? first.id;
    const node = graph.node(raw, parent.id);
    node.label = first.label ?? node.label ?? raw;
    if (first.shape) {
      node.props.push(`shape: ${first.shape}`);
    }
    node.classes.push(...first.classes);
    push(parent, raw, node.label, span);
  };

  const push = (parent: Block, raw: string, label: string, span: number) => {
    const id = graph.id(raw);
    const old = known.get(id);
    if (old) {
      // a second mention moves nothing: Mermaid keeps the first place
      return;
    }
    const textLines = label.split('\n');
    const width = Math.max(...textLines.map((textLine) => textLine.length)) * 7.5 + 32;
    const item = { kind: 'node' as const, id, span, lines: textLines.length, width };
    known.set(id, item);
    parent.items.push(item);
  };

  readLines({ lines, index: 0 }, ctx, (line) => {
    const text = line.text.replace(/;$/, '');
    if (graph.styling(line, ctx)) {
      return true;
    }
    const columns = text.match(/^columns\s+(\d+|auto)$/);
    if (columns) {
      stack.at(-1)!.columns = columns[1] === 'auto' ? undefined : Math.max(1, Number(columns[1]));
      return true;
    }
    if (DIRECTION_RE.test(text)) {
      ctx.warnOnce('block-direction', line.line, 'direction has no effect on a block diagram and was skipped');
      return true;
    }
    if (LINK_RE.test(text.replace(/"[^"]*"/g, '""'))) {
      late.push(line);
      return true;
    }
    for (const token of tokens(text)) {
      if (token === 'end') {
        if (stack.length > 1) {
          stack.pop();
        } else {
          ctx.warn(line.line, 'unmatched "end" was skipped');
        }
        continue;
      }
      const blockMatch = token.match(BLOCK_RE);
      if (blockMatch) {
        const parent = stack.at(-1)!;
        const raw = blockMatch[1] ?? `block${++anon}`;
        const group = graph.group(raw, parent.id);
        group.label = '';
        group.props.push(`padding: ${PAD}`);
        const child: Block = { id: group.id, items: [] };
        parent.items.push({ kind: 'block', block: child, span: Number(blockMatch[2] ?? 1) });
        stack.push(child);
        continue;
      }
      const space = token.match(SPACE_RE);
      if (space) {
        stack.at(-1)!.items.push({ kind: 'space', span: Number(space[1] ?? 1) });
        continue;
      }
      addNode(token, line);
    }
    return true;
  });
  if (stack.length > 1) {
    ctx.warn(lines.at(-1)?.line ?? 1, 'a block was not closed with "end"');
  }

  // edges last, so every block is known; edges to a block end on its first node
  for (const line of late) {
    const read = new FlowStatementReader(
      line.text.replace(/;$/, ''),
      (raw) => graph.id(raw),
      (message) => ctx.warn(line.line, message),
    ).read();
    if (!read) {
      continue;
    }
    for (const mentioned of read.nodes) {
      if (!known.has(mentioned.id) && !graph.groups.has(mentioned.id)) {
        ctx.warn(line.line, `"${mentioned.id}" is not in a block; it was added at the end`);
        const node = graph.node(mentioned.id);
        node.label = mentioned.label ?? mentioned.id;
        push(root, mentioned.id, node.label, 1);
      }
    }
    for (const edge of read.edges) {
      const from = endpoint(graph, edge.from, line, ctx);
      const to = endpoint(graph, edge.to, line, ctx);
      if (from && to) {
        graph.edge(from, to, edge.arrow, edge.label, edge.props);
      }
    }
  }

  if (arrows) {
    ctx.warnOnce('block-arrow', 1, 'block arrows are drawn as an arrow sign next to their label');
    graph.classDefs.push('.arrow [shape: text, font-size: 18]');
  }
  const cell = cellWidth(root);
  const columns = cols(root);
  place(root, 0, 0, columns * cell + (columns - 1) * GAP, graph.layout);
  return graph.emit();
};

/** an edge end: a node, or the first node inside a block */
function endpoint(graph: Graph, id: string, line: Line, ctx: Ctx): string | undefined {
  if (graph.nodes.has(id)) {
    return id;
  }
  if (graph.groups.has(id)) {
    ctx.warnOnce('block-edge', line.line, 'edges to a nested block end on its first node');
    const first = (groupId: string): string | undefined =>
      [...graph.nodes.values()].find((node) => node.group === groupId)?.id ??
      [...graph.groups.values()]
        .filter((child) => child.parent === groupId)
        .map((child) => first(child.id))
        .find(Boolean);
    const target = first(id);
    if (!target) {
      ctx.warn(line.line, `block "${id}" is empty, so its edge was skipped`);
    }
    return target;
  }
  return undefined;
}

/** a line split at spaces outside brackets and quotes */
function tokens(text: string): string[] {
  const out: string[] = [];
  let current = '';
  let depth = 0;
  let quote = false;
  for (const char of text) {
    if (char === '"') {
      quote = !quote;
    } else if (!quote && '[({<'.includes(char)) {
      depth++;
    } else if (!quote && '])}>'.includes(char)) {
      depth = Math.max(0, depth - 1);
    }
    if (/\s/.test(char) && !quote && depth === 0) {
      if (current) {
        out.push(current);
      }
      current = '';
    } else {
      current += char;
    }
  }
  if (current) {
    out.push(current);
  }
  return out;
}

/** the column count: `columns n`, or every item in one row */
const cols = (block: Block): number =>
  block.columns ??
  Math.max(
    1,
    block.items.reduce((sum, item) => sum + item.span, 0),
  );

/** the narrowest cell that fits every item of the block */
function cellWidth(block: Block): number {
  const columns = cols(block);
  let cell = MIN_CELL;
  for (const item of block.items) {
    const span = Math.min(item.span, columns);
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
function place(block: Block, x: number, y: number, width: number, out: string[]): number {
  const columns = cols(block);
  const cell = (width - (columns - 1) * GAP) / columns;
  let col = 0;
  let top = y;
  let rowH = 0;
  for (const item of block.items) {
    const span = Math.min(item.span, columns);
    if (col + span > columns) {
      top += rowH + GAP;
      col = 0;
      rowH = 0;
    }
    const left = x + col * (cell + GAP);
    const itemWidth = span * cell + (span - 1) * GAP;
    if (item.kind === 'node') {
      const height = 36 + item.lines * LINE_H;
      out.push(`${item.id} at ${round(left)} ${round(top)} size ${round(itemWidth)} ${height}`);
      rowH = Math.max(rowH, height);
    } else if (item.kind === 'block') {
      const inner = place(item.block, left + PAD, top + PAD + HEADER, itemWidth - 2 * PAD, out);
      rowH = Math.max(rowH, inner + 2 * PAD + HEADER);
    } else {
      rowH = Math.max(rowH, 56);
    }
    col += span;
  }
  return top + rowH - y;
}

const round = (value: number): number => Math.round(value);
