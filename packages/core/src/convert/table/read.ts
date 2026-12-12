import type { Table } from './types.ts';

/** CSV with quotes, embedded line breaks and `""`; the delimiter is a comma, semicolon or tab */
function splitDelimited(text: string, separator: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let position = 0; position < text.length; position++) {
    const char = text[position];
    if (quoted) {
      if (char === '"') {
        if (text[position + 1] === '"') {
          cell += '"';
          position++;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
    } else if (char === '"' && !cell.trim()) {
      quoted = true;
      cell = '';
    } else if (char === separator) {
      row.push(cell.trim());
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[position + 1] === '\n') {
        position++;
      }
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }
  row.push(cell.trim());
  rows.push(row);
  return rows.filter((cells) => cells.some(Boolean));
}

/** the delimiter used most in the header line, outside quotes */
function delimiter(line: string): string {
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0, '|': 0 };
  let quoted = false;
  for (const char of line) {
    if (char === '"') {
      quoted = !quoted;
    } else if (!quoted && char in counts) {
      counts[char]++;
    }
  }
  return Object.entries(counts).reduce((best, entry) => (entry[1] > best[1] ? entry : best), [',', 0])[0];
}

const cellText = (value: unknown): string =>
  value == null
    ? ''
    : Array.isArray(value)
      ? value.map(cellText).filter(Boolean).join(', ')
      : typeof value === 'object'
        ? cellText((value as Record<string, unknown>).name ?? (value as Record<string, unknown>).value ?? '')
        : String(value);

/** nested objects flatten one level per dot: `{fields: {status: {name}}}` → `fields.status` */
function flatten(object: Record<string, unknown>, into: Record<string, string>, prefix = '', depth = 0) {
  for (const [field, value] of Object.entries(object)) {
    const key = prefix + field;
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      depth < 2 &&
      !('name' in value || 'value' in value)
    ) {
      flatten(value as Record<string, unknown>, into, `${key}.`, depth + 1);
    } else {
      into[key] = cellText(value);
    }
  }
}

function fromObjects(list: unknown[]): Table {
  const columns: string[] = [];
  const seen = new Set<string>();
  const flatRecords = list
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item))
    .map((item) => {
      const record: Record<string, string> = {};
      flatten(item, record);
      for (const key of Object.keys(record)) {
        if (!seen.has(key)) {
          seen.add(key);
          columns.push(key);
        }
      }
      return record;
    });
  return { columns, rows: flatRecords.map((record) => columns.map((column) => record[column] ?? '')) };
}

/** reads CSV, TSV, Markdown-style pipe tables or JSON (an array of objects, or an object holding one) */
export function parseTable(text: string): Table {
  const source = text.replace(/^﻿/, '').trim();
  if (!source) {
    return { columns: [], rows: [] };
  }
  if (source[0] === '[' || source[0] === '{') {
    let data: unknown;
    try {
      data = JSON.parse(source);
    } catch (error) {
      throw new Error(`not valid JSON: ${(error as Error).message}`);
    }
    if (!Array.isArray(data) && data && typeof data === 'object') {
      // {"data": [...]}, {"issues": [...]}, {"results": [...]}
      data = Object.values(data).find(
        (value) => Array.isArray(value) && value.some((item) => item && typeof item === 'object'),
      );
    }
    if (!Array.isArray(data)) {
      throw new Error('JSON input needs an array of objects');
    }
    return fromObjects(data);
  }
  const firstLine = source.slice(0, source.indexOf('\n') === -1 ? undefined : source.indexOf('\n'));
  const separator = delimiter(firstLine);
  let rows = splitDelimited(source, separator);
  if (separator === '|') {
    // a Markdown table: drop the outer pipes and the --- row
    rows = rows
      .map((cells) => (cells[0] === '' ? cells.slice(1) : cells))
      .map((cells) => (cells.at(-1) === '' ? cells.slice(0, -1) : cells))
      .filter((cells) => !cells.every((cell) => /^:?-+:?$/.test(cell)));
  }
  const [header = [], ...body] = rows;
  const columns = header.map((title, index) => title || `column ${index + 1}`);
  return { columns, rows: body.map((cells) => columns.map((_, index) => cells[index] ?? '')) };
}
