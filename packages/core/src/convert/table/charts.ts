import type { Columns } from './columns.ts';
import { headersOf, MAX_ROWS, mostRepeated, plain, type Output } from './shared.ts';
import type { Table } from './types.ts';
import { formatNumber, lineName, parseDate, parseNumber } from './values.ts';

export function chart(table: Table, columns: Columns, output: Output, type?: string): string {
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

export function treemap(table: Table, columns: Columns, output: Output): void {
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

export function sankey(table: Table, columns: Columns, output: Output): void {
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

export function quadrant(table: Table, columns: Columns, output: Output): void {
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
