import type { Point } from '../types.ts';

// connection bits of a cell
export const N = 1;
export const E = 2;
export const S = 4;
export const W = 8;

export class Grid {
  readonly w: number;
  readonly h: number;
  rows: string[][];
  bits: number[][];
  /** cells that hold text, at `y * w + x`: their rows are never squeezed out */
  fixed: Uint8Array;
  /** columns that hold text on any row, even one outside the grid */
  fixedCol: Uint8Array;
  constructor(width: number, height: number) {
    this.w = width;
    this.h = height;
    this.rows = Array.from({ length: height }, () => Array<string>(width).fill(' '));
    this.bits = Array.from({ length: height }, () => Array<number>(width).fill(0));
    this.fixed = new Uint8Array(width * height);
    this.fixedCol = new Uint8Array(width);
  }
  inside(x: number, y: number): boolean {
    return y >= 0 && y < this.h && x >= 0 && x < this.w;
  }
  set(x: number, y: number, char: string): void {
    if (this.inside(x, y)) {
      this.rows[y][x] = char;
    }
  }
  put(x: number, y: number, content: string): void {
    [...content].forEach((char, i) => {
      const cx = x + i;
      this.set(cx, y, char);
      if (cx >= 0 && cx < this.w) {
        this.fixedCol[cx] = 1;
        if (this.inside(cx, y)) {
          this.fixed[y * this.w + cx] = 1;
        }
      }
    });
  }
  /** whether `count` cells from `x` on row `y` are blank and inside the grid */
  free(x: number, y: number, count: number): boolean {
    if (!this.inside(x, y) || !this.inside(x + count - 1, y)) {
      return false;
    }
    for (let i = x; i < x + count; i++) {
      if (this.rows[y][i] !== ' ') {
        return false;
      }
    }
    return true;
  }
  /** joins two neighbouring cells with a line */
  link(a: Point, b: Point): void {
    const direction = b.x > a.x ? E : b.x < a.x ? W : b.y > a.y ? S : N;
    const back = direction === E ? W : direction === W ? E : direction === S ? N : S;
    if (this.inside(a.x, a.y)) {
      this.bits[a.y][a.x] |= direction;
    }
    if (this.inside(b.x, b.y)) {
      this.bits[b.y][b.x] |= back;
    }
  }
  /**
   * Drops repeats of rows that only carry vertical lines through, and of
   * columns that only carry horizontal lines through (keeping two, so arrows
   * stay readable): the scale that fits the widest label leaves the rest of
   * the diagram airy.
   */
  squeeze(): void {
    const passV = (char: string) => ' │╎┃|:#'.includes(char);
    const passH = (char: string) => ' ─╌━-.='.includes(char);
    const keepRows: number[] = [];
    for (let y = 0; y < this.h; y++) {
      const prev = keepRows[keepRows.length - 1];
      const same =
        prev !== undefined &&
        this.rows[y].every((char, x) => char === this.rows[prev][x] && passV(char) && !this.fixed[y * this.w + x]);
      if (!same) {
        keepRows.push(y);
      }
    }
    let rows = keepRows.map((y) => this.rows[y]);
    const keepCols: number[] = [];
    for (let x = 0; x < this.w; x++) {
      const [beforeLast, last] = keepCols.slice(-2);
      const same = (kept: number | undefined) =>
        kept !== undefined && !this.fixedCol[x] && rows.every((row) => row[x] === row[kept] && passH(row[x]));
      if (!(same(beforeLast) && same(last) && last === x - 1 && beforeLast === x - 2)) {
        keepCols.push(x);
      }
    }
    rows = rows.map((row) => keepCols.map((x) => row[x]));
    this.rows = rows;
  }
  toString(): string {
    const lines = this.rows.map((row) => row.join('').replace(/\s+$/, ''));
    while (lines.length && !lines[0]) {
      lines.shift();
    }
    while (lines.length && !lines[lines.length - 1]) {
      lines.pop();
    }
    return lines.join('\n');
  }
}
