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
import type { ConvertResult } from './mermaid.ts';
import { chart, quadrant, sankey, treemap } from './table/charts.ts';
import { Columns, guess } from './table/columns.ts';
import { parseTable } from './table/read.ts';
import { calendar, gantt, kanban, orgchart, timeline } from './table/schedule.ts';
import type { Output } from './table/shared.ts';
import { TABLE_KINDS, type Table, type TableKind, type TableOptions } from './table/types.ts';

export { parseTable } from './table/read.ts';
export { TABLE_KINDS, TABLE_ROLES, type Role, type Table, type TableKind, type TableOptions } from './table/types.ts';
export { parseDate, parseNumber } from './table/values.ts';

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
