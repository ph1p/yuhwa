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
 * just a name, `Name [color]`, colours that node (and fixes its place in the
 * order). `[color]` at the end of a flow colours that one link.
 *
 * Nodes fall into columns by the longest path from a source, stack in each
 * column and grow with their total (the larger of what flows in and out).
 * Links are ribbons as wide as their value. A flow that would close a loop is
 * dropped with a warning.
 *
 * Editors list the nodes (rename, colour, remove, add a flow from it) and the
 * links (source, target, value, colour, order); see `sankey-edit.ts`.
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
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        cur += c;
      }
    } else if (c === '"' && !cur.trim()) {
      quoted = true;
      cur = '';
    } else if (c === ',') {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += c;
    }
  }
  out.push(cur.trim());
  return out;
}

export function parseSankey(
  body: string[],
  _props: Record<string, string>,
  warn: (i: number, msg: string) => void,
): Sankey {
  const nodes: SNode[] = [];
  const byName = new Map<string, number>();
  const seen = new Set<string>();
  const node = (name: string): number => {
    let k = byName.get(name);
    if (k === undefined) {
      k = nodes.length;
      byName.set(name, k);
      nodes.push({ name, id: partId(name, seen, `n${k + 1}`, /^(n\d+|size)$/) });
    }
    return k;
  };
  const links: SLink[] = [];
  // targets reachable from each node, to keep the graph free of loops
  const out = new Map<number, Set<number>>();
  const reaches = (from: number, to: number): boolean => {
    const stack = [from];
    const visited = new Set<number>();
    while (stack.length) {
      const k = stack.pop()!;
      if (k === to) {
        return true;
      }
      if (visited.has(k)) {
        continue;
      }
      visited.add(k);
      for (const n of out.get(k) ?? []) {
        stack.push(n);
      }
    }
    return false;
  };
  /** a repeated source and target add to the first flow */
  const byPair = new Map<string, (typeof links)[number]>();
  const addLink = (i: number, src: string, dst: string, raw: string, tone?: string) => {
    const value = Number(raw);
    if (!src || !dst) {
      return warn(i, 'sankey: a flow needs a source and a target');
    }
    if (!(value > 0) || value > MAX_VALUE) {
      return warn(i, `sankey: "${raw.slice(0, 24)}" is not a positive number, flow skipped`);
    }
    const s = node(src);
    const t = node(dst);
    if (s === t || reaches(t, s)) {
      return warn(i, `sankey: "${src} -> ${dst}" would make a loop, flow skipped`);
    }
    const same = byPair.get(`${s}>${t}`);
    if (same) {
      same.value += value;
      same.tone = tone ?? same.tone;
      same.lines.push(i);
      return;
    }
    const link = { s, t, value, tone, lines: [i] };
    links.push(link);
    byPair.set(`${s}>${t}`, link);
    const set = out.get(s) ?? new Set<number>();
    set.add(t);
    out.set(s, set);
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
    const n = nodes[node(row.name)];
    n.tone = row.tone ?? n.tone;
    n.line ??= i;
  });
  return { nodes, links };
}

const geometry = perPass(function geometry(s: Sankey, ctx: PanelCtx) {
  const { theme: T, measure, props } = ctx;
  const fs = ctx.fs * 0.88;
  const n = s.nodes.length;
  const align = pick(props.align, ALIGNS, 'justify');
  const showValues = props.values !== 'hide';
  const unit = props.unit ?? '';
  const ins: number[][] = s.nodes.map(() => []);
  const outs: number[][] = s.nodes.map(() => []);
  s.links.forEach((l, i) => {
    outs[l.s].push(i);
    ins[l.t].push(i);
  });
  const sum = (ls: number[]) => ls.reduce((a, i) => a + s.links[i].value, 0);
  const value = s.nodes.map((_, k) => Math.max(sum(ins[k]), sum(outs[k])));
  // depth: longest path from a source; height: longest path to a sink
  const depth = new Array<number>(n).fill(0);
  const height = new Array<number>(n).fill(0);
  // links only go forward in a topological order, so n relaxation rounds settle both
  for (let changed = true, round = 0; changed && round <= n; round++) {
    changed = false;
    for (const l of s.links) {
      if (depth[l.t] < depth[l.s] + 1) {
        depth[l.t] = depth[l.s] + 1;
        changed = true;
      }
      if (height[l.s] < height[l.t] + 1) {
        height[l.s] = height[l.t] + 1;
        changed = true;
      }
    }
  }
  const last = maxOf(depth, 0);
  const col = s.nodes.map((_, k) => {
    switch (align) {
      case 'left':
        return depth[k];
      case 'right':
        return last - height[k];
      case 'center':
        return ins[k].length || !outs[k].length ? depth[k] : Math.min(...outs[k].map((i) => depth[s.links[i].t])) - 1;
      default:
        return outs[k].length ? depth[k] : last;
    }
  });
  const ncol = last + 1;
  const cols: number[][] = Array.from({ length: ncol }, () => []);
  s.nodes.forEach((_, k) => cols[col[k]].push(k));

  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const gap = Math.max(2, num(props.gap, fs * 0.9));
  const nodeW = Math.max(2, num(props['node-width'], Math.round(fs * 0.7)));
  const most = maxOf(
    cols.map((c) => c.length),
    1,
  );
  const H = Math.max(fs * 6, Math.max(fs * 15, most * fs * 2.6) + size.y);
  const ky = Math.min(
    ...cols.map((c) => {
      const total = c.reduce((a, k) => a + value[k], 0);
      return total > 0 ? (H - (c.length - 1) * gap) / total : Infinity;
    }),
  );
  const k = Number.isFinite(ky) && ky > 0 ? ky : 1;
  const h = value.map((v) => Math.max(1, v * k));

  // labels: name in bold, then the total
  const names = s.nodes.map((nd) => parseInline(nd.name));
  const nameW = names.map((segs) => segsW(segs, fs, T.mono, measure, 600));
  const valText = value.map((v) => (showValues ? formatNumber(v, { unit }) : ''));
  const valW = valText.map((t) => (t ? measure(t, fs, 400, T.mono) + fs * 0.4 : 0));
  const labelW = s.nodes.map((_, i) => nameW[i] + valW[i]);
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
    cols.slice(1, -1).flatMap((c) => c.map((i) => labelW[i] + pad * 2)),
    0,
  );
  const colGap = Math.max(fs * 8, inner + fs * 2) + (ncol > 1 ? size.x / (ncol - 1) : 0);
  const x = col.map((c) => leftM + c * (nodeW + colGap));

  // order within each column: barycentre of the linked nodes, swept both ways
  const y = new Array<number>(n).fill(0);
  const stack = (c: number[]) => {
    const total = c.reduce((a, i) => a + h[i], 0) + (c.length - 1) * gap;
    let at = (H - total) / 2;
    for (const i of c) {
      y[i] = at;
      at += h[i] + gap;
    }
  };
  cols.forEach(stack);
  const mid = (i: number) => y[i] + h[i] / 2;
  const centre = (k0: number, ls: number[], other: (l: SLink) => number) => {
    const w = sum(ls);
    return w > 0 ? ls.reduce((a, i) => a + mid(other(s.links[i])) * s.links[i].value, 0) / w : mid(k0);
  };
  const resort = (c: number[], key: (i: number) => number) => {
    const keys = new Map(c.map((i) => [i, key(i)]));
    c.sort((a, b) => keys.get(a)! - keys.get(b)! || a - b);
    stack(c);
  };
  for (let it = 0; it < 6; it++) {
    for (let c = 1; c < ncol; c++) {
      resort(cols[c], (i) => centre(i, ins[i], (l) => l.s));
    }
    for (let c = ncol - 2; c >= 0; c--) {
      resort(cols[c], (i) => centre(i, outs[i], (l) => l.t));
    }
  }

  // where each link leaves and enters: in the order of the node at the other end
  const sy = new Array<number>(s.links.length).fill(0);
  const ty = new Array<number>(s.links.length).fill(0);
  const w = s.links.map((l) => l.value * k);
  s.nodes.forEach((_, i) => {
    let at = y[i];
    for (const li of [...outs[i]].sort((a, b) => mid(s.links[a].t) - mid(s.links[b].t) || a - b)) {
      sy[li] = at;
      at += w[li];
    }
    at = y[i];
    for (const li of [...ins[i]].sort((a, b) => mid(s.links[a].s) - mid(s.links[b].s) || a - b)) {
      ty[li] = at;
      at += w[li];
    }
  });
  const top = fs * 0.6;
  const width = leftM + ncol * nodeW + (ncol - 1) * colGap + rightM;
  return { fs, top, H, x, y, h, w, sy, ty, col, ncol, nodeW, names, valText, nameW, width, height: H + top * 2 };
});

function renderSankey(s: Sankey, box: Box, ctx: PanelCtx): string {
  const T = ctx.theme;
  const G = geometry(s, ctx);
  const ox = box.x;
  const oy = box.y + G.top;
  const color = (k: number) => inkColor(ctx.series(k, s.nodes[k].tone), T, ramp('blue', 500)!);
  const ribbon = T.dark ? 0.45 : 0.38;
  const mode = ctx.props.links ?? 'source';
  const fixed = ctx.props['link-color'] ? inkColor(ctx.props['link-color'], T, T.node.sub) : undefined;
  const defs: string[] = [];
  const out: string[] = [];
  const pfx = `${ctx.idPrefix ?? 'yw'}-sk-${Math.round(box.x)}-${Math.round(box.y)}`;
  s.links.forEach((l, i) => {
    const x0 = ox + G.x[l.s] + G.nodeW;
    const x1 = ox + G.x[l.t];
    const c = (x0 + x1) / 2;
    const a0 = oy + G.sy[i];
    const a1 = a0 + G.w[i];
    const b0 = oy + G.ty[i];
    const b1 = b0 + G.w[i];
    let fill: string;
    if (l.tone) {
      fill = inkColor(l.tone, T, T.node.sub);
    } else if (fixed) {
      fill = fixed;
    } else if (mode === 'gradient') {
      const id = `${pfx}-${i}`;
      defs.push(
        `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f(x0)}" y1="0" x2="${f(x1)}" y2="0"><stop offset="0" stop-color="${color(l.s)}"/><stop offset="1" stop-color="${color(l.t)}"/></linearGradient>`,
      );
      fill = `url(#${id})`;
    } else {
      fill = color(mode === 'target' ? l.t : l.s);
    }
    const from = s.nodes[l.s].name;
    const to = s.nodes[l.t].name;
    out.push(
      `<path d="M${f(x0)},${f(a0)}C${f(c)},${f(a0)} ${f(c)},${f(b0)} ${f(x1)},${f(b0)}L${f(x1)},${f(b1)}C${f(c)},${f(b1)} ${f(c)},${f(a1)} ${f(x0)},${f(a1)}Z" fill="${fill}" fill-opacity="${ribbon}"><title>${esc(`${from} → ${to}: ${formatNumber(l.value, { unit: ctx.props.unit })}`)}</title></path>`,
    );
  });
  const ink = nodeInk(T);
  // middle labels sit on the ribbons: a halo in the panel fill keeps them readable
  const halo = resolveColor(ctx.props.fill, T, 50) ?? T.group.fill;
  s.nodes.forEach((_, k) => {
    out.push(
      `<rect x="${f(ox + G.x[k])}" y="${f(oy + G.y[k])}" width="${f(G.nodeW)}" height="${f(G.h[k])}" rx="1.5" fill="${color(k)}"/>`,
    );
  });
  s.nodes.forEach((_, k) => {
    const first = G.col[k] === 0 && G.ncol > 1;
    const inside = G.col[k] > 0 && G.col[k] < G.ncol - 1;
    const tx = first ? ox + G.x[k] - G.fs * 0.5 : ox + G.x[k] + G.nodeW + G.fs * 0.5;
    const ty = oy + G.y[k] + G.h[k] / 2;
    const val = G.valText[k] ? `<tspan font-weight="400" fill="${T.node.sub}"> ${esc(G.valText[k])}</tspan>` : '';
    const name = `<tspan font-weight="600">${tspans(G.names[k], ink, T)}</tspan>`;
    const stroke = inside
      ? ` stroke="${halo}" stroke-width="${f(G.fs * 0.3)}" stroke-linejoin="round" paint-order="stroke"`
      : '';
    out.push(
      `<text x="${f(tx)}" y="${f(ty)}" dominant-baseline="central" text-anchor="${first ? 'end' : 'start'}" font-size="${f(G.fs)}" fill="${T.node.text}"${stroke} xml:space="preserve">${name}${val}</text>`,
    );
  });
  return (defs.length ? `<defs>${defs.join('')}</defs>` : '') + out.join('');
}

export const sankeyKind: PanelKind<Sankey> = {
  name: 'sankey',
  guide:
    'one flow per line, `Source -> Target: value` or the Mermaid CSV row `Source,Target,value` (quote fields with commas); `Name [color]` colours a node; `[color]` after a flow colours that link. Columns follow the flows; loops are dropped.',
  layoutParts: '`size DX DY` makes the plot wider and taller',
  syntax: 'sankey id "Title" { links: gradient; Coal -> Power: 40; Power -> Homes: 30 }',
  parse: parseSankey,
  measure(s, ctx) {
    if (!s.nodes.length) {
      return { w: 0, h: 0 };
    }
    const G = geometry(s, ctx);
    return { w: G.width, h: G.height };
  },
  render: (s, box, ctx) => (s.nodes.length ? renderSankey(s, box, ctx) : ''),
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
    links: 'link colour: of the source node, the target node, or a gradient between them',
    'link-color': 'one colour for every link, instead of `links`',
    align: 'which column nodes go to: sinks to the right (justify), as early or as late as possible, or centred',
    values: 'show each node total after its name',
    unit: 'appended to every value, e.g. " TWh" or "%"; a currency sign ($, €, £) goes in front',
    'node-width': 'width of the node bars in px',
    gap: 'space between nodes in one column in px',
  },
  parts: sankeyParts,
  editPart: editSankey,
  adds: 'link',
  handles(s, box, ctx) {
    if (!s.nodes.length) {
      return [];
    }
    const G = geometry(s, ctx);
    return [{ part: 'size', x: box.x + G.width, y: box.y + G.height, title: 'resize sankey' }];
  },
};

export const sankey: YuhwaPlugin = {
  name: 'sankey',
  panels: [sankeyKind],
};
