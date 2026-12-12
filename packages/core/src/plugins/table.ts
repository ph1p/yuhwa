/**
 * Table rows for card bodies, Markdown style:
 *
 *   | service | p95   |
 *   |---------|-------|      makes the row above a header
 *   | api     | 42ms  |      numeric columns align right
 */
import type { YuhwaPlugin, RowKind, Seg } from '../plugin.ts';
import { f, parseInline, renderSegs, segsW, splitBars, plain, sumW } from '../plugin.ts';

interface TableRow {
  kind: 'table';
  cells: Seg[][][];
  header: boolean;
  numeric: boolean[];
  /** column widths, set by measure */
  cols?: number[];
}

const NUM_RE = /^[-+~±]?[\d.,]+\s?(%|ms|s|m|h|d|k|kb|mb|gb|x|\/s)?$|^[-–—]$/i;

function splitCells(line: string) {
  let inner = line.trim();
  if (inner.startsWith('|')) {
    inner = inner.slice(1);
  }
  if (inner.endsWith('|')) {
    inner = inner.slice(0, -1);
  }
  return splitBars(inner);
}

const gapOf = (fs: number) => fs * 1.8;

export const tableRow: RowKind<TableRow> = {
  kind: 'table',
  syntax: '| a | b |',
  parse(line, prev) {
    if (!line.startsWith('|')) {
      return null;
    }
    const cells = splitCells(line);
    const table = prev?.kind === 'table' ? (prev as TableRow) : undefined;
    if (cells.every((cell) => /^:?-{2,}:?$/.test(cell))) {
      if (table && table.cells.length === 1) {
        table.header = true;
      }
      return true;
    }
    const parsed = cells.map(parseInline);
    if (table) {
      table.cells.push(parsed);
      return true;
    }
    return { kind: 'table', cells: [parsed], header: false, numeric: [] };
  },
  finish(table) {
    const columns = Math.max(...table.cells.map((row) => row.length));
    for (const row of table.cells) {
      while (row.length < columns) {
        row.push([]);
      }
    }
    const body = table.header ? table.cells.slice(1) : table.cells;
    table.numeric = Array.from(
      { length: columns },
      (_, i) => body.length > 0 && body.every((row) => !plain(row[i]) || NUM_RE.test(plain(row[i]).trim())),
    );
  },
  measure(table, { fs, lh, mono, measure }) {
    const columns = table.cells[0]?.length ?? 0;
    table.cols = Array.from({ length: columns }, (_, c) =>
      Math.max(0, ...table.cells.map((row) => segsW(row[c], fs, mono, measure))),
    );
    return {
      w: table.cols.reduce((sum, width) => sum + width, 0) + gapOf(fs) * Math.max(0, columns - 1),
      h: lh * table.cells.length + (table.header ? fs * 0.5 : 0),
    };
  },
  render(table, box, { fs, lh, col, theme }) {
    const out: string[] = [];
    const colWidths = table.cols ?? [];
    table.cells.forEach((row, rowIdx) => {
      const cy = box.y + lh * (rowIdx + 0.5) + (table.header && rowIdx > 0 ? fs * 0.5 : 0);
      let cx = box.x;
      row.forEach((cell, c) => {
        const x = table.numeric[c] ? cx + colWidths[c] - sumW(cell) : cx;
        out.push(renderSegs(cell, x, cy, fs, col, theme, table.header && rowIdx === 0));
        cx += colWidths[c] + gapOf(fs);
      });
    });
    if (table.header) {
      const ruleY = box.y + lh + fs * 0.25;
      out.push(`<path d="M${f(box.x)},${f(ruleY)}H${f(box.x + box.w)}" stroke="${col.stroke}" stroke-width="1"/>`);
    }
    return out.join('');
  },
};

export const tables: YuhwaPlugin = {
  name: 'tables',
  description: 'Adds a card row that draws a table.',
  rows: [tableRow],
};
