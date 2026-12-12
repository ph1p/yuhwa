/**
 * Sankey diagrams as a panel:
 *
 *   sankey energy "Energy" {
 *     links: gradient
 *     unit: " TWh"
 *     Coal -> Electricity: 40
 *     Gas -> Electricity: 25
 *     Electricity -> Homes: 38
 *     Electricity, Industry, 27
 *     Electricity [amber]
 *   }
 *
 * A flow is `Source -> Target: value`, or a CSV row `Source,Target,value` as in
 * Mermaid (fields with commas in double quotes, `""` for a quote). A line with
 * just a name, `Name [color]`, colors that node (and fixes its place in the
 * order). `[color]` at the end of a flow colors that one link.
 *
 * Nodes fall into columns by the longest path from a source, stack in each
 * column and grow with their total (the larger of what flows in and out).
 * Links are ribbons as wide as their value. A flow that would close a loop is
 * dropped with a warning.
 *
 * Editors list the nodes (rename, color, remove, add a flow from it) and the
 * links (source, target, value, color, order); see `sankey-edit.ts`.
 *
 * Draggable part (`layout { energy size by 80 40 }`): the bottom right corner
 * makes the plot wider and taller.
 */
import type { YuhwaPlugin, PanelCtx, PanelKind, Box } from '../plugin.ts';
import {
  perPass,
  esc,
  f,
  inkColor,
  ramp,
  resolveColor,
  num,
  onlyColor,
  parseInline,
  plainText,
  segsW,
  tspans,
  nodeInk,
  splitTrailingProps,
} from '../plugin.ts';
import { editSankey, sankeyParts } from './sankey-edit.ts';
import { maxOf, partId, unquote, isComment, formatNumber, pick } from './shared.ts';

export interface SNode {
  name: string;
  id: string;
  tone?: string;
  /** body line of its `Name [color]` line, if any */
  line?: number;
}

export interface SLink {
  s: number;
  t: number;
  value: number;
  tone?: string;
  /** body lines of every flow that adds to it, the first one first */
  lines: number[];
}

export interface Sankey {
  nodes: SNode[];
  links: SLink[];
}

const ALIGNS = ['justify', 'left', 'right', 'center'] as const;
const LINK_MODES = ['source', 'target', 'gradient'];
const NUM = String.raw`-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?`;
/** `Source -> Target: value`; the `d` flag gives editors each part's place */
export const FLOW_RE: RegExp = new RegExp(String.raw`^(.+?)\s*-+>\s*(.+?)\s*:\s*(${NUM})\s*$`, 'id');
const NUM_RE = new RegExp(`^${NUM}$`, 'i');
export const NODE_HEAD_RE: RegExp = /^(\s*(?:"(?:[^"\\]|\\.)*"|[^"[\]]+?))(?:\s*\[([^\]]*)\])?(\s*)$/;
/** larger values would overflow sums and scaling to Infinity */
export const MAX_VALUE = 1e300;

/** one body line read on its own: a flow, a node line, or what is wrong with it */
export type Row =
  | { kind: 'flow'; src: string; dst: string; raw: string; tone?: string; csv: boolean }
  | { kind: 'node'; name: string; tone?: string }
  | { kind: 'bad'; msg: string };

/** a trimmed body line as a row; null for blanks and comments */
export function readRow(line: string): Row | null {
  if (!line || isComment(line)) {
    return null;
  }
  const [core, tail] = splitTrailingProps(line, onlyColor);
  const flow = core.match(FLOW_RE);
  if (flow) {
    return { kind: 'flow', src: unquote(flow[1]), dst: unquote(flow[2]), raw: flow[3], tone: tail.color, csv: false };
  }
  // a whole quoted name is a node, even with a comma in it
  if (core.includes(',') && !/^"(?:[^"\\]|\\.)*"$/.test(core.trim())) {
    const cells = csvFields(core);
    if (cells.length !== 3 || !NUM_RE.test(cells[2])) {
      return { kind: 'bad', msg: `sankey: cannot read "${line}" (expected "source,target,value")` };
    }
    return { kind: 'flow', src: cells[0], dst: cells[1], raw: cells[2], tone: tail.color, csv: true };
  }
  const name = unquote(core);
  if (!name || /\[|\]|->/.test(core)) {
    return {
      kind: 'bad',
      msg: `sankey: cannot read "${line}" (expected "Source -> Target: value" or "Name [color]")`,
    };
  }
  return { kind: 'node', name, tone: tail.color };
}

/** one CSV row: commas split fields, `"…"` quotes them, `""` is a quote inside quotes */
export function csvFields(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        current += char;
      }
    } else if (char === '"' && !current.trim()) {
      quoted = true;
      current = '';
    } else if (char === ',') {
      fields.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  fields.push(current.trim());
  return fields;
}

export function parseSankey(
  body: string[],
  _props: Record<string, string>,
  warn: (i: number, msg: string) => void,
): Sankey {
  const nodes: SNode[] = [];
  const byName = new Map<string, number>();
  const seen = new Set<string>();
  const node = (name: string) => {
    let index = byName.get(name);
    if (index === undefined) {
      index = nodes.length;
      byName.set(name, index);
      nodes.push({ name, id: partId(name, seen, `n${index + 1}`, /^(n\d+|size)$/) });
    }
    return index;
  };
  const links: SLink[] = [];
  // targets reachable from each node, to keep the graph free of loops
  const out = new Map<number, Set<number>>();
  const reaches = (from: number, to: number) => {
    const stack = [from];
    const visited = new Set<number>();
    while (stack.length) {
      const current = stack.pop()!;
      if (current === to) {
        return true;
      }
      if (visited.has(current)) {
        continue;
      }
      visited.add(current);
      for (const next of out.get(current) ?? []) {
        stack.push(next);
      }
    }
    return false;
  };
  /** a repeated source and target add to the first flow */
  const byPair = new Map<string, SLink>();
  const addLink = (i: number, src: string, dst: string, raw: string, tone?: string) => {
    const value = Number(raw);
    if (!src || !dst) {
      return warn(i, 'sankey: a flow needs a source and a target');
    }
    if (!(value > 0) || value > MAX_VALUE) {
      return warn(i, `sankey: "${raw.slice(0, 24)}" is not a positive number, flow skipped`);
    }
    const source = node(src);
    const target = node(dst);
    if (source === target || reaches(target, source)) {
      return warn(i, `sankey: "${src} -> ${dst}" would make a loop, flow skipped`);
    }
    const same = byPair.get(`${source}>${target}`);
    if (same) {
      same.value += value;
      same.tone = tone ?? same.tone;
      same.lines.push(i);
      return;
    }
    const link = { s: source, t: target, value, tone, lines: [i] };
    links.push(link);
    byPair.set(`${source}>${target}`, link);
    const targets = out.get(source) ?? new Set<number>();
    targets.add(target);
    out.set(source, targets);
  };
  body.forEach((raw, i) => {
    const row = readRow(raw.trim());
    if (!row) {
      return;
    }
    if (row.kind === 'bad') {
      return warn(i, row.msg);
    }
    if (row.kind === 'flow') {
      return addLink(i, row.src, row.dst, row.raw, row.tone);
    }
    const named = nodes[node(row.name)];
    named.tone = row.tone ?? named.tone;
    named.line ??= i;
  });
  return { nodes, links };
}

const geometry = perPass(function geometry(chart: Sankey, ctx: PanelCtx) {
  const { theme, measure, props } = ctx;
  const fs = ctx.fs * 0.88;
  const count = chart.nodes.length;
  const align = pick(props.align, ALIGNS, 'justify');
  const showValues = props.values !== 'hide';
  const unit = props.unit ?? '';
  const ins: number[][] = chart.nodes.map(() => []);
  const outs: number[][] = chart.nodes.map(() => []);
  chart.links.forEach((link, i) => {
    outs[link.s].push(i);
    ins[link.t].push(i);
  });
  const sum = (linkIds: number[]) => linkIds.reduce((total, i) => total + chart.links[i].value, 0);
  const value = chart.nodes.map((_, k) => Math.max(sum(ins[k]), sum(outs[k])));
  // depth: longest path from a source; height: longest path to a sink
  const depth = new Array<number>(count).fill(0);
  const height = new Array<number>(count).fill(0);
  // links only go forward in a topological order, so `count` relaxation rounds settle both
  for (let changed = true, round = 0; changed && round <= count; round++) {
    changed = false;
    for (const link of chart.links) {
      if (depth[link.t] < depth[link.s] + 1) {
        depth[link.t] = depth[link.s] + 1;
        changed = true;
      }
      if (height[link.s] < height[link.t] + 1) {
        height[link.s] = height[link.t] + 1;
        changed = true;
      }
    }
  }
  const last = maxOf(depth, 0);
  const col = chart.nodes.map((_, k) => {
    switch (align) {
      case 'left':
        return depth[k];
      case 'right':
        return last - height[k];
      case 'center':
        return ins[k].length || !outs[k].length
          ? depth[k]
          : Math.min(...outs[k].map((i) => depth[chart.links[i].t])) - 1;
      default:
        return outs[k].length ? depth[k] : last;
    }
  });
  const ncol = last + 1;
  const cols: number[][] = Array.from({ length: ncol }, () => []);
  chart.nodes.forEach((_, k) => cols[col[k]].push(k));

  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const gap = Math.max(2, num(props.gap, fs * 0.9));
  const nodeW = Math.max(2, num(props['node-width'], Math.round(fs * 0.7)));
  const most = maxOf(
    cols.map((column) => column.length),
    1,
  );
  const H = Math.max(fs * 6, Math.max(fs * 15, most * fs * 2.6) + size.y);
  const fit = Math.min(
    ...cols.map((column) => {
      const total = column.reduce((sumSoFar, k) => sumSoFar + value[k], 0);
      return total > 0 ? (H - (column.length - 1) * gap) / total : Infinity;
    }),
  );
  const scale = Number.isFinite(fit) && fit > 0 ? fit : 1;
  const h = value.map((nodeValue) => Math.max(1, nodeValue * scale));

  // labels: name in bold, then the total
  const names = chart.nodes.map((node) => parseInline(node.name));
  const nameW = names.map((segs) => segsW(segs, fs, theme.mono, measure, 600));
  const valText = value.map((nodeValue) => (showValues ? formatNumber(nodeValue, { unit }) : ''));
  const valW = valText.map((text) => (text ? measure(text, fs, 400, theme.mono) + fs * 0.4 : 0));
  const labelW = chart.nodes.map((_, i) => nameW[i] + valW[i]);
  const pad = fs * 0.5;
  const leftM =
    ncol > 1
      ? maxOf(
          cols[0].map((i) => labelW[i] + pad),
          0,
        )
      : 0;
  const rightM = maxOf(
    cols[ncol - 1].map((i) => labelW[i] + pad),
    0,
  );
  const inner = maxOf(
    cols.slice(1, -1).flatMap((column) => column.map((i) => labelW[i] + pad * 2)),
    0,
  );
  const colGap = Math.max(fs * 8, inner + fs * 2) + (ncol > 1 ? size.x / (ncol - 1) : 0);
  const x = col.map((column) => leftM + column * (nodeW + colGap));

  // order within each column: barycentre of the linked nodes, swept both ways
  const y = new Array<number>(count).fill(0);
  const stack = (column: number[]) => {
    const total = column.reduce((sumSoFar, i) => sumSoFar + h[i], 0) + (column.length - 1) * gap;
    let at = (H - total) / 2;
    for (const i of column) {
      y[i] = at;
      at += h[i] + gap;
    }
  };
  cols.forEach(stack);
  const mid = (i: number) => y[i] + h[i] / 2;
  const centre = (self: number, linkIds: number[], other: (link: SLink) => number) => {
    const weight = sum(linkIds);
    return weight > 0
      ? linkIds.reduce((total, i) => total + mid(other(chart.links[i])) * chart.links[i].value, 0) / weight
      : mid(self);
  };
  const resort = (column: number[], key: (i: number) => number) => {
    const keys = new Map(column.map((i) => [i, key(i)]));
    column.sort((a, b) => keys.get(a)! - keys.get(b)! || a - b);
    stack(column);
  };
  for (let pass = 0; pass < 6; pass++) {
    for (let c = 1; c < ncol; c++) {
      resort(cols[c], (i) => centre(i, ins[i], (link) => link.s));
    }
    for (let c = ncol - 2; c >= 0; c--) {
      resort(cols[c], (i) => centre(i, outs[i], (link) => link.t));
    }
  }

  // where each link leaves and enters: in the order of the node at the other end
  const sy = new Array<number>(chart.links.length).fill(0);
  const ty = new Array<number>(chart.links.length).fill(0);
  const w = chart.links.map((link) => link.value * scale);
  chart.nodes.forEach((_, i) => {
    let at = y[i];
    for (const linkIndex of [...outs[i]].sort((a, b) => mid(chart.links[a].t) - mid(chart.links[b].t) || a - b)) {
      sy[linkIndex] = at;
      at += w[linkIndex];
    }
    at = y[i];
    for (const linkIndex of [...ins[i]].sort((a, b) => mid(chart.links[a].s) - mid(chart.links[b].s) || a - b)) {
      ty[linkIndex] = at;
      at += w[linkIndex];
    }
  });
  const top = fs * 0.6;
  const width = leftM + ncol * nodeW + (ncol - 1) * colGap + rightM;
  return { fs, top, H, x, y, h, w, sy, ty, col, ncol, nodeW, names, valText, nameW, width, height: H + top * 2 };
});

function renderSankey(chart: Sankey, box: Box, ctx: PanelCtx): string {
  const theme = ctx.theme;
  const geom = geometry(chart, ctx);
  const ox = box.x;
  const oy = box.y + geom.top;
  const color = (k: number) => inkColor(ctx.series(k, chart.nodes[k].tone), theme, ramp('blue', 500)!);
  const ribbon = theme.dark ? 0.45 : 0.38;
  const mode = ctx.props.links ?? 'source';
  const fixed = ctx.props['link-color'] ? inkColor(ctx.props['link-color'], theme, theme.node.sub) : undefined;
  const defs: string[] = [];
  const out: string[] = [];
  const prefix = `${ctx.idPrefix ?? 'yw'}-sk-${Math.round(box.x)}-${Math.round(box.y)}`;
  chart.links.forEach((link, i) => {
    const x0 = ox + geom.x[link.s] + geom.nodeW;
    const x1 = ox + geom.x[link.t];
    const midX = (x0 + x1) / 2;
    const a0 = oy + geom.sy[i];
    const a1 = a0 + geom.w[i];
    const b0 = oy + geom.ty[i];
    const b1 = b0 + geom.w[i];
    let fill: string;
    if (link.tone) {
      fill = inkColor(link.tone, theme, theme.node.sub);
    } else if (fixed) {
      fill = fixed;
    } else if (mode === 'gradient') {
      const id = `${prefix}-${i}`;
      defs.push(
        `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f(x0)}" y1="0" x2="${f(x1)}" y2="0"><stop offset="0" stop-color="${color(link.s)}"/><stop offset="1" stop-color="${color(link.t)}"/></linearGradient>`,
      );
      fill = `url(#${id})`;
    } else {
      fill = color(mode === 'target' ? link.t : link.s);
    }
    const from = chart.nodes[link.s].name;
    const to = chart.nodes[link.t].name;
    out.push(
      `<path d="M${f(x0)},${f(a0)}C${f(midX)},${f(a0)} ${f(midX)},${f(b0)} ${f(x1)},${f(b0)}L${f(x1)},${f(b1)}C${f(midX)},${f(b1)} ${f(midX)},${f(a1)} ${f(x0)},${f(a1)}Z" fill="${fill}" fill-opacity="${ribbon}"><title>${esc(`${from} → ${to}: ${formatNumber(link.value, { unit: ctx.props.unit })}`)}</title></path>`,
    );
  });
  const ink = nodeInk(theme);
  // middle labels sit on the ribbons: a halo in the panel fill keeps them readable
  const halo = resolveColor(ctx.props.fill, theme, 50) ?? theme.group.fill;
  chart.nodes.forEach((_, k) => {
    out.push(
      `<rect x="${f(ox + geom.x[k])}" y="${f(oy + geom.y[k])}" width="${f(geom.nodeW)}" height="${f(geom.h[k])}" rx="1.5" fill="${color(k)}"/>`,
    );
  });
  chart.nodes.forEach((_, k) => {
    const first = geom.col[k] === 0 && geom.ncol > 1;
    const inside = geom.col[k] > 0 && geom.col[k] < geom.ncol - 1;
    const tx = first ? ox + geom.x[k] - geom.fs * 0.5 : ox + geom.x[k] + geom.nodeW + geom.fs * 0.5;
    const ty = oy + geom.y[k] + geom.h[k] / 2;
    const val = geom.valText[k]
      ? `<tspan font-weight="400" fill="${theme.node.sub}"> ${esc(geom.valText[k])}</tspan>`
      : '';
    const name = `<tspan font-weight="600">${tspans(geom.names[k], ink, theme)}</tspan>`;
    const stroke = inside
      ? ` stroke="${halo}" stroke-width="${f(geom.fs * 0.3)}" stroke-linejoin="round" paint-order="stroke"`
      : '';
    out.push(
      `<text x="${f(tx)}" y="${f(ty)}" dominant-baseline="central" text-anchor="${first ? 'end' : 'start'}" font-size="${f(geom.fs)}" fill="${theme.node.text}"${stroke} xml:space="preserve">${name}${val}</text>`,
    );
  });
  return (defs.length ? `<defs>${defs.join('')}</defs>` : '') + out.join('');
}

const SANKEY_EXAMPLE = `sankey energy "Energy" {
  unit: " TWh"

  Coal -> Electricity: 40
  Gas -> Electricity: 25
  Gas -> Heat: 18
  Solar -> Electricity: 12
  Electricity -> Homes: 30
  Electricity -> Industry: 32
  Electricity -> Losses: 15
  Heat -> Homes: 18
  Solar [#f59e0b]
}`;

function sankeyText(chart: Sankey, opts: { ascii: boolean }): string[] {
  const arrow = opts.ascii ? '->' : '→';
  const nodeName = (index: number) => plainText(chart.nodes[index].name);
  const out: string[] = [];
  chart.nodes.forEach((_, index) => {
    const inflow = chart.links.filter((link) => link.t === index).reduce((acc, link) => acc + link.value, 0);
    const flows = chart.links.filter((link) => link.s === index);
    const outflow = flows.reduce((acc, link) => acc + link.value, 0);
    out.push(`${nodeName(index)}  ${formatNumber(Math.max(inflow, outflow))}`);
    const width = maxOf(
      flows.map((link) => nodeName(link.t).length),
      0,
    );
    for (const link of flows) {
      out.push(`  ${arrow} ${nodeName(link.t).padEnd(width)}  ${formatNumber(link.value)}`);
    }
  });
  return out;
}

export const sankeyKind: PanelKind<Sankey> = {
  name: 'sankey',
  title: 'Sankey diagram',
  description: 'Flows between nodes, with band width set by the value.',
  guide:
    'one flow per line, `Source -> Target: value` or the Mermaid CSV row `Source,Target,value` (quote fields with commas); `Name [color]` colors a node; `[color]` after a flow colors that link. Columns follow the flows; loops are dropped.',
  layoutParts: '`size DX DY` makes the plot wider and taller',
  syntax: 'sankey id "Title" { links: gradient; Coal -> Power: 40; Power -> Homes: 30 }',
  parse: parseSankey,
  example: SANKEY_EXAMPLE,
  text: sankeyText,
  measure(chart, ctx) {
    if (!chart.nodes.length) {
      return { w: 0, h: 0 };
    }
    const geom = geometry(chart, ctx);
    return { w: geom.width, h: geom.height };
  },
  render: (chart, box, ctx) => (chart.nodes.length ? renderSankey(chart, box, ctx) : ''),
  options: {
    links: [...LINK_MODES],
    'link-color': 'color',
    align: [...ALIGNS],
    values: ['show', 'hide'],
    unit: 'text',
    'node-width': 'number',
    gap: 'number',
  },
  help: {
    links: 'link color: of the source node, the target node, or a gradient between them',
    'link-color': 'one color for every link, instead of `links`',
    align: 'which column nodes go to: sinks to the right (justify), as early or as late as possible, or centred',
    values: 'show each node total after its name',
    unit: 'appended to every value, e.g. " TWh" or "%"; a currency sign ($, €, £) goes in front',
    'node-width': 'width of the node bars in px',
    gap: 'space between nodes in one column in px',
  },
  parts: sankeyParts,
  editPart: editSankey,
  adds: 'link',
  handles(chart, box, ctx) {
    if (!chart.nodes.length) {
      return [];
    }
    const geom = geometry(chart, ctx);
    return [{ part: 'size', x: box.x + geom.width, y: box.y + geom.height, title: 'resize sankey' }];
  },
};

export const sankey: YuhwaPlugin = {
  name: 'sankey',
  description: 'Adds the sankey diagram panel.',
  panels: [sankeyKind],
};
