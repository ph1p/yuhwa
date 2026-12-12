/** Canvas geometry and drawing. */
import type { Box, PanelCtx, Theme } from '../../plugin.ts';
import { esc, f, inkColor, nodeInk, parseInline, perPass, ramp, segsW, startMeasure, tspans } from '../../plugin.ts';
import { chipColors, softFill, wrapWords, maxOf } from '../shared.ts';
import { type CBlock, type CItem, type Canvas, GRID } from './parse.ts';

interface Note {
  x: number;
  y: number;
  w: number;
  h: number;
  lines: string[];
  item: CItem;
}

interface CellBox {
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
const showsHint = (cv: Canvas, block: CBlock): boolean =>
  cv.hints === 'show' || (cv.hints === 'auto' && (!block.items.length || block.text !== undefined));

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

export const geometry: (cv: Canvas, ctx: PanelCtx) => Geometry = perPass(function geometry(
  cv: Canvas,
  ctx: PanelCtx,
): Geometry {
  const mono = ctx.theme.mono;
  const measurer = startMeasure(ctx.measure);
  const fs = ctx.fs * 0.85;
  const hfs = fs * 1.0;
  const tfs = fs * 0.8;
  const nfs = fs * 0.88;
  const pad = fs * 0.8;
  const gap = fs * 0.5;
  const npad = nfs * 0.55;
  const lineHeight = 1.3;
  const size = ctx.offsets.size ?? { x: 0, y: 0 };
  const swot = cv.type === 'swot';
  const W = Math.max(fs * 24, (swot ? fs * 40 : fs * 64) + size.x);
  const unit = W / 10;
  const width = (text: string, at: number, weight = 400) => segsW(parseInline(text), at, mono, measurer, weight);
  const byKey = new Map(cv.blocks.map((block) => [block.key, block]));

  // each block's content, laid out from the top of its cell
  const cells = GRID[cv.type].map((slot) => {
    const block = byKey.get(slot.key)!;
    const cellW = slot.w * unit;
    const inner = cellW - pad * 2;
    const head = wrapWords(block.name, inner, (text) => width(text, hfs, 700));
    const hint = showsHint(cv, block) ? wrapWords(block.text ?? block.hint, inner, (text) => width(text, tfs)) : [];
    let y = pad + head.length * hfs * lineHeight;
    if (hint.length) {
      y += gap * 0.4 + hint.length * tfs * lineHeight;
    }
    // notes in as many columns as fit, each at least this wide
    const perRow = Math.max(1, Math.floor((inner + gap) / (fs * 11 + gap)));
    const noteW = (inner - gap * (perRow - 1)) / perRow;
    const notes: Note[] = [];
    let rowH = 0;
    block.items.forEach((item, index) => {
      if (index % perRow === 0) {
        y += rowH + (index ? gap : gap * 1.2);
        rowH = 0;
      }
      const lines = wrapWords(item.text, noteW - npad * 2, (text) => width(text, nfs));
      const noteH = lines.length * nfs * lineHeight + npad * 2 - nfs * (lineHeight - 1);
      notes.push({ x: pad + (index % perRow) * (noteW + gap), y, w: noteW, h: noteH, lines, item });
      rowH = Math.max(rowH, noteH);
    });
    // every note in a row is as tall as the tallest one
    for (let first = 0; first < notes.length; first += perRow) {
      const row = notes.slice(first, first + perRow);
      const tallest = maxOf(row.map((note) => note.h));
      for (const note of row) {
        note.h = tallest;
      }
    }
    const need = y + rowH + pad;
    return { slot, cell: { block, x: slot.x * unit, y: 0, w: cellW, h: 0, head, hint, notes }, need };
  });

  // row heights: each row fits its one-row cells, then a tall cell spreads what it lacks over its rows
  const rows = swot ? 2 : 3;
  const min = swot ? fs * 9 : fs * 8;
  const rowHeights = Array.from({ length: rows }, (_, row) => (row === 2 ? fs * 5.5 : min));
  for (const { slot, need } of cells) {
    if (slot.h === 1) {
      rowHeights[slot.y] = Math.max(rowHeights[slot.y], need);
    }
  }
  for (const { slot, need } of cells) {
    if (slot.h > 1) {
      const have = sum(rowHeights.slice(slot.y, slot.y + slot.h));
      if (need > have) {
        for (let row = slot.y; row < slot.y + slot.h; row++) {
          rowHeights[row] += (need - have) / slot.h;
        }
      }
    }
  }
  const extra = Math.max(0, size.y) / rows;
  for (let row = 0; row < rows; row++) {
    rowHeights[row] += extra;
  }
  const rowTops = rowHeights.map((_, row) => sum(rowHeights.slice(0, row)));
  const out = cells.map(({ slot, cell }) => {
    cell.y = rowTops[slot.y];
    cell.h = sum(rowHeights.slice(slot.y, slot.y + slot.h));
    return cell;
  });
  return { fs, hfs, tfs, nfs, pad, cells: out, w: W, h: rowTops[rows - 1] + rowHeights[rows - 1] };
});

export function renderCanvas(cv: Canvas, box: Box, ctx: PanelCtx): string {
  const theme = ctx.theme;
  const geo = geometry(cv, ctx);
  const { pad, hfs, tfs } = geo;
  const id = `${ctx.idPrefix ?? 'cv'}-canvas`;
  const line = theme.group.stroke;
  const rx = Math.min(theme.radius, geo.fs);
  const ink = nodeInk(theme);
  const out: string[] = [
    `<defs><clipPath id="${id}-clip"><rect width="${f(geo.w)}" height="${f(geo.h)}" rx="${f(rx)}"/></clipPath></defs>`,
    `<g transform="translate(${f(box.x)},${f(box.y)})">`,
    `<g clip-path="url(#${id}-clip)">`,
  ];
  for (const cell of geo.cells) {
    out.push(
      `<rect data-part="${esc(cell.block.key)}" x="${f(cell.x)}" y="${f(cell.y)}" width="${f(cell.w)}" height="${f(cell.h)}" fill="${softFill(cell.block.tone, theme)}" stroke="${line}" stroke-width="1.2"/>`,
    );
  }
  out.push(
    '</g>',
    `<rect width="${f(geo.w)}" height="${f(geo.h)}" rx="${f(rx)}" fill="none" stroke="${line}" stroke-width="1.5"/>`,
  );
  for (const cell of geo.cells) {
    const x = cell.x + pad;
    let y = cell.y + pad + hfs * 0.65;
    const head = inkColor(cell.block.tone, theme, theme.node.text);
    for (const text of cell.head) {
      out.push(
        `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" font-size="${f(hfs)}" font-weight="700" xml:space="preserve">${tspans(parseInline(text), { ...ink, text: head }, theme)}</text>`,
      );
      y += hfs * 1.3;
    }
    if (cell.hint.length) {
      y += geo.fs * 0.2 - (hfs - tfs) * 0.65;
      for (const text of cell.hint) {
        out.push(
          `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" font-size="${f(tfs)}" font-style="italic" xml:space="preserve">${tspans(parseInline(text), { ...ink, text: theme.node.sub }, theme)}</text>`,
        );
        y += tfs * 1.3;
      }
    }
    for (const noteBox of cell.notes) {
      out.push(note(noteBox, cell, geo, theme));
    }
  }
  out.push('</g>');
  return out.join('');
}

function note(noteBox: Note, cell: CellBox, geo: Geometry, theme: Theme): string {
  const { fill, stroke: own, text } = chipColors(noteBox.item.tone, theme);
  // an uncolored note takes its outline from the block's tone
  const stroke = noteBox.item.tone
    ? own
    : ((cell.block.tone && ramp(cell.block.tone, theme.dark ? 600 : 300)) ?? theme.node.stroke);
  const ink = nodeInk(theme, text);
  const x = cell.x + noteBox.x;
  const y = cell.y + noteBox.y;
  const nfs = geo.nfs;
  const radius = Math.min(theme.radius, nfs * 0.4);
  const out = [
    `<g data-part="${esc(noteBox.item.id)}"><rect x="${f(x)}" y="${f(y)}" width="${f(noteBox.w)}" height="${f(noteBox.h)}" rx="${f(radius)}" fill="${fill}" stroke="${stroke}" stroke-width="1"/>`,
  ];
  let textY = y + nfs * 0.55 + nfs * 0.5;
  for (const line of noteBox.lines) {
    out.push(
      `<text x="${f(x + nfs * 0.55)}" y="${f(textY)}" dominant-baseline="central" font-size="${f(nfs)}" xml:space="preserve">${tspans(parseInline(line), ink, theme)}</text>`,
    );
    textY += nfs * 1.3;
  }
  out.push('</g>');
  return out.join('');
}

/**
 * where a note dragged to (x, y), inside the canvas, lands: the block under
 * it and the index among that block's other items, in reading order; null
 * outside every block.
 */
export function dropAt(geo: Geometry, x: number, y: number, item: CItem): { block: string; index: number } | null {
  const cell = geo.cells.find((box) => x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h);
  if (!cell) {
    return null;
  }
  // a note before the point: above it, or left of it in the same row when the notes sit side by side
  const columns = cell.notes.some((noteBox) => noteBox.x !== cell.notes[0].x);
  const before = (noteBox: Note) => {
    const centerY = cell.y + noteBox.y + noteBox.h / 2;
    return columns && Math.abs(centerY - y) <= noteBox.h / 2 ? cell.x + noteBox.x + noteBox.w / 2 < x : centerY < y;
  };
  return {
    block: cell.block.key,
    index: cell.notes.filter((noteBox) => noteBox.item.id !== item.id && before(noteBox)).length,
  };
}
