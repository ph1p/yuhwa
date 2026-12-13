import type { PanelCtx } from '../../plugin.ts';
import { perPass, num, parseInline, segsW } from '../../plugin.ts';
import { maxOf, formatNumber, pick } from '../shared.ts';
import { ALIGNS, type Sankey, type SLink } from './parse.ts';

/** Sizes and places of one sankey: a value per node (`x`, `y`, `h`, ...) or per link (`w`, `sy`, `ty`). */
export interface SankeyGeometry {
  fs: number;
  top: number;
  H: number;
  x: number[];
  y: number[];
  h: number[];
  w: number[];
  sy: number[];
  ty: number[];
  col: number[];
  ncol: number;
  nodeW: number;
  names: ReturnType<typeof parseInline>[];
  valText: string[];
  nameW: number[];
  width: number;
  height: number;
}

function computeGeometry(chart: Sankey, ctx: PanelCtx): SankeyGeometry {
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
}

export const geometry: (chart: Sankey, ctx: PanelCtx) => SankeyGeometry = perPass(computeGeometry);
