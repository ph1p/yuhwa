/**
 * SQL DDL → a yuhwa entity diagram.
 *
 * Reads `CREATE TABLE` and `ALTER TABLE … ADD` statements as Postgres
 * (pg_dump), MySQL and SQLite write them. Each table becomes a card with a
 * table of its columns (key, name, type), and each foreign key becomes an
 * edge from the referencing table to the referenced one, captioned with its
 * cardinality. Every other statement is skipped.
 */
import type { ConvertResult } from './mermaid.ts';
import { edgeLabel, quote, settingValue, toId } from './mermaid/util.ts';
import { alterTable, createTable, type Column, type ForeignKey, type Schema, type Table } from './sql/ddl.ts';
import { Reader, statements, tokenize } from './sql/tokens.ts';

const FIRST_WORDS = /^(create|alter|drop|set|begin|pragma|use|insert|select|start)\b/i;

const cell = (text: string) => text.replace(/\|/g, '/');

function keysOf(table: Table, column: Column) {
  const name = column.name.toLowerCase();
  const has = (columnNames: string[]) => columnNames.some((colName) => colName.toLowerCase() === name);
  const keys: string[] = [];
  const pk = column.pk || has(table.pk);
  if (pk) {
    keys.push('PK');
  }
  if (table.fks.some((fk) => has(fk.columnNames))) {
    keys.push('FK');
  }
  if (!pk && (column.unique || table.uniques.some((unique) => unique.length === 1 && has(unique)))) {
    keys.push('UK');
  }
  return keys.join(', ');
}

function cardLines(table: Table, id: string) {
  const head = `${id} ${quote(table.name.label)}`;
  if (!table.columns.length) {
    return [head];
  }
  const keys = table.columns.map((column) => keysOf(table, column));
  const width = Math.max(...keys.map((key) => key.length));
  const rows = table.columns.map(
    (column, i) => `  | ${keys[i].padEnd(width)} | ${cell(column.name)} | ${cell(column.type) || ' '} |`,
  );
  return [`${head} {`, ...rows, '}'];
}

/** `0..n to 1`: many rows (or one, when the key is unique) point at one row (or none, when nullable) */
function cardinality(table: Table, fk: ForeignKey) {
  const lower = fk.columnNames.map((colName) => colName.toLowerCase());
  const findColumn = (name: string) => table.columns.find((candidate) => candidate.name.toLowerCase() === name);
  const sameSet = (columnNames: string[]) =>
    columnNames.length === lower.length && columnNames.every((colName) => lower.includes(colName.toLowerCase()));
  const pkCols = table.pk.length
    ? table.pk
    : table.columns.filter((candidate) => candidate.pk).map((pkCol) => pkCol.name);
  const unique =
    sameSet(pkCols) ||
    table.uniques.some(sameSet) ||
    (lower.length === 1 && !!(findColumn(lower[0])?.unique || findColumn(lower[0])?.pk));
  const notNull = lower.every((name) => {
    const found = findColumn(name);
    return !!found && (found.notNull || found.pk || pkCols.some((pkCol) => pkCol.toLowerCase() === name));
  });
  return `${unique ? '0..1' : '0..n'} to ${notNull ? '1' : '0..1'}`;
}

export function isSql(input: string): boolean {
  const text = input.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
  return FIRST_WORDS.test(text.trim()) && /\bcreate\s+table\b/i.test(text);
}

export function fromSql(text: string, opts: { title?: string; direction?: string } = {}): ConvertResult {
  const warnings: ConvertResult['warnings'] = [];
  const schema: Schema = { tables: new Map(), warn: (line, message) => warnings.push({ line, message }) };
  try {
    for (const tokens of statements(tokenize(text))) {
      const reader = new Reader(tokens);
      if (reader.eat('CREATE')) {
        reader.eat('OR', 'REPLACE');
        createTable(reader, schema, tokens[0].line);
      } else if (reader.eat('ALTER')) {
        alterTable(reader, schema);
      }
    }
  } catch (err) {
    warnings.push({ line: 1, message: `sql: ${(err as Error).message}` });
  }

  const tables = [...schema.tables.values()];
  // referenced tables that never got a CREATE TABLE still get a card
  for (const table of tables) {
    for (const fk of table.fks) {
      if (!schema.tables.has(fk.ref.key)) {
        schema.tables.set(fk.ref.key, { name: fk.ref, defined: false, columns: [], pk: [], uniques: [], fks: [] });
        tables.push(schema.tables.get(fk.ref.key)!);
      }
    }
  }
  const ids = new Map<string, string>();
  const used = new Set<string>();
  for (const table of tables) {
    const base = toId(table.name.label);
    let id = base;
    for (let suffix = 2; used.has(id); suffix++) {
      id = `${base}_${suffix}`;
    }
    used.add(id);
    ids.set(table.name.key, id);
  }
  const warned = new Set<string>();
  const edges: string[] = [];
  for (const table of tables) {
    for (const fk of table.fks) {
      const target = schema.tables.get(fk.ref.key)!;
      if (!target.defined && !warned.has(target.name.key)) {
        warned.add(target.name.key);
        warnings.push({ line: fk.line, message: `sql: table "${fk.ref.label}" is referenced but not defined` });
      }
      const caption = `caption: ${quote(cardinality(table, fk))}`;
      edges.push(
        `${ids.get(table.name.key)} -- ${ids.get(fk.ref.key)}: ${edgeLabel(fk.columnNames.join(', '))} [${caption}]`,
      );
    }
  }

  const head = [
    opts.title ? `title: ${settingValue(opts.title)}` : '',
    `direction: ${opts.direction ?? 'right'}`,
  ].filter(Boolean);
  const cards = tables.flatMap((table) => cardLines(table, ids.get(table.name.key)!));
  const out = [...head, '', ...cards];
  if (edges.length) {
    out.push('', ...edges);
  }
  return { source: out.join('\n') + '\n', warnings };
}
