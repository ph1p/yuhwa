/** Canvas geometry and drawing. */
import type { Box, PanelCtx, Theme } from '../../plugin.ts';
import { esc, f, inkColor, nodeInk, parseInline, perPass, ramp, segsW, startMeasure, tspans } from '../../plugin.ts';
import { chipColors, softFill, wrapWords } from '../shared.ts';
import { type CBlock, type CItem, type Canvas, GRID } from './parse.ts';

export interface Note {
  x: number;
  y: number;
  w: number;
  h: number;
  lines: string[];
  item: CItem;
}

export interface CellBox {
  block: CBlock;
  x: number;
  y: number;
  w: number;
  h: number;
  head: string[];
  hint: string[];
  notes: Note[];
}

export interface Geometry {
  fs: number;
  hfs: number;
  tfs: number;
  nfs: number;
  pad: number;
  cells: CellBox[];
  w: number;
  h: number;
}

/** the hint shows when asked to, or by default on an empty block or one with its own text */
export const showsHint = (cv: Canvas, b: CBlock): boolean =>
  cv.hints === 'show' || (cv.hints === 'auto' && (!b.items.length || b.text !== undefined));

export const geometry: (cv: Canvas, ctx: PanelCtx) => Geometry = perPass(function geometry(
  cv: Canvas,
  ctx: PanelCtx,
): Geometry {
  const mono = ctx.theme.mono;
  const m = startMeasure(ctx.measure);
  const fs = ctx.fs * 0.85;
  const hfs = fs * 1.0;
  const tfs = fs * 0.8;
  const nfs = fs * 0.88;
  const pad = fs * 0.8;
  const gap = fs * 0.5;
  const npad = nfs * 0.55;
  const lh = 1.3;
  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const swot = cv.type === 'swot';
  const W = Math.max(fs * 24, (swot ? fs * 40 : fs * 64) + size.x);
  const unit = W / 10;
  const width = (s: string, at: number, weight = 400) => segsW(parseInline(s), at, mono, m, weight);
  const byKey = new Map(cv.blocks.map((b) => [b.key, b]));

  // each block's content, laid out from the top of its cell
  const cells = GRID[cv.type].map((g) => {
    const block = byKey.get(g.key)!;
    const w = g.w * unit;
    const inner = w - pad * 2;
    const head = wrapWords(block.name, inner, (s) => width(s, hfs, 700));
    const hint = showsHint(cv, block) ? wrapWords(block.text ?? block.hint, inner, (s) => width(s, tfs)) : [];
    let y = pad + head.length * hfs * lh;
    if (hint.length) {
      y += gap * 0.4 + hint.length * tfs * lh;
    }
    // notes in as many columns as fit, each at least this wide
    const per = Math.max(1, Math.floor((inner + gap) / (fs * 11 + gap)));
    const nw = (inner - gap * (per - 1)) / per;
    const notes: Note[] = [];
    let rowH = 0;
    block.items.forEach((item, k) => {
      if (k % per === 0) {
        y += rowH + (k ? gap : gap * 1.2);
        rowH = 0;
      }
      const lines = wrapWords(item.text, nw - npad * 2, (s) => width(s, nfs));
      const h = lines.length * nfs * lh + npad * 2 - nfs * (lh - 1);
      notes.push({ x: pad + (k % per) * (nw + gap), y, w: nw, h, lines, item });
      rowH = Math.max(rowH, h);
    });
    // every note in a row is as tall as the tallest one
    for (let k = 0; k < notes.length; k += per) {
      const row = notes.slice(k, k + per);
      const rh = Math.max(...row.map((n) => n.h));
      for (const n of row) {
        n.h = rh;
      }
    }
    const need = y + rowH + pad;
    return { g, cell: { block, x: g.x * unit, y: 0, w, h: 0, head, hint, notes } as CellBox, need };
  });

  // row heights: each row fits its one-row cells, then a tall cell spreads what it lacks over its rows
  const rows = swot ? 2 : 3;
  const min = swot ? fs * 9 : fs * 8;
  const rh = Array.from({ length: rows }, (_, r) => (r === 2 ? fs * 5.5 : min));
  for (const c of cells) {
    if (c.g.h === 1) {
      rh[c.g.y] = Math.max(rh[c.g.y], c.need);
    }
  }
  for (const c of cells) {
    if (c.g.h > 1) {
      const have = rh.slice(c.g.y, c.g.y + c.g.h).reduce((a, b) => a + b, 0);
      if (c.need > have) {
        for (let r = c.g.y; r < c.g.y + c.g.h; r++) {
          rh[r] += (c.need - have) / c.g.h;
        }
      }
    }
  }
  const extra = Math.max(0, size.y) / rows;
  for (let r = 0; r < rows; r++) {
    rh[r] += extra;
  }
  const at = rh.map((_, r) => rh.slice(0, r).reduce((a, b) => a + b, 0));
  const out = cells.map(({ g, cell }) => {
    cell.y = at[g.y];
    cell.h = rh.slice(g.y, g.y + g.h).reduce((a, b) => a + b, 0);
    return cell;
  });
  return { fs, hfs, tfs, nfs, pad, cells: out, w: W, h: at[rows - 1] + rh[rows - 1] };
});

export function renderCanvas(cv: Canvas, box: Box, ctx: PanelCtx): string {
  const T = ctx.theme;
  const G = geometry(cv, ctx);
  const { pad, hfs, tfs } = G;
  const id = `${ctx.idPrefix ?? 'cv'}-canvas`;
  const line = T.group.stroke;
  const rx = Math.min(T.radius, G.fs);
  const ink = nodeInk(T);
  const out: string[] = [
    `<defs><clipPath id="${id}-clip"><rect width="${f(G.w)}" height="${f(G.h)}" rx="${f(rx)}"/></clipPath></defs>`,
    `<g transform="translate(${f(box.x)},${f(box.y)})">`,
    `<g clip-path="url(#${id}-clip)">`,
  ];
  for (const c of G.cells) {
    out.push(
      `<rect data-part="${esc(c.block.key)}" x="${f(c.x)}" y="${f(c.y)}" width="${f(c.w)}" height="${f(c.h)}" fill="${softFill(c.block.tone, T)}" stroke="${line}" stroke-width="1.2"/>`,
    );
  }
  out.push(
    '</g>',
    `<rect width="${f(G.w)}" height="${f(G.h)}" rx="${f(rx)}" fill="none" stroke="${line}" stroke-width="1.5"/>`,
  );
  for (const c of G.cells) {
    const b = c.block;
    const x = c.x + pad;
    let y = c.y + pad + hfs * 0.65;
    const head = inkColor(b.tone, T, T.node.text);
    for (const l of c.head) {
      out.push(
        `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" font-size="${f(hfs)}" font-weight="700" xml:space="preserve">${tspans(parseInline(l), { ...ink, text: head }, T)}</text>`,
      );
      y += hfs * 1.3;
    }
    if (c.hint.length) {
      y += G.fs * 0.2 - (hfs - tfs) * 0.65;
      for (const l of c.hint) {
        out.push(
          `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" font-size="${f(tfs)}" font-style="italic" xml:space="preserve">${tspans(parseInline(l), { ...ink, text: T.node.sub }, T)}</text>`,
        );
        y += tfs * 1.3;
      }
    }
    for (const n of c.notes) {
      out.push(note(n, c, G, T));
    }
  }
  out.push('</g>');
  return out.join('');
}

function note(n: Note, c: CellBox, G: Geometry, T: Theme): string {
  const { fill, stroke: own, text } = chipColors(n.item.tone, T);
  // an uncoloured note takes its outline from the block's tone
  const stroke = n.item.tone ? own : ((c.block.tone && ramp(c.block.tone, T.dark ? 600 : 300)) ?? T.node.stroke);
  const ink = nodeInk(T, text);
  const x = c.x + n.x;
  const y = c.y + n.y;
  const nfs = G.nfs;
  const r = Math.min(T.radius, nfs * 0.4);
  const out = [
    `<g data-part="${esc(n.item.id)}"><rect x="${f(x)}" y="${f(y)}" width="${f(n.w)}" height="${f(n.h)}" rx="${f(r)}" fill="${fill}" stroke="${stroke}" stroke-width="1"/>`,
  ];
  let ty = y + nfs * 0.55 + nfs * 0.5;
  for (const l of n.lines) {
    out.push(
      `<text x="${f(x + nfs * 0.55)}" y="${f(ty)}" dominant-baseline="central" font-size="${f(nfs)}" xml:space="preserve">${tspans(parseInline(l), ink, T)}</text>`,
    );
    ty += nfs * 1.3;
  }
  out.push('</g>');
  return out.join('');
}

/**
 * where a note dragged to (x, y), inside the canvas, lands: the block under
 * it and the index among that block's other items, in reading order; null
 * outside every block.
 */
export function dropAt(G: Geometry, x: number, y: number, item: CItem): { block: string; index: number } | null {
  const c = G.cells.find((c) => x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h);
  if (!c) {
    return null;
  }
  // a note before the point: above it, or left of it in the same row when the notes sit side by side
  const columns = c.notes.some((n) => n.x !== c.notes[0].x);
  const before = (n: Note) => {
    const cy = c.y + n.y + n.h / 2;
    return columns && Math.abs(cy - y) <= n.h / 2 ? c.x + n.x + n.w / 2 < x : cy < y;
  };
  return { block: c.block.key, index: c.notes.filter((n) => n.item.id !== item.id && before(n)).length };
}
