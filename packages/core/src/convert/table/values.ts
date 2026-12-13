import { quote, serializeValue } from '../../core/lex.ts';

/** a number as people write it: 1,234.50 · 1.234,50 € · $12k · 45% · (300) */
export function parseNumber(raw: string): number | undefined {
  let text = raw.trim();
  if (!text) {
    return undefined;
  }
  const negative = /^\(.*\)$/.test(text);
  text = text.replace(/^\(|\)$/g, '');
  const scale = /\d\s*[kK]$/.test(text) ? 1e3 : /\d\s*M$/.test(text) ? 1e6 : /\d\s*(?:bn|B)$/.test(text) ? 1e9 : 1;
  text = text.replace(/(?<=\d)\s*(?:[kKM]|bn|B)$/, '');
  // only a currency sign or code may wrap the number: WEB-1 is an id, not -1
  text = text
    .replace(/[\s '’]/g, '')
    .replace(/^([+-]?)(?:[A-Z]{3}|[$€£¥₩₹])(?=[\d.,])/, '$1')
    .replace(/(?:%|[A-Z]{3}|[$€£¥₩₹])$/, '');
  if (!/^[+-]?[\d.,]+$/.test(text)) {
    return undefined;
  }
  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    text = lastComma > lastDot ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  } else if (lastComma > -1) {
    text = /^[+-]?\d{1,3}(,\d{3})+$/.test(text) ? text.replace(/,/g, '') : text.replace(',', '.');
  } else if (/^[+-]?\d{1,3}(\.\d{3}){2,}$/.test(text)) {
    text = text.replace(/\./g, '');
  }
  const number = Number(text) * scale;
  return Number.isFinite(number) ? (negative ? -number : number) : undefined;
}

const twoDigits = (number: number) => String(number).padStart(2, '0');

function isoDate(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? `${year}-${twoDigits(month)}-${twoDigits(day)}`
    : undefined;
}

/** a day as `YYYY-MM-DD`: ISO (with time), 2025/01/31, 31.01.2025, 01/31/2025 or 31/01/2025 */
export function parseDate(raw: string): string | undefined {
  const text = raw.trim();
  let match = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/);
  if (match) {
    return isoDate(+match[1], +match[2], +match[3]);
  }
  match = text.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s.*)?$/);
  if (match) {
    return isoDate(+match[3], +match[2], +match[1]);
  }
  match = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s.*)?$/);
  if (match) {
    // month first unless the first number cannot be a month
    return +match[1] > 12 ? isoDate(+match[3], +match[2], +match[1]) : isoDate(+match[3], +match[1], +match[2]);
  }
  return undefined;
}

/** `true` when most of the column's filled cells pass `test` */
export function mostly(rows: string[][], column: number, test: (cell: string) => boolean): boolean {
  const filled = rows.map((row) => row[column]).filter((cell) => cell !== '');
  return filled.length > 0 && filled.filter(test).length >= filled.length * 0.8;
}

export const formatNumber = (number: number): string => String(Math.round(number * 100) / 100);

/** a name for a line `name [props]: …`; quoted when it holds what the line syntax reads */
export const lineName = (text: string): string => {
  const collapsed = text.replace(/\s+/g, ' ').trim() || '(blank)';
  return /[[\]:,"#]|^[-*/%]|->|^\d/.test(collapsed) ? quote(collapsed) : collapsed;
};

export const props = (values: Record<string, string | undefined>): string => {
  const parts = Object.entries(values)
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([key, value]) => (value === 'true' ? key : `${key}: ${serializeValue(value!)}`));
  return parts.length ? ` [${parts.join(', ')}]` : '';
};
