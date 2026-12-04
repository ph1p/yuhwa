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

export const geometry: (w: Wardley, ctx: PanelCtx) => Geometry = perPass(function geometry(
  w: Wardley,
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
  const byName = new Map(w.nodes.map((n) => [n.name, n]));
  const off = (n: { id: string }): Point => ctx.offsets[n.id] ?? { x: 0, y: 0 };
  const pos = new Map<string, Placed>();
  for (const n of w.nodes) {
    const parent = n.pipeline ? byName.get(n.pipeline) : undefined;
    const o = off(n);
    let x = n.evo * W + o.x;
    let y = (1 - n.vis) * H + o.y;
    if (parent) {
      const po = off(parent);
      y = (1 - parent.vis) * H + po.y + r + fs * 0.3 + pipeH / 2;
      x = n.evo * W + o.x;
    }
    const lw = segsW(
      parseInline(n.name),
      n.kind === 'anchor' ? fs : lfs,
      ctx.theme.mono,
      measure,
      n.kind === 'anchor' ? 700 : 400,
    );
    if (n.kind === 'anchor') {
      pos.set(n.name, { x, y, lx: x, ly: y, lw, anchor: 'middle' });
    } else if (n.label) {
      pos.set(n.name, { x, y, lx: x + n.label.x, ly: y + n.label.y, lw, anchor: 'start' });
    } else if (parent) {
      // inside a pipeline the label goes under the box
      pos.set(n.name, { x, y, lx: x, ly: y + pipeH / 2 + lfs * 0.8, lw, anchor: 'middle' });
    } else {
      // an inertia bar sits right of the circle: the label moves past it
      const halo = n.decorators.some((d) => d === 'build' || d === 'buy' || d === 'outsource');
      const dx = (halo ? r * 2.1 : r) + fs * (n.decorators.includes('inertia') ? 1.1 : 0.3);
      pos.set(n.name, { x, y, lx: x + dx, ly: y - r - lfs * 0.35, lw, anchor: 'start' });
    }
  }
  // labels under one pipeline box drop a line when they would touch
  for (const p of w.pipelines) {
    const kids = w.nodes
      .filter((n) => n.pipeline === p.parent && !n.label)
      .map((n) => pos.get(n.name)!)
      .sort((a, b) => a.x - b.x);
    const rows: number[] = [];
    for (const k of kids) {
      let row = rows.findIndex((right) => k.lx - k.lw / 2 > right + fs * 0.5);
      if (row < 0) {
        row = rows.length;
        rows.push(0);
      }
      rows[row] = k.lx + k.lw / 2;
      k.ly += row * lfs * 1.25;
    }
  }
  const evolved = w.evolves.map((e) => {
    const p = pos.get(e.name)!;
    const lw = segsW(parseInline(e.name), lfs, ctx.theme.mono, measure);
    return { ...e, x: e.evo * W + off(e).x, y: p.y, lw };
  });
  // how far labels and notes reach past the plot, so the panel grows to hold them
  let minX = 0;
  let maxX = W;
  let minY = 0;
  const reach = (l: number, rgt: number, top: number) => {
    minX = Math.min(minX, l);
    maxX = Math.max(maxX, rgt);
    minY = Math.min(minY, top);
  };
  for (const p of pos.values()) {
    const l = p.anchor === 'middle' ? p.lx - p.lw / 2 : p.lx;
    reach(l, l + p.lw, p.ly - lfs);
  }
  for (const e of evolved) {
    reach(e.x, e.x + r + fs * 0.3 + e.lw, e.y - r - lfs * 1.35);
  }
  const at = (n: { id: string; vis: number; evo: number }): Point => {
    const o = off(n);
    return { x: n.evo * W + o.x, y: (1 - n.vis) * H + o.y };
  };
  const notePos = w.notes.map(at);
  const forcePos = w.forces.map(at);
  const noteW = w.notes.map((n) => segsW(parseInline(n.text), lfs, ctx.theme.mono, measure, 600));
  notePos.forEach((p, k) => reach(p.x, p.x + noteW[k], p.y - lfs));
  const forceW = fs * 4;
  w.forces.forEach((a, k) => {
    const half = Math.max(forceW, measure(a.text, lfs, 400, ctx.theme.mono)) / 2;
    reach(forcePos[k].x - half, forcePos[k].x + half, forcePos[k].y - fs);
  });
  // the annotation list: at its place, or under the axis
  const listFs = fs * 0.8;
  const listPad = listFs;
  const list = w.annotations.map((a) => parseInline(`${a.n}. ${a.text}`));
  // the text is left-aligned: measure it with room for a fallback font
  const listM = startMeasure(measure);
  const textW = Math.max(0, ...list.map((l) => segsW(l, listFs, ctx.theme.mono, listM)));
  const listW = textW + listPad * 2;
  const listH = w.annotations.length ? w.annotations.length * listFs * 1.4 + fs * 0.8 : 0;
  if (w.annotationsAt) {
    const ax = w.annotationsAt[1] * W;
    reach(ax, ax + listW, (1 - w.annotationsAt[0]) * H);
  }
  const padL = Math.max(0, -minX) + fs * 0.4;
  const padT = Math.max(0, -minY) + fs * 0.4;
  const bottom = fs * 3.2;
  const below = w.annotations.length && !w.annotationsAt ? listH + fs * 0.6 : 0;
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

/** where a line towards `to` leaves the shape at `p` */
function trim(p: Point, to: Point, d: number): Point {
  const len = Math.hypot(to.x - p.x, to.y - p.y) || 1;
  return { x: p.x + ((to.x - p.x) / len) * d, y: p.y + ((to.y - p.y) / len) * d };
}

export function renderWardley(w: Wardley, box: Box, ctx: PanelCtx): string {
  const T = ctx.theme;
  const g = geometry(w, ctx);
  const { fs, lfs, r, W, H } = g;
  const ox = box.x + g.left;
  const oy = box.y + g.top;
  const X = (x: number) => ox + x;
  const Y = (y: number) => oy + y;
  const ink = nodeInk(T);
  const line = T.node.sub;
  const red = inkColor('red', T, '#d33');
  const bg = T.background === 'none' ? T.node.fill : T.background;
  const out: string[] = [];

  // frame, stage dividers, axes
  out.push(
    `<rect x="${f(X(0))}" y="${f(Y(0))}" width="${f(W)}" height="${f(H)}" fill="${T.group.fill}" stroke="none"/>`,
  );
  let prev = 0;
  for (const s of w.stages) {
    const x0 = prev * W;
    const x1 = s.end * W;
    if (s.end < 1 && w.style.grid) {
      out.push(
        `<path d="M${f(X(x1))},${f(Y(0))}V${f(Y(H))}" stroke="${T.node.sub}" stroke-opacity="0.45" stroke-width="1" stroke-dasharray="4 4"/>`,
      );
    }
    out.push(
      `<text x="${f(X((x0 + x1) / 2))}" y="${f(Y(H) + fs * 0.85)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 0.8)}" fill="${T.node.sub}">${esc(s.label)}</text>`,
    );
    prev = s.end;
  }
  const axis = T.node.text;
  out.push(
    `<path d="M${f(X(0))},${f(Y(0))}V${f(Y(H))}H${f(X(W))}" fill="none" stroke="${axis}" stroke-width="1.5"/>`,
    head({ x: X(0), y: Y(H) }, { x: X(W) + fs * 0.4, y: Y(H) }, fs * 0.55, axis),
    head({ x: X(0), y: Y(H) }, { x: X(0), y: Y(0) - fs * 0.4 }, fs * 0.55, axis),
  );
  if (w.style.xLabel) {
    out.push(
      `<text x="${f(X(W))}" y="${f(Y(H) + fs * 2.2)}" dominant-baseline="central" text-anchor="end" font-size="${f(fs * 0.85)}" font-weight="700" fill="${axis}">${esc(w.style.xLabel)}</text>`,
    );
  }
  const vx = X(0) - fs * 0.9;
  const rot = (y: number, s: string, anchor: string, bold = false) =>
    `<text x="${f(vx)}" y="${f(y)}" dominant-baseline="central" text-anchor="${anchor}" font-size="${f(fs * 0.8)}"${bold ? ' font-weight="700"' : ''} fill="${bold ? axis : T.node.sub}" transform="rotate(-90 ${f(vx)} ${f(y)})">${s}</text>`;
  out.push(rot(Y(0), 'Visible', 'end'), rot(Y(H), 'Invisible', 'start'));
  if (w.style.yLabel) {
    out.push(rot(Y(H / 2), esc(w.style.yLabel), 'middle', true));
  }

  // pipelines: a box under the parent holding its components
  for (const p of w.pipelines) {
    const parent = g.pos.get(p.parent)!;
    const kids = w.nodes.filter((n) => n.pipeline === p.parent).map((n) => g.pos.get(n.name)!.x);
    const lo = p.span ? p.span[0] * W : Math.min(parent.x, ...kids) - r * 2.5;
    const hi = p.span ? p.span[1] * W : Math.max(parent.x, ...kids) + r * 2.5;
    const top = parent.y + r + fs * 0.3;
    out.push(
      `<path d="M${f(X(parent.x))},${f(Y(parent.y + r))}V${f(Y(top))}" stroke="${line}" stroke-width="1"/>`,
      `<rect x="${f(X(lo))}" y="${f(Y(top))}" width="${f(hi - lo)}" height="${f(g.pipeH)}" fill="${bg}" stroke="${axis}" stroke-width="1.2"/>`,
    );
  }

  // links under the components
  const edge = (n: WNode) => (n.kind === 'anchor' ? fs * 0.75 : r + 1);
  const byName = new Map(w.nodes.map((n) => [n.name, n]));
  for (const l of w.links) {
    const a = g.pos.get(l.from)!;
    const b = g.pos.get(l.to)!;
    const pa = { x: X(a.x), y: Y(a.y) };
    const pb = { x: X(b.x), y: Y(b.y) };
    const s = trim(pa, pb, edge(byName.get(l.from)!));
    const e = trim(pb, pa, edge(byName.get(l.to)!));
    const flow = l.arrow !== 'none';
    const c = flow ? inkColor('blue', T, T.accent) : line;
    out.push(
      `<path d="M${f(s.x)},${f(s.y)}L${f(e.x)},${f(e.y)}" stroke="${c}" stroke-width="${flow ? 2 : 1}"${l.dashed ? ' stroke-dasharray="5 4"' : ''}${flow ? ' stroke-opacity="0.8"' : ''}/>`,
    );
    if (l.arrow === 'to' || l.arrow === 'both') {
      out.push(head(s, e, fs * 0.6, c));
    }
    if (l.arrow === 'from' || l.arrow === 'both') {
      out.push(head(e, s, fs * 0.6, c));
    }
    if (l.label) {
      out.push(
        `<text x="${f((s.x + e.x) / 2 + fs * 0.3)}" y="${f((s.y + e.y) / 2 - fs * 0.5)}" dominant-baseline="central" font-size="${f(fs * 0.75)}" fill="${T.node.sub}" xml:space="preserve">${tspans(parseInline(l.label), { ...ink, text: T.node.sub }, T)}</text>`,
      );
    }
  }

  // evolve: a red dashed arrow to a ghost of the component
  for (const e of g.evolved) {
    const p = g.pos.get(e.name)!;
    const a = { x: X(p.x), y: Y(p.y) };
    const b = { x: X(e.x), y: Y(e.y) };
    const s = trim(a, b, r + 2);
    const t = trim(b, a, r + 2);
    out.push(
      `<path d="M${f(s.x)},${f(s.y)}L${f(t.x)},${f(t.y)}" stroke="${red}" stroke-width="1.5" stroke-dasharray="5 4"/>`,
      head(s, t, fs * 0.55, red),
      `<circle cx="${f(b.x)}" cy="${f(b.y)}" r="${f(r)}" fill="${bg}" stroke="${red}" stroke-width="1.5"/>`,
      `<text x="${f(b.x + r + fs * 0.3)}" y="${f(b.y - r - lfs * 0.35)}" dominant-baseline="central" font-size="${f(lfs)}" xml:space="preserve">${tspans(parseInline(e.name), { ...ink, text: red }, T)}</text>`,
    );
  }

  // components and anchors
  for (const n of w.nodes) {
    const p = g.pos.get(n.name)!;
    const cx = X(p.x);
    const cy = Y(p.y);
    const stroke = inkColor(n.tone, T, axis);
    if (n.kind === 'anchor') {
      out.push(
        `<text x="${f(cx)}" y="${f(cy)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs)}" font-weight="700" xml:space="preserve">${tspans(parseInline(n.name), { ...ink, text: stroke }, T)}</text>`,
      );
      continue;
    }
    const R = r * 2.1;
    for (const d of n.decorators) {
      const soft = (n.tone && T.tone(n.tone)?.fill) || ramp('slate', T.dark ? 800 : 200) || T.group.stroke;
      const deco = `fill="${soft}" stroke="${line}" stroke-width="1"`;
      if (d === 'build') {
        out.push(
          `<path d="M${f(cx)},${f(cy - R)}L${f(cx + R * 0.95)},${f(cy + R * 0.6)}H${f(cx - R * 0.95)}Z" ${deco}/>`,
        );
      } else if (d === 'buy') {
        out.push(
          `<path d="M${f(cx)},${f(cy - R)}L${f(cx + R)},${f(cy)}L${f(cx)},${f(cy + R)}L${f(cx - R)},${f(cy)}Z" ${deco}/>`,
        );
      } else if (d === 'outsource') {
        const h = R * 0.8;
        out.push(`<rect x="${f(cx - h)}" y="${f(cy - h)}" width="${f(h * 2)}" height="${f(h * 2)}" ${deco}/>`);
      } else if (d === 'inertia') {
        const ix = cx + r + fs * 0.6;
        out.push(
          `<path d="M${f(ix)},${f(cy - r * 1.8)}V${f(cy + r * 1.8)}" stroke="${axis}" stroke-width="${f(fs * 0.3)}"/>`,
        );
      }
    }
    if (n.decorators.includes('market')) {
      const mr = r * 1.6;
      out.push(`<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(mr)}" fill="${bg}" stroke="${stroke}" stroke-width="1.5"/>`);
      for (let k = 0; k < 3; k++) {
        const a = -Math.PI / 2 + (k * Math.PI * 2) / 3;
        out.push(
          `<circle cx="${f(cx + Math.cos(a) * mr * 0.48)}" cy="${f(cy + Math.sin(a) * mr * 0.48)}" r="${f(mr * 0.24)}" fill="${stroke}"/>`,
        );
      }
    } else {
      out.push(
        `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="${w.style.filled ? stroke : bg}" stroke="${stroke}" stroke-width="1.5"/>`,
      );
    }
    out.push(
      `<text x="${f(X(p.lx))}" y="${f(Y(p.ly))}" dominant-baseline="central" text-anchor="${p.anchor}" font-size="${f(lfs)}" xml:space="preserve">${tspans(parseInline(n.name), { ...ink, text: inkColor(n.tone, T, T.node.text) }, T)}</text>`,
    );
  }

  // accelerators and deaccelerators: a block arrow pointing right or left
  w.forces.forEach((a, k) => {
    const cx = X(g.forcePos[k].x);
    const cy = Y(g.forcePos[k].y);
    const L = g.forceW / 2;
    const h = fs * 0.45;
    const dir = a.kind === 'accelerator' ? 1 : -1;
    const tip = cx + L * dir;
    const neck = cx + L * 0.35 * dir;
    out.push(
      `<path d="M${f(cx - L * dir)},${f(cy - h)}H${f(neck)}V${f(cy - h * 1.8)}L${f(tip)},${f(cy)}L${f(neck)},${f(cy + h * 1.8)}V${f(cy + h)}H${f(cx - L * dir)}Z" fill="${T.group.fill}" stroke="${axis}" stroke-width="1.2"/>`,
      `<text x="${f(cx)}" y="${f(cy + h * 1.8 + lfs * 0.8)}" dominant-baseline="central" text-anchor="middle" font-size="${f(lfs)}" fill="${T.node.text}">${esc(a.text)}</text>`,
    );
  });

  w.notes.forEach((n, k) => {
    out.push(
      `<text x="${f(X(g.notePos[k].x))}" y="${f(Y(g.notePos[k].y))}" dominant-baseline="central" font-size="${f(lfs)}" font-weight="600" xml:space="preserve">${tspans(parseInline(n.text), ink, T)}</text>`,
    );
  });

  // annotations: numbered markers and their list
  const ar = fs * 0.55;
  for (const a of w.annotations) {
    for (const [v, e] of a.at) {
      const cx = X(e * W);
      const cy = Y((1 - v) * H);
      out.push(
        `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(ar)}" fill="${bg}" stroke="${axis}" stroke-width="1.2"/>`,
        `<text x="${f(cx)}" y="${f(cy)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 0.65)}" font-weight="700" fill="${axis}">${esc(a.n)}</text>`,
      );
    }
  }
  if (w.annotations.length) {
    const lx = w.annotationsAt ? X(w.annotationsAt[1] * W) : X(0);
    const ly = w.annotationsAt ? Y((1 - w.annotationsAt[0]) * H) : Y(H) + g.bottom;
    out.push(
      `<rect x="${f(lx)}" y="${f(ly)}" width="${f(g.listW)}" height="${f(g.listH)}" rx="3" fill="${bg}" stroke="${T.group.stroke}" stroke-width="1"/>`,
    );
    g.list.forEach((segs, k) => {
      out.push(
        `<text x="${f(lx + g.listPad)}" y="${f(ly + fs * 0.4 + g.listFs * 1.4 * (k + 0.5))}" dominant-baseline="central" font-size="${f(g.listFs)}" fill="${T.node.text}" xml:space="preserve">${tspans(segs, ink, T)}</text>`,
      );
    });
  }
  return out.join('');
}
