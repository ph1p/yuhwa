/**
 * Table rows for card bodies, Markdown style:
 *
 *   | service | p95   |
 *   |---------|-------|      makes the row above a header
 *   | api     | 42ms  |      numeric columns align right
 */
import type { YuhwaPlugin, RowKind, Seg } from '../plugin.ts';
import { f, parseInline, renderSegs, segsW, plain, sumW } from '../plugin.ts';

interface TableRow {
  kind: 'table';
  cells: Seg[][][];
  header: boolean;
  numeric: boolean[];
  /** column widths, set by measure */
  cols?: number[];
}

const NUM_RE = /^[-+~±]?[\d.,]+\s?(%|ms|s|m|h|d|k|kb|mb|gb|x|\/s)?$|^[-–—]$/i;

function splitCells(line: string): string[] {
  let t = line.trim();
  if (t.startsWith('|')) {
    t = t.slice(1);
  }
  if (t.endsWith('|')) {
    t = t.slice(0, -1);
  }
  return t.split('|').map((c) => c.trim());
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
    const t = prev?.kind === 'table' ? (prev as TableRow) : undefined;
    if (cells.every((c) => /^:?-{2,}:?$/.test(c))) {
      if (t && t.cells.length === 1) {
        t.header = true;
      }
      return true;
    }
    const parsed = cells.map(parseInline);
    if (t) {
      t.cells.push(parsed);
      return true;
    }
    return { kind: 'table', cells: [parsed], header: false, numeric: [] };
  },
  finish(r) {
    const n = Math.max(...r.cells.map((c) => c.length));
    for (const c of r.cells) {
      while (c.length < n) {
        c.push([]);
      }
    }
    const body = r.header ? r.cells.slice(1) : r.cells;
    r.numeric = Array.from(
      { length: n },
      (_, i) => body.length > 0 && body.every((c) => !plain(c[i]) || NUM_RE.test(plain(c[i]).trim())),
    );
  },
  measure(r, { fs, lh, mono, measure }) {
    const n = r.cells[0]?.length ?? 0;
    r.cols = Array.from({ length: n }, (_, c) =>
      Math.max(0, ...r.cells.map((row) => segsW(row[c], fs, mono, measure))),
    );
    return {
      w: r.cols.reduce((a, b) => a + b, 0) + gapOf(fs) * Math.max(0, n - 1),
      h: lh * r.cells.length + (r.header ? fs * 0.5 : 0),
    };
  },
  render(r, box, { fs, lh, col, theme }) {
    const out: string[] = [];
    const cw = r.cols ?? [];
    r.cells.forEach((row, ri) => {
      const cy = box.y + lh * (ri + 0.5) + (r.header && ri > 0 ? fs * 0.5 : 0);
      let cx = box.x;
      row.forEach((cell, c) => {
        const x = r.numeric[c] ? cx + cw[c] - sumW(cell) : cx;
        out.push(renderSegs(cell, x, cy, fs, col, theme, r.header && ri === 0));
        cx += cw[c] + gapOf(fs);
      });
    });
    if (r.header) {
      const hy = box.y + lh + fs * 0.25;
      out.push(`<path d="M${f(box.x)},${f(hy)}H${f(box.x + box.w)}" stroke="${col.stroke}" stroke-width="1"/>`);
    }
    return out.join('');
  },
};

export const tables: YuhwaPlugin = {
  name: 'tables',
  rows: [tableRow],
};
