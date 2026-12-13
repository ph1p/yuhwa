import { quote } from '../../core/lex.ts';
import { formatSchedule } from '../../plugins/gantt/parse.ts';
import type { Columns } from './columns.ts';
import { headersOf, MAX_ROWS, plain, type Output } from './shared.ts';
import type { Table } from './types.ts';
import { formatNumber, lineName, parseDate, parseNumber, props } from './values.ts';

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

export function kanban(table: Table, columns: Columns, output: Output): void {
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

export function gantt(table: Table, columns: Columns, output: Output): void {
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

export function orgchart(table: Table, columns: Columns, output: Output): void {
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
      `${'  '.repeat(depth + 1)}${lineName(row[label])}${props({ sub: role !== undefined ? row[role] : undefined })}`,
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

export function calendar(table: Table, columns: Columns, output: Output): void {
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

export function timeline(table: Table, columns: Columns, output: Output): void {
  const { date, rows } = datedRows(table, columns, output);
  const text = columns.find('text', (column) => !columns.numeric[column]) ?? columns.text();
  const detail = columns.find('text', (column) => !columns.numeric[column] && !columns.dates[column]);
  output.used.push(...headersOf(table, [date, text, detail]));
  output.lines.push(`timeline data "$TITLE" {`);
  for (const { row, day } of rows.slice(0, MAX_ROWS)) {
    output.lines.push(`  ${day}: ${plain(text !== undefined ? row[text] : '') || '-'}`);
    if (detail !== undefined && row[detail].trim()) {
      output.lines.push(`    ${plain(row[detail])}`);
    }
  }
  output.lines.push('}');
}
