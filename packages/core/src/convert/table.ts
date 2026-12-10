/**
 * Tables → yuhwa source.
 *
 * CSV, TSV or a JSON array of objects, the way spreadsheets, CRMs, issue
 * trackers and HR tools export them, become a panel: a chart, gantt, kanban,
 * orgchart, calendar, timeline, treemap, sankey or quadrant. Columns are found
 * by their header names ("Amount", "Due date", "Reports to", …), and the kind
 * by the columns there are, so most exports draw without any options.
 * `columns` names a column for a role when the guess is wrong.
 */
import { quote, serializeValue } from '../core/lex.ts';
import type { ConvertResult } from './mermaid.ts';
import { formatSchedule } from '../plugins/gantt/parse.ts';

export interface Table {
  columns: string[];
  rows: string[][];
}

export const TABLE_KINDS: readonly string[] = [
  'chart',
  'gantt',
  'kanban',
  'orgchart',
  'calendar',
  'timeline',
  'treemap',
  'sankey',
  'quadrant',
];
export type TableKind =
  | 'chart'
  | 'gantt'
  | 'kanban'
  | 'orgchart'
  | 'calendar'
  | 'timeline'
  | 'treemap'
  | 'sankey'
  | 'quadrant';

/** what a column means to a panel */
export type Role =
  | 'id'
  | 'label'
  | 'value'
  | 'start'
  | 'end'
  | 'duration'
  | 'status'
  | 'section'
  | 'owner'
  | 'priority'
  | 'progress'
  | 'manager'
  | 'role'
  | 'date'
  | 'text'
  | 'source'
  | 'target'
  | 'x'
  | 'y'
  | 'color';

export const TABLE_ROLES: readonly Role[] = [
  'id',
  'label',
  'value',
  'start',
  'end',
  'duration',
  'status',
  'section',
  'owner',
  'priority',
  'progress',
  'manager',
  'role',
  'date',
  'text',
  'source',
  'target',
  'x',
  'y',
  'color',
];

export interface TableOptions {
  /** the panel to draw; guessed from the columns when left out */
  as?: TableKind;
  title?: string;
  /** chart type (bar, column, line, area, pie, donut, funnel, …) */
  type?: string;
  /** role → column header, for columns the names do not give away; `value` may list several, comma-separated */
  columns?: Partial<Record<Role, string>>;
}

/** header names per role, best first; matched after lower-casing and dropping punctuation */
const NAMES: Record<Role, string[]> = {
  id: ['id', 'key', 'issue key', 'issue id', 'ticket', 'ticket id', 'employee id', 'number'],
  label: [
    'name',
    'full name',
    'title',
    'summary',
    'task',
    'task name',
    'subject',
    'item',
    'label',
    'deal',
    'deal name',
    'product',
    'category',
    'region',
    'country',
    'channel',
    'stage',
    'month',
    'quarter',
    'period',
    'week',
    'year',
    'day',
    'date',
  ],
  value: [
    'value',
    'amount',
    'revenue',
    'sales',
    'total',
    'count',
    'sum',
    'quantity',
    'qty',
    'units',
    'price',
    'deals',
    'budget',
    'cost',
    'profit',
    'hours',
    'points',
    'story points',
    'estimate',
    'size',
  ],
  start: ['start', 'start date', 'starts', 'begin', 'from', 'start time'],
  end: ['end', 'end date', 'ends', 'due', 'due date', 'finish', 'deadline', 'until', 'to', 'target date'],
  duration: ['duration', 'length', 'days', 'weeks'],
  status: ['status', 'state', 'stage', 'column', 'lane'],
  section: ['section', 'epic', 'phase', 'project', 'group', 'workstream', 'team', 'milestone'],
  owner: ['owner', 'assignee', 'assigned to', 'responsible', 'deal owner', 'lead'],
  priority: ['priority', 'prio', 'severity'],
  progress: ['progress', 'percent complete', 'complete', 'done'],
  manager: ['manager', 'reports to', 'manager name', 'line manager', 'supervisor', 'boss'],
  role: ['role', 'position', 'job title', 'job', 'title', 'department'],
  date: [
    'date',
    'day',
    'when',
    'time',
    'timestamp',
    'created',
    'created at',
    'month',
    'week',
    'period',
    'start',
    'start date',
  ],
  text: ['event', 'description', 'title', 'summary', 'name', 'details', 'notes', 'note', 'text'],
  source: ['source', 'from', 'origin'],
  target: ['target', 'to', 'destination'],
  x: ['x', 'effort', 'cost', 'complexity', 'urgency', 'risk'],
  y: ['y', 'impact', 'value', 'importance', 'benefit', 'reach'],
  color: ['color', 'colour'],
};

const normalize = (header: string): string =>
  header
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

// ---------------------------------------------------------------------------
// reading

/** CSV with quotes, embedded line breaks and `""`; the delimiter is a comma, semicolon or tab */
function splitDelimited(text: string, separator: string): string[][] {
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

// ---------------------------------------------------------------------------
// values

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

function isoDate(year: number, month: number, day: number): string | undefined {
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
function mostly(rows: string[][], column: number, test: (cell: string) => boolean): boolean {
  const filled = rows.map((row) => row[column]).filter((cell) => cell !== '');
  return filled.length > 0 && filled.filter(test).length >= filled.length * 0.8;
}

const formatNumber = (number: number): string => String(Math.round(number * 100) / 100);

/** a name for a line `name [props]: …`; quoted when it holds what the line syntax reads */
const lineName = (text: string): string => {
  const collapsed = text.replace(/\s+/g, ' ').trim() || '(blank)';
  return /[[\]:,"#]|^[-*/%]|->|^\d/.test(collapsed) ? quote(collapsed) : collapsed;
};

const props = (values: Record<string, string | undefined>): string => {
  const parts = Object.entries(values)
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([key, value]) => (value === 'true' ? key : `${key}: ${serializeValue(value!)}`));
  return parts.length ? ` [${parts.join(', ')}]` : '';
};

// ---------------------------------------------------------------------------
// columns

class Columns {
  readonly used = new Set<number>();
  readonly numeric: boolean[];
  readonly dates: boolean[];
  readonly table: Table;
  readonly given: Partial<Record<Role, string>>;
  constructor(table: Table, given: Partial<Record<Role, string>>) {
    this.table = table;
    this.given = given;
    this.numeric = table.columns.map((_, column) =>
      mostly(table.rows, column, (cell) => parseNumber(cell) !== undefined),
    );
    this.dates = table.columns.map((_, column) => mostly(table.rows, column, (cell) => parseDate(cell) !== undefined));
  }

  /** the column given for `role`, else the first header that names it; claims it */
  find(role: Role, test: (column: number) => boolean = () => true): number | undefined {
    const column = this.peek(role, test);
    if (column !== undefined) {
      this.used.add(column);
    }
    return column;
  }

  peek(role: Role, test: (column: number) => boolean = () => true): number | undefined {
    const headers = this.table.columns.map(normalize);
    const given = this.given[role];
    if (given) {
      const column = headers.indexOf(normalize(given.split(',')[0]));
      if (column === -1) {
        throw new Error(`no column "${given}" (columns: ${this.table.columns.join(', ')})`);
      }
      return column;
    }
    const free = (column: number) => !this.used.has(column) && test(column);
    for (const name of NAMES[role]) {
      const column = headers.findIndex((header, index) => free(index) && header === name);
      if (column > -1) {
        return column;
      }
    }
    // "Deal Amount", "Close date": a header whose last words name the role
    for (const name of NAMES[role]) {
      const column = headers.findIndex(
        (header, index) =>
          free(index) && name.length > 2 && (header.endsWith(` ${name}`) || header.startsWith(`${name} `)),
      );
      if (column > -1) {
        return column;
      }
    }
    return undefined;
  }

  /** every column given for `role` (comma-separated), or undefined */
  list(role: Role): number[] | undefined {
    const given = this.given[role];
    if (!given) {
      return undefined;
    }
    const headers = this.table.columns.map(normalize);
    return given.split(',').map((header) => {
      const column = headers.indexOf(normalize(header));
      if (column === -1) {
        throw new Error(`no column "${header.trim()}" (columns: ${this.table.columns.join(', ')})`);
      }
      this.used.add(column);
      return column;
    });
  }

  /** the first unclaimed text column */
  text(): number | undefined {
    const column = this.table.columns.findIndex((_, index) => !this.used.has(index) && !this.numeric[index]);
    if (column > -1) {
      this.used.add(column);
    }
    return column > -1 ? column : undefined;
  }
}

/** the panel the columns suit best */
function guess(columns: Columns): TableKind {
  const has = (role: Role, test?: (column: number) => boolean) => columns.peek(role, test) !== undefined;
  const isDate = (column: number) => columns.dates[column];
  const isNumeric = (column: number) => columns.numeric[column];
  const { table } = columns;
  if (has('source') && has('target')) {
    return 'sankey';
  }
  if (has('manager')) {
    return 'orgchart';
  }
  if (has('start', isDate) && (has('end', isDate) || has('duration'))) {
    return 'gantt';
  }
  if (
    has('status', (column) => !isNumeric(column)) &&
    table.columns.some((_, column) => !isNumeric(column) && column !== columns.peek('status'))
  ) {
    return 'kanban';
  }
  if (has('x', isNumeric) && has('y', isNumeric) && table.columns.some((_, column) => !isNumeric(column))) {
    return 'quadrant';
  }
  const dateColumn = table.columns.findIndex((_, column) => isDate(column));
  if (dateColumn > -1) {
    const others = table.columns.map((_, column) => column).filter((column) => column !== dateColumn);
    if (others.length === 1 && isNumeric(others[0])) {
      // one number per day: a contribution-style heatmap when there are many days
      return table.rows.length > 60 ? 'calendar' : 'chart';
    }
    if (others.length && !others.some(isNumeric)) {
      return table.rows.length > 40 ? 'calendar' : 'timeline';
    }
  }
  return 'chart';
}

// ---------------------------------------------------------------------------
// panels

interface Output {
  lines: string[];
  warn: (message: string) => void;
  /** a column's header, for the comment line */
  used: string[];
}

const MAX_ROWS = 200;

/** the unclaimed text column that repeats most, such as a status: counting its values says something */
function mostRepeated(table: Table, columns: Columns, maxDistinct = Infinity): number | undefined {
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
const headersOf = (table: Table, claimed: (number | undefined)[]): string[] =>
  claimed.filter((column) => column !== undefined).map((column) => table.columns[column]);

function chart(table: Table, columns: Columns, output: Output, type?: string): string {
  const values =
    columns.list('value') ??
    [columns.find('value', (column) => columns.numeric[column])].filter((column) => column !== undefined);
  const counting =
    !values.length && !table.columns.some((_, column) => columns.numeric[column] && !columns.dates[column]);
  let label = counting && !columns.given.label ? mostRepeated(table, columns) : undefined;
  if (label !== undefined) {
    columns.used.add(label);
  }
  if (label === undefined && values.length && !columns.given.label) {
    // numbers over time read best as a line along the dates
    label = columns.find('date', (column) => columns.dates[column]);
    const anyDate = table.columns.findIndex((_, column) => columns.dates[column] && !columns.used.has(column));
    if (label === undefined && anyDate > -1) {
      label = anyDate;
      columns.used.add(anyDate);
    }
  }
  label ??= columns.find('label', (column) => !columns.numeric[column] || columns.dates[column]) ?? columns.text();
  if (label === undefined) {
    // only numbers: the first column labels the rest
    label = 0;
    columns.used.add(0);
  }
  const labelColumn = label;
  const series = values.length
    ? values
    : table.columns
        .map((_, column) => column)
        .filter((column) => !columns.used.has(column) && columns.numeric[column] && !columns.dates[column]);
  // one number and a column of a few repeating names (a region, a team): one series per name
  const pivot = series.length === 1 ? mostRepeated(table, columns, 8) : undefined;
  if (pivot !== undefined) {
    columns.used.add(pivot);
  }
  const seriesNames =
    pivot !== undefined
      ? [...new Set(table.rows.map((row) => plain(row[pivot]) || '(blank)'))]
      : series.map((column) => table.columns[column]);
  if (!series.length) {
    // no numbers at all: count the rows per label
    output.used.push(`${table.columns[labelColumn]} (count)`);
  } else {
    output.used.push(
      table.columns[labelColumn],
      ...series.map((column) => table.columns[column]),
      ...(pivot !== undefined ? [table.columns[pivot]] : []),
    );
  }
  // dates group by day, or by month when there are many days
  const byDate = columns.dates[labelColumn];
  const days = new Set(table.rows.map((row) => parseDate(row[labelColumn]) ?? ''));
  // by month when there are many days, when the header says so, or when series would meet on few days
  const sortedDays = [...days].filter(Boolean).sort();
  const spanInDays = sortedDays.length ? (Date.parse(sortedDays.at(-1)!) - Date.parse(sortedDays[0])) / 864e5 : 0;
  const monthly =
    days.size > 31 ||
    /month|monat|mois|mes/i.test(table.columns[labelColumn]) ||
    (pivot !== undefined && spanInDays > 31);
  const categoryOf = (raw: string) => {
    const day = byDate ? parseDate(raw) : undefined;
    return day ? (monthly ? day.slice(0, 7) : day) : raw.trim() || '(blank)';
  };
  const sums = new Map<string, number[]>();
  for (const row of table.rows) {
    const category = categoryOf(row[labelColumn]);
    const totals = sums.get(category) ?? new Array(Math.max(1, seriesNames.length)).fill(0);
    if (pivot !== undefined) {
      totals[seriesNames.indexOf(plain(row[pivot]) || '(blank)')] += parseNumber(row[series[0]]) ?? 0;
    } else if (series.length) {
      series.forEach((column, seriesIndex) => (totals[seriesIndex] += parseNumber(row[column]) ?? 0));
    } else {
      totals[0]++;
    }
    sums.set(category, totals);
  }
  let categories = [...sums.keys()];
  if (byDate) {
    categories.sort();
  }
  if (categories.length > 50) {
    output.warn(`${categories.length} categories; drawing the 50 largest`);
    const total = (category: string) => sums.get(category)!.reduce((sum, amount) => sum + Math.abs(amount), 0);
    const largest = new Set([...categories].sort((first, second) => total(second) - total(first)).slice(0, 50));
    categories = categories.filter((category) => largest.has(category));
  }
  const chartType = type ?? (byDate ? 'line' : categories.length > 8 ? 'bar' : 'column');
  const header = `chart data "${'$TITLE'}" {`;
  const body: string[] = [];
  if (seriesNames.length > 1) {
    body.push(`  axes: ${categories.map((category) => category.replace(/,/g, ' ')).join(', ')}`);
    seriesNames.forEach((seriesName, seriesIndex) =>
      body.push(
        `  ${lineName(seriesName)}: ${categories
          .map((category) => formatNumber(sums.get(category)![seriesIndex]))
          .join(', ')}`,
      ),
    );
  } else {
    for (const category of categories) {
      body.push(`  ${lineName(category)}: ${formatNumber(sums.get(category)![0])}`);
    }
  }
  output.lines.push(header, `  type: ${chartType}`, '', ...body, '}');
  return chartType;
}

const DONE = /^(done|closed|complete|completed|resolved|finished|shipped|won|closed won)$/i;
const ACTIVE = /^(in progress|doing|active|started|ongoing|in review|review|wip)$/i;

/** workflow order for status columns; unknown ones keep their place after the known */
const STATUS_ORDER: [RegExp, number][] = [
  [/^(backlog|icebox|ideas?)$/i, 0],
  [/^(to ?do|open|new|planned|ready|not started|selected for development)$/i, 1],
  [/^(in progress|doing|active|started|ongoing|wip|in development)$/i, 2],
  [/^(review|in review|code review|qa|testing|in qa|verify)$/i, 3],
  [/^(blocked|on hold|waiting)$/i, 4],
  [/^(done|closed|complete|completed|resolved|finished|shipped)$/i, 5],
];
const statusRank = (status: string) => STATUS_ORDER.find(([pattern]) => pattern.test(status.trim()))?.[1] ?? 2.5;

function priority(raw: string | undefined): string | undefined {
  const level = raw?.trim().toLowerCase();
  if (!level) {
    return undefined;
  }
  if (/^(highest|high|critical|urgent|blocker|p0|p1|1)$/.test(level)) {
    return 'high';
  }
  if (/^(medium|normal|major|p2|2)$/.test(level)) {
    return 'medium';
  }
  if (/^(low|lowest|minor|trivial|p3|p4|3|4)$/.test(level)) {
    return 'low';
  }
  return undefined;
}

const plain = (text: string) => text.replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim();

function kanban(table: Table, columns: Columns, output: Output) {
  const status = columns.find('status', (column) => !columns.numeric[column]);
  if (status === undefined) {
    throw new Error('kanban needs a status column (status, state, stage)');
  }
  const label = columns.find('label', (column) => !columns.numeric[column]) ?? columns.text();
  if (label === undefined) {
    throw new Error('kanban needs a column for the card text (name, title, summary)');
  }
  const id = columns.find('id');
  const owner = columns.find('owner');
  const priorityColumn = columns.find('priority');
  output.used.push(...headersOf(table, [status, label, id, owner, priorityColumn]));
  const rowsByStatus = new Map<string, string[][]>();
  for (const row of table.rows) {
    const statusName = plain(row[status]) || 'No status';
    rowsByStatus.set(statusName, [...(rowsByStatus.get(statusName) ?? []), row]);
  }
  const lanes = [...rowsByStatus.keys()]
    .map((statusName, firstSeen) => ({ statusName, firstSeen }))
    .sort(
      (first, second) =>
        statusRank(first.statusName) - statusRank(second.statusName) || first.firstSeen - second.firstSeen,
    );
  output.lines.push(`kanban data "$TITLE" {`);
  for (const { statusName } of lanes) {
    output.lines.push(`  ${statusName}`);
    for (const row of rowsByStatus.get(statusName)!) {
      const text = plain(row[label]) || '(untitled)';
      output.lines.push(
        `    ${text}${props({
          owner: owner !== undefined ? row[owner] : undefined,
          ticket: id !== undefined ? row[id] : undefined,
          priority: priority(priorityColumn !== undefined ? row[priorityColumn] : undefined),
        })}`,
      );
    }
  }
  output.lines.push('}');
}

const LENGTH_RE = /^\d+(?:\.\d+)?\s*(?:h|d|w|mo|q|y)$/i;

function gantt(table: Table, columns: Columns, output: Output) {
  const start =
    columns.find('start', (column) => columns.dates[column]) ?? columns.find('date', (column) => columns.dates[column]);
  if (start === undefined) {
    throw new Error('gantt needs a start date column (start, start date, begin)');
  }
  const end = columns.find('end', (column) => columns.dates[column]);
  const duration = columns.find('duration');
  const label = columns.find('label', (column) => !columns.numeric[column] && !columns.dates[column]) ?? columns.text();
  const section = columns.find('section', (column) => !columns.numeric[column]);
  const status = columns.find('status');
  const progress = columns.find('progress');
  const owner = columns.find('owner');
  output.used.push(...headersOf(table, [label, start, end, duration, section, status, owner]));
  const sections = new Map<string, string[][]>();
  for (const row of table.rows) {
    const sectionName = section !== undefined ? plain(row[section]) : '';
    sections.set(sectionName, [...(sections.get(sectionName) ?? []), row]);
  }
  output.lines.push(`gantt data "$TITLE" {`);
  let taskCount = 0;
  let skipped = 0;
  for (const [sectionName, rows] of sections) {
    if (sectionName) {
      output.lines.push(`  --- ${sectionName.replace(/-{3,}/g, '-')} ---`);
    }
    for (const row of rows) {
      const from = parseDate(row[start]);
      if (!from) {
        skipped++;
        continue;
      }
      const to = end !== undefined ? parseDate(row[end]) : undefined;
      const durationText = duration !== undefined ? row[duration].trim() : '';
      const length =
        to && to >= from
          ? to
          : LENGTH_RE.test(durationText)
            ? durationText.replace(/\s+/g, '')
            : parseNumber(durationText) !== undefined
              ? `${formatNumber(parseNumber(durationText)!)}d`
              : '1d';
      const statusText = status !== undefined ? row[status].trim() : '';
      const percent = progress !== undefined ? parseNumber(row[progress]) : undefined;
      const flag = DONE.test(statusText) ? 'done' : ACTIVE.test(statusText) ? 'active' : undefined;
      taskCount++;
      output.lines.push(
        `  t${taskCount} ${quote(plain(label !== undefined ? row[label] : '') || `Task ${taskCount}`)}${props({
          [flag ?? '']: flag ? 'true' : undefined,
          milestone: length === from || length === '0d' ? 'true' : undefined,
          progress:
            percent !== undefined && !flag
              ? `${formatNumber(percent <= 1 && percent > 0 ? percent * 100 : percent)}%`
              : undefined,
          owner: owner !== undefined ? row[owner] : undefined,
        })}: ${length === from || length === '0d' ? from : formatSchedule(from, length)}`,
      );
      if (taskCount >= MAX_ROWS) {
        break;
      }
    }
  }
  if (skipped) {
    output.warn(`${skipped} row(s) without a readable start date were left out`);
  }
  output.lines.push('}');
}

function orgchart(table: Table, columns: Columns, output: Output) {
  const manager = columns.find('manager');
  if (manager === undefined) {
    throw new Error('orgchart needs a manager column (manager, reports to)');
  }
  const label = columns.find('label', (column) => !columns.numeric[column]) ?? columns.text();
  if (label === undefined) {
    throw new Error('orgchart needs a name column');
  }
  const id = columns.find('id');
  const role = columns.find('role', (column) => !columns.numeric[column]);
  output.used.push(...headersOf(table, [label, manager, role]));
  const people = table.rows.filter((row) => row[label].trim());
  const keysOf = (row: string[]) => [
    row[label].trim().toLowerCase(),
    id !== undefined ? row[id].trim().toLowerCase() : '',
  ];
  const personByKey = new Map<string, number>();
  people.forEach((row, person) =>
    keysOf(row).forEach((key) => key && !personByKey.has(key) && personByKey.set(key, person)),
  );
  const managerOf = people.map((row, person) => {
    const boss = personByKey.get(row[manager].trim().toLowerCase());
    return boss === undefined || boss === person ? -1 : boss;
  });
  const reports = people.map(() => [] as number[]);
  managerOf.forEach((boss, person) => boss > -1 && reports[boss].push(person));
  const drawn = new Set<number>();
  output.lines.push(`orgchart data "$TITLE" {`);
  const emit = (person: number, depth: number) => {
    if (drawn.has(person)) {
      return;
    }
    drawn.add(person);
    const row = people[person];
    output.lines.push(
      `${'  '.repeat(depth + 1)}${lineName(row[label])}${props({ role: role !== undefined ? row[role] : undefined })}`,
    );
    reports[person].forEach((report) => emit(report, Math.min(depth + 1, 30)));
  };
  people.forEach((_, person) => managerOf[person] === -1 && emit(person, 0));
  // whoever is left reports in a circle; draw them from the top
  people.forEach((_, person) => {
    if (!drawn.has(person)) {
      output.warn(`"${people[person][label]}" is part of a reporting loop`);
      emit(person, 0);
    }
  });
  output.lines.push('}');
}

function datedRows(table: Table, columns: Columns, output: Output) {
  let date =
    columns.find('date', (column) => columns.dates[column]) ?? columns.find('start', (column) => columns.dates[column]);
  if (date === undefined) {
    const anyDate = table.columns.findIndex((_, column) => columns.dates[column] && !columns.used.has(column));
    date = anyDate > -1 ? anyDate : undefined;
    columns.used.add(anyDate);
  }
  if (date === undefined) {
    throw new Error('needs a date column (date, day, when)');
  }
  const dateColumn = date;
  const rows = table.rows
    .map((row) => ({ row, day: parseDate(row[dateColumn]) }))
    .filter((entry): entry is { row: string[]; day: string } => !!entry.day)
    .sort((first, second) => (first.day < second.day ? -1 : first.day > second.day ? 1 : 0));
  if (rows.length < table.rows.length) {
    output.warn(`${table.rows.length - rows.length} row(s) without a readable date were left out`);
  }
  return { date: dateColumn, rows };
}

function calendar(table: Table, columns: Columns, output: Output) {
  const { date, rows } = datedRows(table, columns, output);
  const end = columns.find('end', (column) => columns.dates[column]);
  const value = columns.find('value', (column) => columns.numeric[column]);
  const text =
    value === undefined ? (columns.find('text', (column) => !columns.numeric[column]) ?? columns.text()) : undefined;
  const heatmap = value !== undefined || text === undefined;
  output.used.push(...headersOf(table, [date, end, value, text]));
  output.lines.push(`calendar data "$TITLE" {`, ...(heatmap ? ['  type: heatmap', ''] : []));
  for (const { row, day } of rows) {
    if (heatmap) {
      output.lines.push(`  ${day}: ${value !== undefined ? formatNumber(parseNumber(row[value]) ?? 0) : 1}`);
    } else {
      const until = end !== undefined ? parseDate(row[end]) : undefined;
      output.lines.push(`  ${day}${until && until > day ? `..${until}` : ''}: ${plain(row[text!]) || '-'}`);
    }
  }
  output.lines.push('}');
}

function timeline(table: Table, columns: Columns, output: Output) {
  const { date, rows } = datedRows(table, columns, output);
  const text = columns.find('text', (column) => !columns.numeric[column]) ?? columns.text();
  const detail = columns.find('text', (column) => !columns.numeric[column] && !columns.dates[column]);
  output.used.push(...headersOf(table, [date, text, detail]));
  output.lines.push(`timeline data "$TITLE" {`);
  for (const { row, day } of rows.slice(0, MAX_ROWS)) {
    output.lines.push(`  ${day}: ${plain(text !== undefined ? row[text] : '') || '-'}`);
    if (detail !== undefined && row[detail].trim()) {
      output.lines.push(`    - ${plain(row[detail])}`);
    }
  }
  output.lines.push('}');
}

function treemap(table: Table, columns: Columns, output: Output) {
  const value = (columns.list('value') ?? [columns.find('value', (column) => columns.numeric[column])])[0];
  const textColumns = table.columns
    .map((_, column) => column)
    .filter((column) => !columns.used.has(column) && !columns.numeric[column]);
  const undated = textColumns.filter((column) => !columns.dates[column]);
  const levels = (columns.list('label') ?? (undated.length ? undated : textColumns)).slice(0, 4);
  if (!levels.length) {
    throw new Error('treemap needs at least one text column to group by');
  }
  const sizeColumn =
    value ?? table.columns.findIndex((_, column) => columns.numeric[column] && !levels.includes(column));
  output.used.push(
    ...levels.map((column) => table.columns[column]),
    sizeColumn > -1 ? table.columns[sizeColumn] : '(count)',
  );
  interface TreeNode {
    children: Map<string, TreeNode>;
    value: number;
  }
  const root: TreeNode = { children: new Map(), value: 0 };
  for (const row of table.rows) {
    let node = root;
    for (const level of levels) {
      const key = plain(row[level]) || '(blank)';
      if (!node.children.has(key)) {
        node.children.set(key, { children: new Map(), value: 0 });
      }
      node = node.children.get(key)!;
    }
    node.value += sizeColumn > -1 ? Math.max(0, parseNumber(row[sizeColumn]) ?? 0) : 1;
  }
  output.lines.push(`treemap data "$TITLE" {`);
  const emit = (parent: TreeNode, depth: number) => {
    for (const [key, child] of parent.children) {
      output.lines.push(
        `${'  '.repeat(depth + 1)}${lineName(key)}${child.children.size ? '' : `: ${formatNumber(child.value)}`}`,
      );
      emit(child, depth + 1);
    }
  };
  emit(root, 0);
  output.lines.push('}');
}

function sankey(table: Table, columns: Columns, output: Output) {
  const source = columns.find('source');
  const target = columns.find('target');
  if (source === undefined || target === undefined) {
    throw new Error('sankey needs source and target columns (source/from, target/to)');
  }
  const value = columns.find('value', (column) => columns.numeric[column]);
  output.used.push(...headersOf(table, [source, target, value]));
  const flows = new Map<string, number>();
  for (const row of table.rows) {
    const from = plain(row[source]);
    const to = plain(row[target]);
    if (from && to && from !== to) {
      const key = JSON.stringify([from, to]);
      flows.set(key, (flows.get(key) ?? 0) + (value !== undefined ? (parseNumber(row[value]) ?? 0) : 1));
    }
  }
  const csvCell = (text: string) => (/[",]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);
  output.lines.push(`sankey data "$TITLE" {`);
  for (const [key, amount] of flows) {
    const [from, to] = JSON.parse(key) as [string, string];
    if (amount > 0) {
      output.lines.push(`  ${csvCell(from)},${csvCell(to)},${formatNumber(amount)}`);
    }
  }
  output.lines.push('}');
}

function quadrant(table: Table, columns: Columns, output: Output) {
  const x = columns.find('x', (column) => columns.numeric[column]);
  const y = columns.find('y', (column) => columns.numeric[column]);
  if (x === undefined || y === undefined) {
    throw new Error('quadrant needs two number columns (x and y, or effort and impact)');
  }
  const label = columns.find('label', (column) => !columns.numeric[column]) ?? columns.text();
  output.used.push(...headersOf(table, [label, x, y]));
  const xValues = table.rows.map((row) => parseNumber(row[x]) ?? 0);
  const yValues = table.rows.map((row) => parseNumber(row[y]) ?? 0);
  /** maps values onto 0..1, unless they already are */
  const scaleTo01 = (values: number[]) => {
    const min = Math.min(0, ...values);
    const max = Math.max(...values);
    return (value: number) => (max <= 1 && min >= 0 ? value : max > min ? (value - min) / (max - min) : 0.5);
  };
  const scaleX = scaleTo01(xValues);
  const scaleY = scaleTo01(yValues);
  const axisName = (column: number) => plain(table.columns[column]).replace(/->|,/g, '-');
  output.lines.push(
    `quadrant data "$TITLE" {`,
    `  x-axis: Low ${axisName(x)}, High ${axisName(x)}`,
    `  y-axis: Low ${axisName(y)}, High ${axisName(y)}`,
  );
  table.rows.slice(0, MAX_ROWS).forEach((row, index) => {
    const pointName = label !== undefined ? row[label] : `Item ${index + 1}`;
    output.lines.push(
      `  ${lineName(pointName)} at ${formatNumber(scaleX(xValues[index]))} ${formatNumber(scaleY(yValues[index]))}`,
    );
  });
  output.lines.push('}');
}

const DRAW: Record<TableKind, (table: Table, columns: Columns, output: Output, type?: string) => void> = {
  chart,
  gantt,
  kanban,
  orgchart,
  calendar,
  timeline,
  treemap,
  sankey,
  quadrant,
};

/** a table (CSV, TSV, Markdown or JSON text, or a parsed `Table`) as a yuhwa panel */
export function fromTable(input: string | Table, opts: TableOptions = {}): ConvertResult {
  const warnings: ConvertResult['warnings'] = [];
  const table = typeof input === 'string' ? parseTable(input) : input;
  if (!table.columns.length || !table.rows.length) {
    throw new Error('the table is empty (it needs a header row and at least one row)');
  }
  if (opts.as && !TABLE_KINDS.includes(opts.as)) {
    throw new Error(`unknown kind "${opts.as}" (use ${TABLE_KINDS.join(', ')})`);
  }
  const columns = new Columns(table, opts.columns ?? {});
  const kind = opts.as ?? guess(columns);
  const output: Output = { lines: [], warn: (message) => warnings.push({ line: 0, message }), used: [] };
  const rowCount = table.rows.length;
  if (rowCount > 2000 && kind !== 'chart' && kind !== 'calendar' && kind !== 'treemap' && kind !== 'sankey') {
    table.rows = table.rows.slice(0, 2000);
    output.warn(`${rowCount} rows; drawing the first 2000`);
  }
  DRAW[kind](table, columns, output, opts.type);
  const title = (opts.title ?? 'Data').replace(/[\\"]/g, '');
  const otherKinds = TABLE_KINDS.filter((other) => other !== kind).join('|');
  const source = [
    `// ${kind} from the columns ${output.used.map((header) => `"${header.replace(/\n/g, ' ')}"`).join(', ')}; --as ${otherKinds} draws another`,
    ...output.lines.map((line) => line.replace('$TITLE', title)),
    '',
  ].join('\n');
  return { source, warnings };
}
