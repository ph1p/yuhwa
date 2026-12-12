import { mostly, parseDate, parseNumber } from './values.ts';
import type { Role, Table, TableKind } from './types.ts';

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

const normalize = (header: string) =>
  header
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

export class Columns {
  readonly used: Set<number> = new Set<number>();
  readonly numeric: boolean[];
  readonly dates: boolean[];
  readonly table: Table;
  readonly headers: string[];
  readonly given: Partial<Record<Role, string>>;
  constructor(table: Table, given: Partial<Record<Role, string>>) {
    this.table = table;
    this.headers = table.columns.map(normalize);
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
    const { headers } = this;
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
    const { headers } = this;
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
export function guess(columns: Columns): TableKind {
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
