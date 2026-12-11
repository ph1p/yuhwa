/** Cynefin geometry and drawing. */
import type { Box, PanelCtx, Point, Theme } from '../../plugin.ts';
import { esc, f, inkColor, nodeInk, parseInline, perPass, ramp, renderHead, segsW, tspans } from '../../plugin.ts';
import { type CItem, type Cynefin, DOMAIN_INFO, DOMAINS, type DomainKey, type End } from './parse.ts';
import { chipColors, paper, softFill } from '../shared.ts';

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

const lerp = (from: Point, to: Point, t: number): Point => ({
  x: from.x + (to.x - from.x) * t,
  y: from.y + (to.y - from.y) * t,
});

/** the part of a curve from `t` to its end (de Casteljau) */
function tail(curve: Curve, t: number): Curve {
  const ab = lerp(curve.p0, curve.c1, t);
  const bc = lerp(curve.c1, curve.c2, t);
  const cd = lerp(curve.c2, curve.p3, t);
  const abc = lerp(ab, bc, t);
  const bcd = lerp(bc, cd, t);
  return { p0: lerp(abc, bcd, t), c1: bcd, c2: cd, p3: curve.p3 };
}

const pt = (point: Point) => `${f(point.x)},${f(point.y)}`;
const fwd = (curve: Curve) => `C${pt(curve.c1)} ${pt(curve.c2)} ${pt(curve.p3)}`;
const back = (curve: Curve) => `C${pt(curve.c2)} ${pt(curve.c1)} ${pt(curve.p0)}`;

export const geometry: (cynefin: Cynefin, ctx: PanelCtx) => Geometry = perPass(function geometry(
  cynefin: Cynefin,
  ctx: PanelCtx,
): Geometry {
  const { measure, theme } = ctx;
  const mono = theme.mono;
  const fs = ctx.fs * 0.85;
  const cfs = fs * 0.85;
  const titleSize = fs * 1.15;
  const chipH = cfs * 1.8;
  const gap = fs * 0.45;
  const pad = fs * 1.2;
  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const W = Math.max(fs * 30, fs * 44 + size.x);
  const colW = W / 2;
  const chipW = (text: string) => segsW(parseInline(text), cfs, mono, measure) + cfs * 1.4;
  const lineH = titleSize * 1.4 + (cynefin.descriptions ? fs * 1.2 : 0);

  // the blob in the centre holds confusion and its first few items
  const confusionItems = cynefin.domains.confused.items;
  const shown: Chip[] = confusionItems
    .slice(0, BLOB_ITEMS)
    .map((item) => ({ ...size0(), w: chipW(item.name), text: item.name, item }));
  if (confusionItems.length > BLOB_ITEMS) {
    const more = `+${confusionItems.length - BLOB_ITEMS} more`;
    shown.push({ ...size0(), w: chipW(more), text: more });
  }
  const blobTitleW = segsW(parseInline(DOMAIN_INFO.confused.name), titleSize, mono, measure, 700);
  const blobDescW = cynefin.descriptions ? segsW(parseInline(descOf(cynefin, 'confused')), fs * 0.8, mono, measure) : 0;
  const blobH = lineH + shown.length * (chipH + gap);
  const R = Math.max(
    fs * 3.6,
    Math.max(blobTitleW, blobDescW, ...shown.map((entry) => entry.w)) / 2 + fs * 1.4,
    blobH / 2 + fs * 1.4,
  );

  // each quadrant: title, description, then its items in centred rows
  const flow = (key: DomainKey) => {
    const avail = colW - pad * 2;
    const rows: Chip[][] = [[]];
    let rowW = 0;
    for (const item of cynefin.domains[key].items) {
      const width = Math.min(chipW(item.name), avail);
      const row = rows[rows.length - 1];
      if (row.length && rowW + gap + width > avail) {
        rows.push([]);
        rowW = 0;
      }
      rows[rows.length - 1].push({ ...size0(), w: width, text: item.name, item });
      rowW += (rowW ? gap : 0) + width;
    }
    const rowCount = rows[0].length ? rows.length : 0;
    return { rows: rows.slice(0, rowCount || 0), h: lineH + (rowCount ? gap + rowCount * (chipH + gap) : 0) };
  };
  const flows = Object.fromEntries(DOMAINS.slice(0, 4).map((key) => [key, flow(key)])) as Record<
    DomainKey,
    ReturnType<typeof flow>
  >;
  const half = fs * 12 + size.y / 2;
  const arrowPad = cynefin.arrows.length ? fs * 1.4 : 0;
  const topH = Math.max(half, pad + arrowPad + Math.max(flows.complex.h, flows.complicated.h) + R * 0.9 + fs * 0.6);
  const botH = Math.max(half, pad + arrowPad + Math.max(flows.chaotic.h, flows.clear.h) + R * 0.9 + fs * 0.6);
  const H = topH + botH;
  const C = { x: colW, y: topH };
  const waviness = cynefin.wavy ? 1 : 0;
  const wave = fs * 1.8 * waviness;
  const curves = {
    top: {
      p0: C,
      c1: { x: C.x - waviness * W * 0.06, y: topH * 0.66 },
      c2: { x: C.x + waviness * W * 0.07, y: topH * 0.3 },
      p3: { x: C.x + waviness * W * 0.02, y: 0 },
    },
    right: {
      p0: C,
      c1: { x: C.x + colW * 0.35, y: C.y + wave },
      c2: { x: C.x + colW * 0.7, y: C.y - wave },
      p3: { x: W, y: C.y - waviness * H * 0.03 },
    },
    bottom: {
      p0: C,
      c1: { x: C.x + waviness * W * 0.06, y: C.y + botH * 0.35 },
      c2: { x: C.x - waviness * W * 0.07, y: C.y + botH * 0.7 },
      p3: { x: C.x - waviness * W * 0.02, y: H },
    },
    left: {
      p0: C,
      c1: { x: colW * 0.65, y: C.y - wave },
      c2: { x: colW * 0.3, y: C.y + wave },
      p3: { x: 0, y: C.y + waviness * H * 0.03 },
    },
  };

  const chipOf = new Map<string, Chip>();
  const place = (key: DomainKey, cx: number, top: number, below = false): Block => {
    const titleW = Math.max(
      segsW(parseInline(DOMAIN_INFO[key].name), titleSize, mono, measure, 700),
      cynefin.descriptions ? segsW(parseInline(descOf(cynefin, key)), fs * 0.8, mono, measure) : 0,
    );
    const chips: Chip[] = [];
    let y = below ? top : top + lineH + gap;
    for (const row of flows[key].rows) {
      const rowWidth = row.reduce((sum, entry) => sum + entry.w, 0) + gap * (row.length - 1);
      let x = cx - rowWidth / 2;
      for (const entry of row) {
        chips.push({ ...entry, x, y });
        x += entry.w + gap;
      }
      y += chipH + gap;
    }
    // the bottom domains keep their title at the outer edge, under their items
    return { x: cx, y: below ? H - pad - arrowPad - titleSize * 0.7 : top + titleSize * 0.7, titleW, chips, below };
  };
  const botTop = topH + R * 0.9 + fs * 0.6;
  const blocks = {
    complex: place('complex', colW / 2, pad + arrowPad),
    complicated: place('complicated', colW * 1.5, pad + arrowPad),
    chaotic: place('chaotic', colW / 2, botTop, true),
    clear: place('clear', colW * 1.5, botTop, true),
  } as Record<DomainKey, Block>;
  const blobTop = C.y - blobH / 2;
  let blobY = blobTop + lineH;
  blocks.confused = {
    x: C.x,
    y: blobTop + titleSize * 0.7,
    titleW: blobTitleW,
    chips: shown.map((entry) => {
      const out = { ...entry, x: C.x - entry.w / 2, y: blobY };
      blobY += chipH + gap;
      return out;
    }),
  };
  for (const block of Object.values(blocks)) {
    for (const entry of block.chips) {
      entry.h = chipH;
      if (entry.item) {
        chipOf.set(entry.item.id, entry);
      }
    }
  }
  const more = blocks.confused.chips.find((entry) => !entry.item);
  if (more) {
    for (const item of confusionItems.slice(BLOB_ITEMS)) {
      chipOf.set(item.id, more);
    }
  }
  return { fs, cfs, W, H, C, R, curves, blocks, chipOf, w: W, h: H };
});

function size0(): Chip {
  return { x: 0, y: 0, w: 0, h: 0, text: '' };
}

const descOf = (cynefin: Cynefin, key: DomainKey) => cynefin.domains[key].text ?? DOMAIN_INFO[key].text;
const toneOf = (cynefin: Cynefin, key: DomainKey) => cynefin.domains[key].tone ?? DOMAIN_INFO[key].tone;

/** the blob: a circle with a gentle wobble */
function blob(C: Point, R: number, wavy: boolean): string {
  const steps = 72;
  const points: string[] = [];
  for (let step = 0; step < steps; step++) {
    const angle = (step / steps) * Math.PI * 2;
    const radius = R * (1 + (wavy ? 0.05 * Math.sin(angle * 5 + 0.6) + 0.03 * Math.sin(angle * 3) : 0));
    points.push(pt({ x: C.x + Math.cos(angle) * radius, y: C.y + Math.sin(angle) * radius }));
  }
  return `M${points.join('L')}Z`;
}

export function renderCynefin(cynefin: Cynefin, box: Box, ctx: PanelCtx): string {
  const theme = ctx.theme;
  const layout = geometry(cynefin, ctx);
  const { fs, W, H, C, R, curves } = layout;
  const id = `${ctx.idPrefix ?? 'cy'}-cynefin`;
  const out: string[] = [];
  const ink = nodeInk(theme);
  const line = theme.group.stroke;
  const rx = Math.min(theme.radius, fs);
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
    out.push(`<path d="${regions[key]}" fill="${softFill(toneOf(cynefin, key), theme)}"/>`);
  }
  out.push(
    `<path d="M${pt(C)}${fwd(top)}M${pt(C)}${fwd(right)}M${pt(C)}${fwd(bottom)}M${pt(C)}${fwd(left)}" fill="none" stroke="${line}" stroke-width="1.5"/>`,
  );
  // the cliff: the fold between clear and chaotic, drawn heavier with a curl
  const cliff = tail(bottom, 0.62);
  const curl = cliff.p0;
  const curlSize = fs * 0.9;
  out.push(
    `<path d="M${pt(cliff.p0)}${fwd(cliff)}" fill="none" stroke="${theme.node.sub}" stroke-width="3" stroke-linecap="round"/>`,
    `<path d="M${pt(curl)}c${f(-curlSize * 0.2)},${f(-curlSize * 0.9)} ${f(-curlSize * 1.5)},${f(-curlSize * 1.1)} ${f(-curlSize * 1.7)},${f(-curlSize * 0.2)}c${f(-curlSize * 0.1)},${f(curlSize * 0.5)} ${f(curlSize * 0.4)},${f(curlSize * 0.7)} ${f(curlSize * 0.6)},${f(curlSize * 0.2)}" fill="none" stroke="${theme.node.sub}" stroke-width="2" stroke-linecap="round"/>`,
    `<path d="${blob(C, R, cynefin.wavy)}" fill="${softFill(toneOf(cynefin, 'confused'), theme)}" stroke="${line}" stroke-width="1.5"/>`,
    '</g>',
    `<rect width="${f(W)}" height="${f(H)}" rx="${f(rx)}" fill="none" stroke="${line}" stroke-width="1.5"/>`,
  );
  for (const key of DOMAINS) {
    const block = layout.blocks[key];
    const tone = toneOf(cynefin, key);
    const titleColor = inkColor(tone, theme, theme.node.text);
    out.push(
      `<text x="${f(block.x)}" y="${f(block.y)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 1.15)}" font-weight="700" fill="${titleColor}">${esc(DOMAIN_INFO[key].name)}</text>`,
    );
    if (cynefin.descriptions) {
      out.push(
        `<text x="${f(block.x)}" y="${f(block.y + (block.below ? -1 : 1) * fs * 1.35)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 0.8)}" font-style="italic" xml:space="preserve">${tspans(parseInline(descOf(cynefin, key)), { ...ink, text: theme.node.sub }, theme)}</text>`,
      );
    }
    for (const entry of block.chips) {
      out.push(chip(entry, tone, theme, layout));
    }
  }
  for (const link of cynefin.arrows) {
    out.push(arrow(link, layout, theme, id, ctx.measure));
  }
  out.push('</g>');
  return out.join('');
}

function chip(chipBox: Chip, domainTone: string, theme: Theme, layout: Geometry): string {
  const tone = chipBox.item?.tone;
  const { fill, stroke: own, text } = chipColors(tone, theme);
  // an uncolored chip takes its outline from the domain's tone
  const stroke = tone ? own : (ramp(domainTone, theme.dark ? 600 : 300) ?? theme.node.stroke);
  const ink = nodeInk(theme, text);
  const muted = !chipBox.item;
  return `<g${chipBox.item ? ` data-part="${esc(chipBox.item.id)}"` : ''}><rect x="${f(chipBox.x)}" y="${f(chipBox.y)}" width="${f(chipBox.w)}" height="${f(chipBox.h)}" rx="${f(chipBox.h / 2)}" fill="${fill}" stroke="${stroke}" stroke-width="1"${muted ? ' stroke-dasharray="3 2"' : ''}/><text x="${f(chipBox.x + chipBox.w / 2)}" y="${f(chipBox.y + chipBox.h / 2)}" dominant-baseline="central" text-anchor="middle" font-size="${f(layout.cfs)}" xml:space="preserve">${tspans(parseInline(chipBox.text), ink, theme, muted)}</text></g>`;
}

/** an end's centre and the half size of the box an arrow stops at */
function endBox(end: End, layout: Geometry): { p: Point; hw: number; hh: number; title?: boolean } {
  if (end.kind === 'item') {
    const chipBox = layout.chipOf.get(end.id);
    if (chipBox) {
      return {
        p: { x: chipBox.x + chipBox.w / 2, y: chipBox.y + chipBox.h / 2 },
        hw: chipBox.w / 2,
        hh: chipBox.h / 2,
      };
    }
  }
  const key = end.kind === 'domain' ? end.key : 'confused';
  if (key === 'confused') {
    return { p: layout.C, hw: layout.R * 0.75, hh: layout.R * 0.75 };
  }
  const block = layout.blocks[key];
  return { p: { x: block.x, y: block.y }, hw: block.titleW / 2 + layout.fs * 0.4, hh: layout.fs * 0.9, title: true };
}

function arrow(
  link: Cynefin['arrows'][number],
  layout: Geometry,
  theme: Theme,
  id: string,
  measure: PanelCtx['measure'],
): string {
  const fromBox = endBox(link.from, layout);
  const toBox = endBox(link.to, layout);
  // a domain's arrow leaves its title from the side, clear of the description
  // under it: the side facing the other end, or the outer side when above it
  const side = (box: typeof fromBox, other: typeof fromBox): Point => {
    if (!box.title) {
      return box.p;
    }
    const dx = other.p.x - box.p.x;
    const direction = Math.abs(dx) < layout.W / 4 ? (box.p.x < layout.C.x ? -1 : 1) : Math.sign(dx);
    return { x: box.p.x + direction * (box.hw + 2), y: box.p.y };
  };
  const start = side(fromBox, toBox);
  const stop = side(toBox, fromBox);
  const dx = stop.x - start.x;
  const dy = stop.y - start.y;
  const len = Math.hypot(dx, dy) || 1;
  // bend away from the centre, around the domains rather than through them
  let bend = Math.min(len * 0.25, layout.fs * 5);
  const mid = { x: (start.x + stop.x) / 2, y: (start.y + stop.y) / 2 };
  const nx = dy / len;
  const ny = -dx / len;
  const offset = (mid.x - layout.C.x) * nx + (mid.y - layout.C.y) * ny;
  const sign = offset < 0 ? -1 : 1;
  // a chord past the centre bends far enough for its middle to clear the confusion blob
  const inBlob = (point: Point) => Math.hypot(point.x - layout.C.x, point.y - layout.C.y) < layout.R;
  if (!inBlob(start) && !inBlob(stop)) {
    bend = Math.max(bend, Math.min(2 * (layout.R + layout.fs - Math.abs(offset)), len * 0.9));
  }
  const ctrl = { x: mid.x + nx * bend * sign, y: mid.y + ny * bend * sign };
  const trim = (box: typeof fromBox, point: Point) => {
    if (box.title) {
      return point;
    }
    const ux = ctrl.x - box.p.x;
    const uy = ctrl.y - box.p.y;
    const length = Math.hypot(ux, uy) || 1;
    const scale = Math.min(box.hw / (Math.abs(ux / length) || 1e-9), box.hh / (Math.abs(uy / length) || 1e-9)) + 3;
    return { x: box.p.x + (ux / length) * scale, y: box.p.y + (uy / length) * scale };
  };
  const p0 = trim(fromBox, start);
  const p2 = trim(toBox, stop);
  const color = inkColor(link.tone, theme, theme.edge.ink);
  // the line stops short of the tip so its stroke stays under the head
  const angle = Math.atan2(p2.y - ctrl.y, p2.x - ctrl.x);
  const headSize = 10;
  const end = { x: p2.x - Math.cos(angle) * headSize * 0.8, y: p2.y - Math.sin(angle) * headSize * 0.8 };
  const out = [
    `<path d="M${pt(p0)}Q${pt(ctrl)} ${pt(end)}" fill="none" stroke="${color}" stroke-width="1.6"${link.dashed ? ' stroke-dasharray="5 4"' : ''}/>`,
    renderHead(p2, angle, 'arrow', color, 1.6, headSize),
  ];
  if (link.label) {
    const labelAt = { x: 0.25 * p0.x + 0.5 * ctrl.x + 0.25 * p2.x, y: 0.25 * p0.y + 0.5 * ctrl.y + 0.25 * p2.y };
    const labelSize = layout.fs * 0.78;
    const segs = parseInline(link.label);
    const width = segsW(segs, labelSize, theme.mono, measure, 400);
    // keep the label inside the frame
    labelAt.x = Math.min(layout.W - width / 2 - 6, Math.max(width / 2 + 6, labelAt.x));
    labelAt.y = Math.min(layout.H - labelSize, Math.max(labelSize, labelAt.y));
    const background = paper(theme);
    out.push(
      `<rect x="${f(labelAt.x - width / 2 - 4)}" y="${f(labelAt.y - labelSize * 0.75)}" width="${f(width + 8)}" height="${f(labelSize * 1.5)}" rx="${f(labelSize * 0.4)}" fill="${background}" fill-opacity="0.9"/>`,
      `<text x="${f(labelAt.x)}" y="${f(labelAt.y)}" dominant-baseline="central" text-anchor="middle" font-size="${f(labelSize)}" xml:space="preserve">${tspans(segs, { ...nodeInk(theme), text: color }, theme)}</text>`,
    );
  }
  return out.join('');
}
