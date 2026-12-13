import type { Columns } from './columns.ts';
import type { Table } from './types.ts';

export interface Output {
  lines: string[];
  warn: (message: string) => void;
  /** a column's header, for the comment line */
  used: string[];
}

export const MAX_ROWS = 200;

/** the unclaimed text column that repeats most, such as a status: counting its values says something */
export function mostRepeated(table: Table, columns: Columns, maxDistinct: number = Infinity): number | undefined {
  let best: number | undefined;
  let bestSize = Infinity;
  table.columns.forEach((_, column) => {
    if (columns.used.has(column) || columns.numeric[column] || columns.dates[column]) {
      return;
    }
    const size = new Set(table.rows.map((row) => row[column].trim())).size;
    if (size > 1 && size < table.rows.length && size <= maxDistinct && size < bestSize) {
      best = column;
      bestSize = size;
    }
  });
  return best;
}

/** the header names of the claimed columns, for the comment line */
export const headersOf = (table: Table, claimed: (number | undefined)[]): string[] =>
  claimed.filter((column) => column !== undefined).map((column) => table.columns[column]);

export const plain = (text: string): string => text.replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim();
