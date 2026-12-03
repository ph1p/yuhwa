/** Cynefin geometry and drawing. */
import type { Box, PanelCtx, Point, Theme } from '../../plugin.ts';
import { esc, f, inkColor, nodeInk, parseInline, perPass, ramp, renderHead, segsW, tspans } from '../../plugin.ts';
import { type CItem, type Cynefin, DOMAIN_INFO, DOMAINS, type DomainKey, type End } from './parse.ts';

/** a cubic curve from the centre out to the frame */
interface Curve {
  p0: Point;
  c1: Point;
  c2: Point;
  p3: Point;
}

interface Chip {
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  item?: CItem;
}

interface Block {
  /** the title's centre, and the width of the title or description, whichever is wider */
  x: number;
  y: number;
  titleW: number;
  chips: Chip[];
  /** a bottom domain: the description goes above the title */
  below?: boolean;
}

export interface Geometry {
  fs: number;
  cfs: number;
  W: number;
  H: number;
  C: Point;
  R: number;
  curves: { top: Curve; right: Curve; bottom: Curve; left: Curve };
  blocks: Record<DomainKey, Block>;
  /** where each item's chip is; hidden confusion items point at the `+N more` chip */
  chipOf: Map<string, Chip>;
  w: number;
  h: number;
}

/** how many confusion items show before `+N more` */
const BLOB_ITEMS = 3;

const lerp = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** the part of a curve from `t` to its end (de Casteljau) */
function tail(c: Curve, t: number): Curve {
  const ab = lerp(c.p0, c.c1, t);
  const bc = lerp(c.c1, c.c2, t);
  const cd = lerp(c.c2, c.p3, t);
  const abc = lerp(ab, bc, t);
  const bcd = lerp(bc, cd, t);
  return { p0: lerp(abc, bcd, t), c1: bcd, c2: cd, p3: c.p3 };
}

const pt = (p: Point) => `${f(p.x)},${f(p.y)}`;
const fwd = (c: Curve) => `C${pt(c.c1)} ${pt(c.c2)} ${pt(c.p3)}`;
const back = (c: Curve) => `C${pt(c.c2)} ${pt(c.c1)} ${pt(c.p0)}`;

export const geometry: (cy: Cynefin, ctx: PanelCtx) => Geometry = perPass(function geometry(
  cy: Cynefin,
  ctx: PanelCtx,
): Geometry {
  const { measure, theme } = ctx;
  const mono = theme.mono;
  const fs = ctx.fs * 0.85;
  const cfs = fs * 0.85;
  const tfs = fs * 1.15;
  const chipH = cfs * 1.8;
  const gap = fs * 0.45;
  const pad = fs * 1.2;
  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const W = Math.max(fs * 30, fs * 44 + size.x);
  const colW = W / 2;
  const chipW = (s: string) => segsW(parseInline(s), cfs, mono, measure) + cfs * 1.4;
  const lineH = tfs * 1.4 + (cy.descriptions ? fs * 1.2 : 0);

  // the blob in the centre holds confusion and its first few items
  const conf = cy.domains.confused.items;
  const shown: Chip[] = conf
    .slice(0, BLOB_ITEMS)
    .map((item) => ({ ...size0(), w: chipW(item.name), text: item.name, item }));
  if (conf.length > BLOB_ITEMS) {
    const more = `+${conf.length - BLOB_ITEMS} more`;
    shown.push({ ...size0(), w: chipW(more), text: more });
  }
  const blobTitleW = segsW(parseInline(DOMAIN_INFO.confused.name), tfs, mono, measure, 700);
  const blobDescW = cy.descriptions ? segsW(parseInline(descOf(cy, 'confused')), fs * 0.8, mono, measure) : 0;
  const blobH = lineH + shown.length * (chipH + gap);
  const R = Math.max(
    fs * 3.6,
    Math.max(blobTitleW, blobDescW, ...shown.map((c) => c.w)) / 2 + fs * 1.4,
    blobH / 2 + fs * 1.4,
  );

  // each quadrant: title, description, then its items in centred rows
  const flow = (key: DomainKey) => {
    const avail = colW - pad * 2;
    const rows: Chip[][] = [[]];
    let rowW = 0;
    for (const item of cy.domains[key].items) {
      const w = Math.min(chipW(item.name), avail);
      const row = rows[rows.length - 1];
      if (row.length && rowW + gap + w > avail) {
        rows.push([]);
        rowW = 0;
      }
      rows[rows.length - 1].push({ ...size0(), w, text: item.name, item });
      rowW += (rowW ? gap : 0) + w;
    }
    const n = rows[0].length ? rows.length : 0;
    return { rows: rows.slice(0, n || 0), h: lineH + (n ? gap + n * (chipH + gap) : 0) };
  };
  const flows = Object.fromEntries(DOMAINS.slice(0, 4).map((k) => [k, flow(k)])) as Record<
    DomainKey,
    ReturnType<typeof flow>
  >;
  const half = fs * 12 + size.y / 2;
  const pa = cy.arrows.length ? fs * 1.4 : 0;
  const topH = Math.max(half, pad + pa + Math.max(flows.complex.h, flows.complicated.h) + R * 0.9 + fs * 0.6);
  const botH = Math.max(half, pad + pa + Math.max(flows.chaotic.h, flows.clear.h) + R * 0.9 + fs * 0.6);
  const H = topH + botH;
  const C = { x: colW, y: topH };
  const a = cy.wavy ? 1 : 0;
  const wave = fs * 1.8 * a;
  const curves = {
    top: {
      p0: C,
      c1: { x: C.x - a * W * 0.06, y: topH * 0.66 },
      c2: { x: C.x + a * W * 0.07, y: topH * 0.3 },
      p3: { x: C.x + a * W * 0.02, y: 0 },
    },
    right: {
      p0: C,
      c1: { x: C.x + colW * 0.35, y: C.y + wave },
      c2: { x: C.x + colW * 0.7, y: C.y - wave },
      p3: { x: W, y: C.y - a * H * 0.03 },
    },
    bottom: {
      p0: C,
      c1: { x: C.x + a * W * 0.06, y: C.y + botH * 0.35 },
      c2: { x: C.x - a * W * 0.07, y: C.y + botH * 0.7 },
      p3: { x: C.x - a * W * 0.02, y: H },
    },
    left: {
      p0: C,
      c1: { x: colW * 0.65, y: C.y - wave },
      c2: { x: colW * 0.3, y: C.y + wave },
      p3: { x: 0, y: C.y + a * H * 0.03 },
    },
  };

  const chipOf = new Map<string, Chip>();
  const place = (key: DomainKey, cx: number, top: number, below = false): Block => {
    const titleW = Math.max(
      segsW(parseInline(DOMAIN_INFO[key].name), tfs, mono, measure, 700),
      cy.descriptions ? segsW(parseInline(descOf(cy, key)), fs * 0.8, mono, measure) : 0,
    );
    const chips: Chip[] = [];
    let y = below ? top : top + lineH + gap;
    for (const row of flows[key].rows) {
      const rw = row.reduce((s, c) => s + c.w, 0) + gap * (row.length - 1);
      let x = cx - rw / 2;
      for (const c of row) {
        chips.push({ ...c, x, y });
        x += c.w + gap;
      }
      y += chipH + gap;
    }
    // the bottom domains keep their title at the outer edge, under their items
    return { x: cx, y: below ? H - pad - pa - tfs * 0.7 : top + tfs * 0.7, titleW, chips, below };
  };
  const botTop = topH + R * 0.9 + fs * 0.6;
  const blocks = {
    complex: place('complex', colW / 2, pad + pa),
    complicated: place('complicated', colW * 1.5, pad + pa),
    chaotic: place('chaotic', colW / 2, botTop, true),
    clear: place('clear', colW * 1.5, botTop, true),
  } as Record<DomainKey, Block>;
  const blobTop = C.y - blobH / 2;
  let by = blobTop + lineH;
  blocks.confused = {
    x: C.x,
    y: blobTop + tfs * 0.7,
    titleW: blobTitleW,
    chips: shown.map((c) => {
      const out = { ...c, x: C.x - c.w / 2, y: by };
      by += chipH + gap;
      return out;
    }),
  };
  for (const b of Object.values(blocks)) {
    for (const c of b.chips) {
      c.h = chipH;
      if (c.item) {
        chipOf.set(c.item.id, c);
      }
    }
  }
  const more = blocks.confused.chips.find((c) => !c.item);
  if (more) {
    for (const item of conf.slice(BLOB_ITEMS)) {
      chipOf.set(item.id, more);
    }
  }
  return { fs, cfs, W, H, C, R, curves, blocks, chipOf, w: W, h: H };
});

function size0(): Chip {
  return { x: 0, y: 0, w: 0, h: 0, text: '' };
}

const descOf = (cy: Cynefin, key: DomainKey) => cy.domains[key].text ?? DOMAIN_INFO[key].text;
const toneOf = (cy: Cynefin, key: DomainKey) => cy.domains[key].tone ?? DOMAIN_INFO[key].tone;

/** a domain's background fill */
export function domainFill(tone: string, T: Theme): string {
  return T.tone(tone)?.fill ?? ramp(tone, T.dark ? 900 : 50) ?? T.node.fill;
}

/** the blob: a circle with a gentle wobble */
function blob(C: Point, R: number, wavy: boolean): string {
  const n = 72;
  const pts: string[] = [];
  for (let k = 0; k < n; k++) {
    const t = (k / n) * Math.PI * 2;
    const r = R * (1 + (wavy ? 0.05 * Math.sin(t * 5 + 0.6) + 0.03 * Math.sin(t * 3) : 0));
    pts.push(pt({ x: C.x + Math.cos(t) * r, y: C.y + Math.sin(t) * r }));
  }
  return `M${pts.join('L')}Z`;
}

export function renderCynefin(cy: Cynefin, box: Box, ctx: PanelCtx): string {
  const T = ctx.theme;
  const G = geometry(cy, ctx);
  const { fs, W, H, C, R, curves } = G;
  const id = `${ctx.idPrefix ?? 'cy'}-cynefin`;
  const out: string[] = [];
  const ink = nodeInk(T);
  const line = T.group.stroke;
  const rx = Math.min(T.radius, fs);
  out.push(
    `<defs><clipPath id="${id}-clip"><rect width="${f(W)}" height="${f(H)}" rx="${f(rx)}"/></clipPath></defs>`,
    `<g transform="translate(${f(box.x)},${f(box.y)})">`,
    `<g clip-path="url(#${id}-clip)">`,
  );
  const { top, right, bottom, left } = curves;
  const regions: Record<Exclude<DomainKey, 'confused'>, string> = {
    complex: `M0,0L${pt(top.p3)}${back(top)}${fwd(left)}Z`,
    complicated: `M${pt(top.p3)}${back(top)}${fwd(right)}L${f(W)},0Z`,
    chaotic: `M${pt(left.p3)}${back(left)}${fwd(bottom)}L0,${f(H)}Z`,
    clear: `M${pt(right.p3)}${back(right)}${fwd(bottom)}L${f(W)},${f(H)}Z`,
  };
  for (const key of DOMAINS.slice(0, 4) as (keyof typeof regions)[]) {
    out.push(`<path d="${regions[key]}" fill="${domainFill(toneOf(cy, key), T)}"/>`);
  }
  out.push(
    `<path d="M${pt(C)}${fwd(top)}M${pt(C)}${fwd(right)}M${pt(C)}${fwd(bottom)}M${pt(C)}${fwd(left)}" fill="none" stroke="${line}" stroke-width="1.5"/>`,
  );
  // the cliff: the fold between clear and chaotic, drawn heavier with a curl
  const cliff = tail(bottom, 0.62);
  const curl = cliff.p0;
  const s = fs * 0.9;
  out.push(
    `<path d="M${pt(cliff.p0)}${fwd(cliff)}" fill="none" stroke="${T.node.sub}" stroke-width="3" stroke-linecap="round"/>`,
    `<path d="M${pt(curl)}c${f(-s * 0.2)},${f(-s * 0.9)} ${f(-s * 1.5)},${f(-s * 1.1)} ${f(-s * 1.7)},${f(-s * 0.2)}c${f(-s * 0.1)},${f(s * 0.5)} ${f(s * 0.4)},${f(s * 0.7)} ${f(s * 0.6)},${f(s * 0.2)}" fill="none" stroke="${T.node.sub}" stroke-width="2" stroke-linecap="round"/>`,
    `<path d="${blob(C, R, cy.wavy)}" fill="${domainFill(toneOf(cy, 'confused'), T)}" stroke="${line}" stroke-width="1.5"/>`,
    '</g>',
    `<rect width="${f(W)}" height="${f(H)}" rx="${f(rx)}" fill="none" stroke="${line}" stroke-width="1.5"/>`,
  );
  for (const key of DOMAINS) {
    const b = G.blocks[key];
    const tone = toneOf(cy, key);
    const tc = inkColor(tone, T, T.node.text);
    out.push(
      `<text x="${f(b.x)}" y="${f(b.y)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 1.15)}" font-weight="700" fill="${tc}">${esc(DOMAIN_INFO[key].name)}</text>`,
    );
    if (cy.descriptions) {
      out.push(
        `<text x="${f(b.x)}" y="${f(b.y + (b.below ? -1 : 1) * fs * 1.35)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 0.8)}" font-style="italic" xml:space="preserve">${tspans(parseInline(descOf(cy, key)), { ...ink, text: T.node.sub }, T)}</text>`,
      );
    }
    for (const c of b.chips) {
      out.push(chip(c, tone, T, G));
    }
  }
  for (const a of cy.arrows) {
    out.push(arrow(a, G, T, id, ctx.measure));
  }
  out.push('</g>');
  return out.join('');
}

function chip(c: Chip, domainTone: string, T: Theme, G: Geometry): string {
  const tone = c.item?.tone;
  const tc = tone ? T.tone(tone) : undefined;
  const fill = tone ? (tc?.fill ?? ramp(tone, T.dark ? 800 : 100) ?? T.node.fill) : T.node.fill;
  const stroke = tone
    ? (tc?.stroke ?? inkColor(tone, T, T.node.stroke))
    : (ramp(domainTone, T.dark ? 600 : 300) ?? T.node.stroke);
  const ink = nodeInk(T, tc?.text ?? T.node.text);
  const muted = !c.item;
  return `<g${c.item ? ` data-part="${esc(c.item.id)}"` : ''}><rect x="${f(c.x)}" y="${f(c.y)}" width="${f(c.w)}" height="${f(c.h)}" rx="${f(c.h / 2)}" fill="${fill}" stroke="${stroke}" stroke-width="1"${muted ? ' stroke-dasharray="3 2"' : ''}/><text x="${f(c.x + c.w / 2)}" y="${f(c.y + c.h / 2)}" dominant-baseline="central" text-anchor="middle" font-size="${f(G.cfs)}" xml:space="preserve">${tspans(parseInline(c.text), ink, T, muted)}</text></g>`;
}

/** an end's centre and the half size of the box an arrow stops at */
function endBox(e: End, G: Geometry): { p: Point; hw: number; hh: number; title?: boolean } {
  if (e.kind === 'item') {
    const c = G.chipOf.get(e.id);
    if (c) {
      return { p: { x: c.x + c.w / 2, y: c.y + c.h / 2 }, hw: c.w / 2, hh: c.h / 2 };
    }
  }
  const key = e.kind === 'domain' ? e.key : 'confused';
  if (key === 'confused') {
    return { p: G.C, hw: G.R * 0.75, hh: G.R * 0.75 };
  }
  const b = G.blocks[key];
  return { p: { x: b.x, y: b.y }, hw: b.titleW / 2 + G.fs * 0.4, hh: G.fs * 0.9, title: true };
}

function arrow(a: Cynefin['arrows'][number], G: Geometry, T: Theme, id: string, measure: PanelCtx['measure']): string {
  const A = endBox(a.from, G);
  const B = endBox(a.to, G);
  // a domain's arrow leaves its title from the side, clear of the description
  // under it: the side facing the other end, or the outer side when above it
  const side = (e: typeof A, o: typeof A): Point => {
    if (!e.title) {
      return e.p;
    }
    const dx = o.p.x - e.p.x;
    const sx = Math.abs(dx) < G.W / 4 ? (e.p.x < G.C.x ? -1 : 1) : Math.sign(dx);
    return { x: e.p.x + sx * (e.hw + 2), y: e.p.y };
  };
  const a0 = side(A, B);
  const a2 = side(B, A);
  const dx = a2.x - a0.x;
  const dy = a2.y - a0.y;
  const len = Math.hypot(dx, dy) || 1;
  // bend away from the centre, around the domains rather than through them
  let bend = Math.min(len * 0.25, G.fs * 5);
  const mid = { x: (a0.x + a2.x) / 2, y: (a0.y + a2.y) / 2 };
  const nx = dy / len;
  const ny = -dx / len;
  const d = (mid.x - G.C.x) * nx + (mid.y - G.C.y) * ny;
  const s = d < 0 ? -1 : 1;
  // a chord past the centre bends far enough for its middle to clear the confusion blob
  const inBlob = (p: Point) => Math.hypot(p.x - G.C.x, p.y - G.C.y) < G.R;
  if (!inBlob(a0) && !inBlob(a2)) {
    bend = Math.max(bend, Math.min(2 * (G.R + G.fs - Math.abs(d)), len * 0.9));
  }
  const ctrl = { x: mid.x + nx * bend * s, y: mid.y + ny * bend * s };
  const trim = (e: typeof A, p: Point) => {
    if (e.title) {
      return p;
    }
    const ux = ctrl.x - e.p.x;
    const uy = ctrl.y - e.p.y;
    const ul = Math.hypot(ux, uy) || 1;
    const k = Math.min(e.hw / (Math.abs(ux / ul) || 1e-9), e.hh / (Math.abs(uy / ul) || 1e-9)) + 3;
    return { x: e.p.x + (ux / ul) * k, y: e.p.y + (uy / ul) * k };
  };
  const p0 = trim(A, a0);
  const p2 = trim(B, a2);
  const color = inkColor(a.tone, T, T.edge.ink);
  // the line stops short of the tip so its stroke stays under the head
  const angle = Math.atan2(p2.y - ctrl.y, p2.x - ctrl.x);
  const L = 10;
  const end = { x: p2.x - Math.cos(angle) * L * 0.8, y: p2.y - Math.sin(angle) * L * 0.8 };
  const out = [
    `<path d="M${pt(p0)}Q${pt(ctrl)} ${pt(end)}" fill="none" stroke="${color}" stroke-width="1.6"${a.dashed ? ' stroke-dasharray="5 4"' : ''}/>`,
    renderHead(p2, angle, 'arrow', color, 1.6, L),
  ];
  if (a.label) {
    const m = { x: 0.25 * p0.x + 0.5 * ctrl.x + 0.25 * p2.x, y: 0.25 * p0.y + 0.5 * ctrl.y + 0.25 * p2.y };
    const lfs = G.fs * 0.78;
    const segs = parseInline(a.label);
    const w = segsW(segs, lfs, T.mono, measure, 400);
    // keep the label inside the frame
    m.x = Math.min(G.W - w / 2 - 6, Math.max(w / 2 + 6, m.x));
    m.y = Math.min(G.H - lfs, Math.max(lfs, m.y));
    const bg = T.background === 'none' ? T.node.fill : T.background;
    out.push(
      `<rect x="${f(m.x - w / 2 - 4)}" y="${f(m.y - lfs * 0.75)}" width="${f(w + 8)}" height="${f(lfs * 1.5)}" rx="${f(lfs * 0.4)}" fill="${bg}" fill-opacity="0.9"/>`,
      `<text x="${f(m.x)}" y="${f(m.y)}" dominant-baseline="central" text-anchor="middle" font-size="${f(lfs)}" xml:space="preserve">${tspans(segs, { ...nodeInk(T), text: color }, T)}</text>`,
    );
  }
  return out.join('');
}
