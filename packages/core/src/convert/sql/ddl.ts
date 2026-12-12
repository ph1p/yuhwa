import { columnList, Reader, splitCommas, typeText, type Name, type Token } from './tokens.ts';
export interface Column {
  name: string;
  type: string;
  notNull: boolean;
  pk: boolean;
  unique: boolean;
}

export interface ForeignKey {
  columnNames: string[];
  ref: Name;
  line: number;
}

export interface Table {
  name: Name;
  defined: boolean;
  columns: Column[];
  pk: string[];
  uniques: string[][];
  fks: ForeignKey[];
}

export type Warn = (line: number, message: string) => void;

/** words that end a column's type and start its constraints */
const TYPE_STOP = new Set([
  'CONSTRAINT',
  'PRIMARY',
  'NOT',
  'NULL',
  'UNIQUE',
  'REFERENCES',
  'DEFAULT',
  'CHECK',
  'COLLATE',
  'GENERATED',
  'AUTO_INCREMENT',
  'AUTOINCREMENT',
  'IDENTITY',
  'COMMENT',
  'ON',
]);
/** table-level entries that carry no columns or keys we draw */
const SKIPPED = new Set(['CHECK', 'EXCLUDE', 'KEY', 'INDEX', 'FULLTEXT', 'SPATIAL', 'LIKE', 'PERIOD']);

export interface Schema {
  tables: Map<string, Table>;
  warn: Warn;
}

function tableOf(schema: Schema, name: Name, defined = false): Table {
  let table = schema.tables.get(name.key);
  if (!table) {
    table = { name, defined, columns: [], pk: [], uniques: [], fks: [] };
    schema.tables.set(name.key, table);
  } else if (defined) {
    table.defined = true;
  }
  return table;
}

/** `REFERENCES t [(columnNames)] [ON …]` at the cursor */
function references(reader: Reader): Name | undefined {
  if (!reader.eat('REFERENCES')) {
    return undefined;
  }
  const ref = reader.name();
  reader.group();
  return ref;
}

/**
 * A table-level entry: `[CONSTRAINT n] PRIMARY KEY (…)`, `FOREIGN KEY (…) REFERENCES …`,
 * `UNIQUE (…)`. Returns false when the entry is not a constraint at all (so it is a column).
 */
function tableConstraint(reader: Reader, table: Table, warn: Warn, line: number) {
  if (reader.eat('CONSTRAINT')) {
    reader.name();
  } else if (!['PRIMARY', 'FOREIGN', 'UNIQUE', ...SKIPPED].includes(reader.word())) {
    return false;
  } else if (
    reader.word() === 'UNIQUE' &&
    reader.peek(1)?.kind !== 'punct' &&
    !['KEY', 'INDEX'].includes(reader.word(1))
  ) {
    // `unique text` is a column named unique, not a constraint
    return false;
  }
  if (reader.eat('PRIMARY', 'KEY')) {
    const columnNames = columnList(reader.group());
    if (columnNames) {
      table.pk = columnNames;
    } else {
      warn(line, `sql: could not read the primary key of table "${table.name.label}"`);
    }
  } else if (reader.eat('FOREIGN', 'KEY')) {
    if (reader.peek()?.kind !== 'punct') {
      reader.name(); // MySQL: FOREIGN KEY name (columnNames)
    }
    const columnNames = columnList(reader.group());
    const ref = references(reader);
    if (columnNames && ref) {
      table.fks.push({ columnNames, ref, line });
    } else {
      warn(line, `sql: could not read a foreign key of table "${table.name.label}"`);
    }
  } else if (reader.eat('UNIQUE')) {
    if (reader.word() === 'KEY' || reader.word() === 'INDEX') {
      reader.position++;
    }
    if (!reader.isPunct('(')) {
      reader.name();
    }
    const columnNames = columnList(reader.group());
    if (columnNames) {
      table.uniques.push(columnNames);
    } else {
      warn(line, `sql: could not read a unique constraint of table "${table.name.label}"`);
    }
  } else if (!SKIPPED.has(reader.word())) {
    warn(line, `sql: could not read a constraint of table "${table.name.label}"`);
  }
  return true;
}

/** a column definition: name, type, then inline constraints */
function readColumn(reader: Reader, table: Table, warn: Warn, line: number) {
  const nameToken = reader.peek();
  if (nameToken?.kind !== 'id' && nameToken?.kind !== 'qid') {
    warn(line, `sql: could not read a column of table "${table.name.label}"`);
    return;
  }
  reader.position++;
  const typeTokens: Token[] = [];
  while (!reader.done && !(reader.peek()!.kind === 'id' && TYPE_STOP.has(reader.word()))) {
    const group = reader.isPunct('(') ? reader.group() : undefined;
    if (group) {
      typeTokens.push({ kind: 'punct', value: '(', line }, ...group, { kind: 'punct', value: ')', line });
    } else {
      typeTokens.push(reader.peek()!);
      reader.position++;
    }
  }
  const column: Column = {
    name: nameToken.value,
    type: typeText(typeTokens),
    notNull: false,
    pk: false,
    unique: false,
  };
  while (!reader.done) {
    if (reader.eat('NOT', 'NULL')) {
      column.notNull = true;
    } else if (reader.eat('PRIMARY', 'KEY')) {
      column.pk = true;
      column.notNull = true;
    } else if (reader.eat('UNIQUE')) {
      column.unique = true;
    } else if (reader.word() === 'REFERENCES') {
      const ref = references(reader);
      if (ref) {
        table.fks.push({ columnNames: [column.name], ref, line });
      }
    } else if (!reader.group()) {
      reader.position++;
    }
  }
  table.columns.push(column);
}

export function createTable(reader: Reader, schema: Schema, line: number): void {
  reader.eat('GLOBAL') || reader.eat('LOCAL');
  reader.eat('TEMP') || reader.eat('TEMPORARY') || reader.eat('UNLOGGED');
  if (!reader.eat('TABLE')) {
    return; // a view, index, function, …
  }
  reader.eat('IF', 'NOT', 'EXISTS');
  const name = reader.name();
  if (!name) {
    schema.warn(line, 'sql: could not read the name of a table');
    return;
  }
  const table = tableOf(schema, name, true);
  const body = reader.group();
  if (!body) {
    schema.warn(line, `sql: could not read the columns of table "${name.label}"`);
    return;
  }
  for (const def of splitCommas(body)) {
    const defReader = new Reader(def);
    if (!tableConstraint(defReader, table, schema.warn, def[0].line)) {
      readColumn(defReader, table, schema.warn, def[0].line);
    }
  }
}

/** `ALTER TABLE [ONLY] [IF EXISTS] t ADD [CONSTRAINT n] …`, one or more ADDs */
export function alterTable(reader: Reader, schema: Schema): void {
  if (!reader.eat('TABLE')) {
    return;
  }
  reader.eat('IF', 'EXISTS');
  reader.eat('ONLY');
  const name = reader.name();
  if (!name) {
    return;
  }
  const rest = reader.tokens.slice(reader.position);
  for (const part of splitCommas(rest)) {
    const partReader = new Reader(part);
    if (!partReader.eat('ADD')) {
      continue;
    }
    const table = tableOf(schema, name);
    if (partReader.word() === 'COLUMN') {
      partReader.position++;
      readColumn(partReader, table, schema.warn, part[0].line);
    } else if (['CONSTRAINT', 'PRIMARY', 'FOREIGN', 'UNIQUE'].includes(partReader.word())) {
      tableConstraint(partReader, table, schema.warn, part[0].line);
    }
  }
}
