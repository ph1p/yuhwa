/** Wardley map geometry and drawing. */
import type { Box, PanelCtx, Point, Seg } from '../../plugin.ts';
import {
  esc,
  f,
  inkColor,
  nodeInk,
  parseInline,
  perPass,
  ramp,
  renderHead,
  segsW,
  startMeasure,
  tspans,
} from '../../plugin.ts';
import type { WNode, Wardley } from './parse.ts';
import { paper } from '../shared.ts';

interface Placed {
  x: number;
  y: number;
  /** label box: left, middle y, width */
  lx: number;
  ly: number;
  lw: number;
  anchor: 'start' | 'middle';
}

export interface Geometry {
  fs: number;
  lfs: number;
  /** component radius */
  r: number;
  /** the plot size */
  W: number;
  H: number;
  pipeH: number;
  /** where the plot starts inside the content box */
  left: number;
  top: number;
  bottom: number;
  pos: Map<string, Placed>;
  evolved: { name: string; evo: number; line: number; x: number; y: number; lw: number }[];
  /** notes and forces, in plot coordinates with any drag offset */
  notePos: Point[];
  forcePos: Point[];
  noteW: number[];
  forceW: number;
  listFs: number;
  listPad: number;
  /** the annotation list's lines, parsed once for measuring and drawing */
  list: Seg[][];
  listW: number;
  listH: number;
  w: number;
  h: number;
}

export const geometry: (data: Wardley, ctx: PanelCtx) => Geometry = perPass(function geometry(
  data: Wardley,
  ctx: PanelCtx,
): Geometry {
  const { measure } = ctx;
  const fs = ctx.fs * 0.85;
  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const W = Math.max(fs * 24, fs * 46 + size.x);
  const H = Math.max(fs * 16, fs * 28 + size.y);
  const r = fs * 0.42;
  const lfs = fs * 0.85;
  const left = fs * 2.2;
  const pipeH = r * 2 + fs * 0.6;
  const byName = new Map(data.nodes.map((node) => [node.name, node]));
  const offsetOf = (part: { id: string }): Point => ctx.offsets[part.id] ?? { x: 0, y: 0 };
  const pos = new Map<string, Placed>();
  for (const node of data.nodes) {
    const parent = node.pipeline ? byName.get(node.pipeline) : undefined;
    const offset = offsetOf(node);
    let x = node.evo * W + offset.x;
    let y = (1 - node.vis) * H + offset.y;
    if (parent) {
      const parentOffset = offsetOf(parent);
      y = (1 - parent.vis) * H + parentOffset.y + r + fs * 0.3 + pipeH / 2;
      x = node.evo * W + offset.x;
    }
    const lw = segsW(
      parseInline(node.name),
      node.kind === 'anchor' ? fs : lfs,
      ctx.theme.mono,
      measure,
      node.kind === 'anchor' ? 700 : 400,
    );
    if (node.kind === 'anchor') {
      pos.set(node.name, { x, y, lx: x, ly: y, lw, anchor: 'middle' });
    } else if (node.label) {
      pos.set(node.name, { x, y, lx: x + node.label.x, ly: y + node.label.y, lw, anchor: 'start' });
    } else if (parent) {
      // inside a pipeline the label goes under the box
      pos.set(node.name, { x, y, lx: x, ly: y + pipeH / 2 + lfs * 0.8, lw, anchor: 'middle' });
    } else {
      // an inertia bar sits right of the circle: the label moves past it
      const halo = node.decorators.some(
        (decorator) => decorator === 'build' || decorator === 'buy' || decorator === 'outsource',
      );
      const dx = (halo ? r * 2.1 : r) + fs * (node.decorators.includes('inertia') ? 1.1 : 0.3);
      pos.set(node.name, { x, y, lx: x + dx, ly: y - r - lfs * 0.35, lw, anchor: 'start' });
    }
  }
  // labels under one pipeline box drop a line when they would touch
  for (const pipeline of data.pipelines) {
    const kids = data.nodes
      .filter((node) => node.pipeline === pipeline.parent && !node.label)
      .map((node) => pos.get(node.name)!)
      .sort((a, b) => a.x - b.x);
    const rows: number[] = [];
    for (const kid of kids) {
      let row = rows.findIndex((right) => kid.lx - kid.lw / 2 > right + fs * 0.5);
      if (row < 0) {
        row = rows.length;
        rows.push(0);
      }
      rows[row] = kid.lx + kid.lw / 2;
      kid.ly += row * lfs * 1.25;
    }
  }
  const evolved = data.evolves.map((evolve) => {
    const place = pos.get(evolve.name)!;
    const lw = segsW(parseInline(evolve.name), lfs, ctx.theme.mono, measure);
    return { ...evolve, x: evolve.evo * W + offsetOf(evolve).x, y: place.y, lw };
  });
  // how far labels and notes reach past the plot, so the panel grows to hold them
  let minX = 0;
  let maxX = W;
  let minY = 0;
  const reach = (leftEdge: number, rightEdge: number, top: number) => {
    minX = Math.min(minX, leftEdge);
    maxX = Math.max(maxX, rightEdge);
    minY = Math.min(minY, top);
  };
  for (const place of pos.values()) {
    const labelLeft = place.anchor === 'middle' ? place.lx - place.lw / 2 : place.lx;
    reach(labelLeft, labelLeft + place.lw, place.ly - lfs);
  }
  for (const evolve of evolved) {
    reach(evolve.x, evolve.x + r + fs * 0.3 + evolve.lw, evolve.y - r - lfs * 1.35);
  }
  const at = (part: { id: string; vis: number; evo: number }): Point => {
    const offset = offsetOf(part);
    return { x: part.evo * W + offset.x, y: (1 - part.vis) * H + offset.y };
  };
  const notePos = data.notes.map(at);
  const forcePos = data.forces.map(at);
  const noteW = data.notes.map((note) => segsW(parseInline(note.text), lfs, ctx.theme.mono, measure, 600));
  notePos.forEach((point, k) => reach(point.x, point.x + noteW[k], point.y - lfs));
  const forceW = fs * 4;
  data.forces.forEach((force, k) => {
    const half = Math.max(forceW, measure(force.text, lfs, 400, ctx.theme.mono)) / 2;
    reach(forcePos[k].x - half, forcePos[k].x + half, forcePos[k].y - fs);
  });
  // the annotation list: at its place, or under the axis
  const listFs = fs * 0.8;
  const listPad = listFs;
  const list = data.annotations.map((annotation) => parseInline(`${annotation.n}. ${annotation.text}`));
  // the text is left-aligned: measure it with room for a fallback font
  const listMeasure = startMeasure(measure);
  const textW = Math.max(0, ...list.map((segs) => segsW(segs, listFs, ctx.theme.mono, listMeasure)));
  const listW = textW + listPad * 2;
  const listH = data.annotations.length ? data.annotations.length * listFs * 1.4 + fs * 0.8 : 0;
  if (data.annotationsAt) {
    const ax = data.annotationsAt[1] * W;
    reach(ax, ax + listW, (1 - data.annotationsAt[0]) * H);
  }
  const padL = Math.max(0, -minX) + fs * 0.4;
  const padT = Math.max(0, -minY) + fs * 0.4;
  const bottom = fs * 3.2;
  const below = data.annotations.length && !data.annotationsAt ? listH + fs * 0.6 : 0;
  return {
    fs,
    lfs,
    r,
    W,
    H,
    pipeH,
    left: left + padL,
    top: padT,
    bottom,
    pos,
    evolved,
    notePos,
    forcePos,
    noteW,
    forceW,
    listFs,
    listPad,
    list,
    listW,
    listH,
    w: left + padL + maxX + fs * 0.4,
    h: padT + H + bottom + below,
  };
});

/** a filled arrow head at `to`, pointing away from `from` */
function head(from: Point, to: Point, size: number, fill: string): string {
  return renderHead(to, Math.atan2(to.y - from.y, to.x - from.x), 'arrow', fill, 1, size);
}

/** where a line towards `to` leaves the shape at `point`, `distance` from it */
function trim(point: Point, to: Point, distance: number): Point {
  const len = Math.hypot(to.x - point.x, to.y - point.y) || 1;
  return { x: point.x + ((to.x - point.x) / len) * distance, y: point.y + ((to.y - point.y) / len) * distance };
}

export function renderWardley(data: Wardley, box: Box, ctx: PanelCtx): string {
  const theme = ctx.theme;
  const layout = geometry(data, ctx);
  const { fs, lfs, r, W, H } = layout;
  const ox = box.x + layout.left;
  const oy = box.y + layout.top;
  const X = (x: number) => ox + x;
  const Y = (y: number) => oy + y;
  const ink = nodeInk(theme);
  const line = theme.node.sub;
  const red = inkColor('red', theme, '#d33');
  const bg = paper(theme);
  const out: string[] = [];

  // frame, stage dividers, axes
  out.push(
    `<rect x="${f(X(0))}" y="${f(Y(0))}" width="${f(W)}" height="${f(H)}" fill="${theme.group.fill}" stroke="none"/>`,
  );
  let prev = 0;
  for (const stage of data.stages) {
    const x0 = prev * W;
    const x1 = stage.end * W;
    if (stage.end < 1 && data.style.grid) {
      out.push(
        `<path d="M${f(X(x1))},${f(Y(0))}V${f(Y(H))}" stroke="${theme.node.sub}" stroke-opacity="0.45" stroke-width="1" stroke-dasharray="4 4"/>`,
      );
    }
    out.push(
      `<text x="${f(X((x0 + x1) / 2))}" y="${f(Y(H) + fs * 0.85)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 0.8)}" fill="${theme.node.sub}">${esc(stage.label)}</text>`,
    );
    prev = stage.end;
  }
  const axis = theme.node.text;
  out.push(
    `<path d="M${f(X(0))},${f(Y(0))}V${f(Y(H))}H${f(X(W))}" fill="none" stroke="${axis}" stroke-width="1.5"/>`,
    head({ x: X(0), y: Y(H) }, { x: X(W) + fs * 0.4, y: Y(H) }, fs * 0.55, axis),
    head({ x: X(0), y: Y(H) }, { x: X(0), y: Y(0) - fs * 0.4 }, fs * 0.55, axis),
  );
  if (data.style.xLabel) {
    out.push(
      `<text x="${f(X(W))}" y="${f(Y(H) + fs * 2.2)}" dominant-baseline="central" text-anchor="end" font-size="${f(fs * 0.85)}" font-weight="700" fill="${axis}">${esc(data.style.xLabel)}</text>`,
    );
  }
  const axisX = X(0) - fs * 0.9;
  const rotated = (y: number, content: string, anchor: string, bold = false) =>
    `<text x="${f(axisX)}" y="${f(y)}" dominant-baseline="central" text-anchor="${anchor}" font-size="${f(fs * 0.8)}"${bold ? ' font-weight="700"' : ''} fill="${bold ? axis : theme.node.sub}" transform="rotate(-90 ${f(axisX)} ${f(y)})">${content}</text>`;
  out.push(rotated(Y(0), 'Visible', 'end'), rotated(Y(H), 'Invisible', 'start'));
  if (data.style.yLabel) {
    out.push(rotated(Y(H / 2), esc(data.style.yLabel), 'middle', true));
  }

  // pipelines: a box under the parent holding its components
  for (const pipeline of data.pipelines) {
    const parent = layout.pos.get(pipeline.parent)!;
    const kids = data.nodes
      .filter((node) => node.pipeline === pipeline.parent)
      .map((node) => layout.pos.get(node.name)!.x);
    const lo = pipeline.span ? pipeline.span[0] * W : Math.min(parent.x, ...kids) - r * 2.5;
    const hi = pipeline.span ? pipeline.span[1] * W : Math.max(parent.x, ...kids) + r * 2.5;
    const top = parent.y + r + fs * 0.3;
    out.push(
      `<path d="M${f(X(parent.x))},${f(Y(parent.y + r))}V${f(Y(top))}" stroke="${line}" stroke-width="1"/>`,
      `<rect x="${f(X(lo))}" y="${f(Y(top))}" width="${f(hi - lo)}" height="${f(layout.pipeH)}" fill="${bg}" stroke="${axis}" stroke-width="1.2"/>`,
    );
  }

  // links under the components
  const edge = (node: WNode) => (node.kind === 'anchor' ? fs * 0.75 : r + 1);
  const byName = new Map(data.nodes.map((node) => [node.name, node]));
  for (const link of data.links) {
    const from = layout.pos.get(link.from)!;
    const to = layout.pos.get(link.to)!;
    const fromPoint = { x: X(from.x), y: Y(from.y) };
    const toPoint = { x: X(to.x), y: Y(to.y) };
    const start = trim(fromPoint, toPoint, edge(byName.get(link.from)!));
    const end = trim(toPoint, fromPoint, edge(byName.get(link.to)!));
    const flow = link.arrow !== 'none';
    const color = flow ? inkColor('blue', theme, theme.accent) : line;
    out.push(
      `<path d="M${f(start.x)},${f(start.y)}L${f(end.x)},${f(end.y)}" stroke="${color}" stroke-width="${flow ? 2 : 1}"${link.dashed ? ' stroke-dasharray="5 4"' : ''}${flow ? ' stroke-opacity="0.8"' : ''}/>`,
    );
    if (link.arrow === 'to' || link.arrow === 'both') {
      out.push(head(start, end, fs * 0.6, color));
    }
    if (link.arrow === 'from' || link.arrow === 'both') {
      out.push(head(end, start, fs * 0.6, color));
    }
    if (link.label) {
      out.push(
        `<text x="${f((start.x + end.x) / 2 + fs * 0.3)}" y="${f((start.y + end.y) / 2 - fs * 0.5)}" dominant-baseline="central" font-size="${f(fs * 0.75)}" fill="${theme.node.sub}" xml:space="preserve">${tspans(parseInline(link.label), { ...ink, text: theme.node.sub }, theme)}</text>`,
      );
    }
  }

  // evolve: a red dashed arrow to a ghost of the component
  for (const evolve of layout.evolved) {
    const place = layout.pos.get(evolve.name)!;
    const origin = { x: X(place.x), y: Y(place.y) };
    const ghost = { x: X(evolve.x), y: Y(evolve.y) };
    const start = trim(origin, ghost, r + 2);
    const end = trim(ghost, origin, r + 2);
    out.push(
      `<path d="M${f(start.x)},${f(start.y)}L${f(end.x)},${f(end.y)}" stroke="${red}" stroke-width="1.5" stroke-dasharray="5 4"/>`,
      head(start, end, fs * 0.55, red),
      `<circle cx="${f(ghost.x)}" cy="${f(ghost.y)}" r="${f(r)}" fill="${bg}" stroke="${red}" stroke-width="1.5"/>`,
      `<text x="${f(ghost.x + r + fs * 0.3)}" y="${f(ghost.y - r - lfs * 0.35)}" dominant-baseline="central" font-size="${f(lfs)}" xml:space="preserve">${tspans(parseInline(evolve.name), { ...ink, text: red }, theme)}</text>`,
    );
  }

  // components and anchors
  for (const node of data.nodes) {
    const place = layout.pos.get(node.name)!;
    const cx = X(place.x);
    const cy = Y(place.y);
    const stroke = inkColor(node.tone, theme, axis);
    if (node.kind === 'anchor') {
      out.push(
        `<text x="${f(cx)}" y="${f(cy)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs)}" font-weight="700" xml:space="preserve">${tspans(parseInline(node.name), { ...ink, text: stroke }, theme)}</text>`,
      );
      continue;
    }
    const decoRadius = r * 2.1;
    for (const decorator of node.decorators) {
      const soft =
        (node.tone && theme.tone(node.tone)?.fill) || ramp('slate', theme.dark ? 800 : 200) || theme.group.stroke;
      const deco = `fill="${soft}" stroke="${line}" stroke-width="1"`;
      if (decorator === 'build') {
        out.push(
          `<path d="M${f(cx)},${f(cy - decoRadius)}L${f(cx + decoRadius * 0.95)},${f(cy + decoRadius * 0.6)}H${f(cx - decoRadius * 0.95)}Z" ${deco}/>`,
        );
      } else if (decorator === 'buy') {
        out.push(
          `<path d="M${f(cx)},${f(cy - decoRadius)}L${f(cx + decoRadius)},${f(cy)}L${f(cx)},${f(cy + decoRadius)}L${f(cx - decoRadius)},${f(cy)}Z" ${deco}/>`,
        );
      } else if (decorator === 'outsource') {
        const half = decoRadius * 0.8;
        out.push(
          `<rect x="${f(cx - half)}" y="${f(cy - half)}" width="${f(half * 2)}" height="${f(half * 2)}" ${deco}/>`,
        );
      } else if (decorator === 'inertia') {
        const ix = cx + r + fs * 0.6;
        out.push(
          `<path d="M${f(ix)},${f(cy - r * 1.8)}V${f(cy + r * 1.8)}" stroke="${axis}" stroke-width="${f(fs * 0.3)}"/>`,
        );
      }
    }
    if (node.decorators.includes('market')) {
      const marketRadius = r * 1.6;
      out.push(
        `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(marketRadius)}" fill="${bg}" stroke="${stroke}" stroke-width="1.5"/>`,
      );
      for (let k = 0; k < 3; k++) {
        const angle = -Math.PI / 2 + (k * Math.PI * 2) / 3;
        out.push(
          `<circle cx="${f(cx + Math.cos(angle) * marketRadius * 0.48)}" cy="${f(cy + Math.sin(angle) * marketRadius * 0.48)}" r="${f(marketRadius * 0.24)}" fill="${stroke}"/>`,
        );
      }
    } else {
      out.push(
        `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="${data.style.filled ? stroke : bg}" stroke="${stroke}" stroke-width="1.5"/>`,
      );
    }
    out.push(
      `<text x="${f(X(place.lx))}" y="${f(Y(place.ly))}" dominant-baseline="central" text-anchor="${place.anchor}" font-size="${f(lfs)}" xml:space="preserve">${tspans(parseInline(node.name), { ...ink, text: inkColor(node.tone, theme, theme.node.text) }, theme)}</text>`,
    );
  }

  // accelerators and deaccelerators: a block arrow pointing right or left
  data.forces.forEach((force, k) => {
    const cx = X(layout.forcePos[k].x);
    const cy = Y(layout.forcePos[k].y);
    const halfLength = layout.forceW / 2;
    const halfHeight = fs * 0.45;
    const dir = force.kind === 'accelerator' ? 1 : -1;
    const tip = cx + halfLength * dir;
    const neck = cx + halfLength * 0.35 * dir;
    out.push(
      `<path d="M${f(cx - halfLength * dir)},${f(cy - halfHeight)}H${f(neck)}V${f(cy - halfHeight * 1.8)}L${f(tip)},${f(cy)}L${f(neck)},${f(cy + halfHeight * 1.8)}V${f(cy + halfHeight)}H${f(cx - halfLength * dir)}Z" fill="${theme.group.fill}" stroke="${axis}" stroke-width="1.2"/>`,
      `<text x="${f(cx)}" y="${f(cy + halfHeight * 1.8 + lfs * 0.8)}" dominant-baseline="central" text-anchor="middle" font-size="${f(lfs)}" fill="${theme.node.text}">${esc(force.text)}</text>`,
    );
  });

  data.notes.forEach((note, k) => {
    out.push(
      `<text x="${f(X(layout.notePos[k].x))}" y="${f(Y(layout.notePos[k].y))}" dominant-baseline="central" font-size="${f(lfs)}" font-weight="600" xml:space="preserve">${tspans(parseInline(note.text), ink, theme)}</text>`,
    );
  });

  // annotations: numbered markers and their list
  const markerRadius = fs * 0.55;
  for (const annotation of data.annotations) {
    for (const [vis, evo] of annotation.at) {
      const cx = X(evo * W);
      const cy = Y((1 - vis) * H);
      out.push(
        `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(markerRadius)}" fill="${bg}" stroke="${axis}" stroke-width="1.2"/>`,
        `<text x="${f(cx)}" y="${f(cy)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 0.65)}" font-weight="700" fill="${axis}">${esc(annotation.n)}</text>`,
      );
    }
  }
  if (data.annotations.length) {
    const lx = data.annotationsAt ? X(data.annotationsAt[1] * W) : X(0);
    const ly = data.annotationsAt ? Y((1 - data.annotationsAt[0]) * H) : Y(H) + layout.bottom;
    out.push(
      `<rect x="${f(lx)}" y="${f(ly)}" width="${f(layout.listW)}" height="${f(layout.listH)}" rx="3" fill="${bg}" stroke="${theme.group.stroke}" stroke-width="1"/>`,
    );
    layout.list.forEach((segs, k) => {
      out.push(
        `<text x="${f(lx + layout.listPad)}" y="${f(ly + fs * 0.4 + layout.listFs * 1.4 * (k + 0.5))}" dominant-baseline="central" font-size="${f(layout.listFs)}" fill="${theme.node.text}" xml:space="preserve">${tspans(segs, ink, theme)}</text>`,
      );
    });
  }
  return out.join('');
}
