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
import { edgeLabel, q, settingValue, toId } from './mermaid/util.ts';

interface Token {
  /** id: bare word, qid: quoted identifier, str: string literal, num, p: punctuation */
  t: 'id' | 'qid' | 'str' | 'num' | 'p';
  v: string;
  line: number;
}

interface Column {
  name: string;
  type: string;
  notNull: boolean;
  pk: boolean;
  unique: boolean;
}

interface ForeignKey {
  cols: string[];
  ref: Name;
  line: number;
}

interface Name {
  /** lookup key: the name in lower case */
  key: string;
  /** the name as written, with a schema other than the default one */
  label: string;
}

interface Table {
  name: Name;
  defined: boolean;
  cols: Column[];
  pk: string[];
  uniques: string[][];
  fks: ForeignKey[];
}

type Warn = (line: number, message: string) => void;

const DEFAULT_SCHEMAS = new Set(['public', 'dbo', 'main']);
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
const FIRST_WORDS = /^(create|alter|drop|set|begin|pragma|use|insert|select|start)\b/i;
const WORD = /[\p{L}_][\p{L}\p{N}_$]*/uy;
const NUMBER = /\d+(?:\.\d+)?/y;
const DOLLAR = /\$([\p{L}_][\p{L}\p{N}_]*)?\$/uy;

// ---------------------------------------------------------------- tokens

/** the tokens of the whole text, comments dropped */
function tokenize(text: string) {
  const out: Token[] = [];
  let line = 1;
  let i = 0;
  const length = text.length;
  /** advance to `end`, counting newlines */
  const skipTo = (end: number) => {
    for (; i < end; i++) {
      if (text[i] === '\n') {
        line++;
      }
    }
  };
  /** the index just past the closing quote, `''`-style doubling escapes it */
  const closeQuote = (close: string) => {
    let j = i + 1;
    while (j < length) {
      if (text[j] === close) {
        if (text[j + 1] === close) {
          j += 2;
          continue;
        }
        return j + 1;
      }
      if (text[j] === '\\' && close === "'") {
        j++;
      }
      j++;
    }
    return length;
  };
  while (i < length) {
    const char = text[i];
    if (char === '\n' || char === ' ' || char === '\t' || char === '\r') {
      skipTo(i + 1);
    } else if (char === '-' && text[i + 1] === '-') {
      const end = text.indexOf('\n', i);
      skipTo(end < 0 ? length : end);
    } else if (char === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      skipTo(end < 0 ? length : end + 2);
    } else if (char === "'") {
      const start = line;
      const end = closeQuote("'");
      const value = text.slice(i, end);
      skipTo(end);
      out.push({ t: 'str', v: value, line: start });
    } else if (char === '"' || char === '`' || (char === '[' && !/[\]\d]/.test(text[i + 1] ?? ']'))) {
      const start = line;
      const end = closeQuote(char === '[' ? ']' : char);
      const value = text
        .slice(i + 1, end - 1)
        .replace(char === '[' ? /]]/g : new RegExp(char + char, 'g'), char === '[' ? ']' : char);
      skipTo(end);
      out.push({ t: 'qid', v: value, line: start });
    } else if (char === '$' && ((DOLLAR.lastIndex = i), DOLLAR.test(text))) {
      // a dollar-quoted body ($$ … $$ or $tag$ … $tag$), like a function's
      const tag = text.slice(i, DOLLAR.lastIndex);
      const close = text.indexOf(tag, DOLLAR.lastIndex);
      const end = close < 0 ? length : close + tag.length;
      const start = line;
      const value = text.slice(i, end);
      skipTo(end);
      out.push({ t: 'str', v: value, line: start });
    } else if (((WORD.lastIndex = i), WORD.test(text))) {
      out.push({ t: 'id', v: text.slice(i, WORD.lastIndex), line });
      i = WORD.lastIndex;
    } else if (((NUMBER.lastIndex = i), NUMBER.test(text))) {
      out.push({ t: 'num', v: text.slice(i, NUMBER.lastIndex), line });
      i = NUMBER.lastIndex;
    } else {
      out.push({ t: 'p', v: char, line });
      i++;
    }
  }
  return out;
}

/** statements: the tokens between top-level `;` */
function statements(tokens: Token[]) {
  const out: Token[][] = [];
  let current: Token[] = [];
  let depth = 0;
  for (const tok of tokens) {
    if (tok.t === 'p') {
      if (tok.v === '(') {
        depth++;
      } else if (tok.v === ')') {
        depth = Math.max(0, depth - 1);
      } else if (tok.v === ';' && depth === 0) {
        if (current.length) {
          out.push(current);
        }
        current = [];
        continue;
      }
    }
    current.push(tok);
  }
  if (current.length) {
    out.push(current);
  }
  return out;
}

/** a cursor over one statement's tokens */
class Reader {
  i = 0;
  readonly toks: Token[];
  constructor(toks: Token[]) {
    this.toks = toks;
  }
  get done() {
    return this.i >= this.toks.length;
  }
  peek(offset = 0): Token | undefined {
    return this.toks[this.i + offset];
  }
  /** the bare word at the cursor, upper-cased, or '' */
  word(offset = 0) {
    const tok = this.peek(offset);
    return tok?.t === 'id' ? tok.v.toUpperCase() : '';
  }
  /** consume these bare words in a row, if they are all there */
  eat(...words: string[]) {
    if (words.every((word, offset) => this.word(offset) === word)) {
      this.i += words.length;
      return true;
    }
    return false;
  }
  isP(value: string, offset = 0) {
    const tok = this.peek(offset);
    return tok?.t === 'p' && tok.v === value;
  }
  /** the tokens inside the parentheses at the cursor, which it consumes */
  group(): Token[] | undefined {
    if (!this.isP('(')) {
      return undefined;
    }
    let depth = 0;
    const start = this.i + 1;
    for (; this.i < this.toks.length; this.i++) {
      const tok = this.toks[this.i];
      if (tok.t === 'p' && tok.v === '(') {
        depth++;
      } else if (tok.t === 'p' && tok.v === ')' && --depth === 0) {
        this.i++;
        return this.toks.slice(start, this.i - 1);
      }
    }
    return undefined;
  }
  /** a name: an identifier, optionally schema-qualified */
  name(): Name | undefined {
    const parts: string[] = [];
    const tok = this.peek();
    if (tok?.t !== 'id' && tok?.t !== 'qid') {
      return undefined;
    }
    parts.push(tok.v);
    this.i++;
    while (this.isP('.') && (this.peek(1)?.t === 'id' || this.peek(1)?.t === 'qid')) {
      parts.push(this.peek(1)!.v);
      this.i += 2;
    }
    const table = parts[parts.length - 1];
    const schema = parts.length > 1 ? parts[parts.length - 2] : undefined;
    const label = schema && !DEFAULT_SCHEMAS.has(schema.toLowerCase()) ? `${schema}.${table}` : table;
    return { key: label.toLowerCase(), label };
  }
}

/** split tokens on top-level commas */
function splitCommas(toks: Token[]) {
  const out: Token[][] = [[]];
  let depth = 0;
  for (const tok of toks) {
    if (tok.t === 'p' && tok.v === '(') {
      depth++;
    } else if (tok.t === 'p' && tok.v === ')') {
      depth--;
    } else if (tok.t === 'p' && tok.v === ',' && depth === 0) {
      out.push([]);
      continue;
    }
    out[out.length - 1].push(tok);
  }
  return out.filter((part) => part.length);
}

/** the column names in `(a, b)` */
function columnList(toks: Token[] | undefined) {
  if (!toks) {
    return undefined;
  }
  const cols = splitCommas(toks).map((part) => part[0]);
  return cols.every((tok) => tok && (tok.t === 'id' || tok.t === 'qid')) ? cols.map((tok) => tok.v) : undefined;
}

/** a type written back from its tokens: `numeric(10, 2)`, `timestamp with time zone`, `int[]` */
function typeText(toks: Token[]) {
  let out = '';
  for (const tok of toks) {
    const text = tok.t === 'id' ? tok.v.toLowerCase() : tok.t === 'qid' ? tok.v : tok.v;
    if (tok.t === 'p' && (text === '(' || text === ')' || text === '[' || text === ']')) {
      out += text;
    } else if (tok.t === 'p' && text === ',') {
      out += ', ';
    } else {
      out += out && !/[([ ]$/.test(out) ? ' ' + text : text;
    }
  }
  return out.trim();
}

// ---------------------------------------------------------------- statements

interface Schema {
  tables: Map<string, Table>;
  warn: Warn;
}

function tableOf(schema: Schema, name: Name, defined = false): Table {
  let table = schema.tables.get(name.key);
  if (!table) {
    table = { name, defined, cols: [], pk: [], uniques: [], fks: [] };
    schema.tables.set(name.key, table);
  } else if (defined) {
    table.defined = true;
  }
  return table;
}

/** `REFERENCES t [(cols)] [ON …]` at the cursor */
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
  } else if (reader.word() === 'UNIQUE' && reader.peek(1)?.t !== 'p' && !['KEY', 'INDEX'].includes(reader.word(1))) {
    // `unique text` is a column named unique, not a constraint
    return false;
  }
  if (reader.eat('PRIMARY', 'KEY')) {
    const cols = columnList(reader.group());
    if (cols) {
      table.pk = cols;
    } else {
      warn(line, `sql: could not read the primary key of table "${table.name.label}"`);
    }
  } else if (reader.eat('FOREIGN', 'KEY')) {
    if (reader.peek()?.t !== 'p') {
      reader.name(); // MySQL: FOREIGN KEY name (cols)
    }
    const cols = columnList(reader.group());
    const ref = references(reader);
    if (cols && ref) {
      table.fks.push({ cols, ref, line });
    } else {
      warn(line, `sql: could not read a foreign key of table "${table.name.label}"`);
    }
  } else if (reader.eat('UNIQUE')) {
    if (reader.word() === 'KEY' || reader.word() === 'INDEX') {
      reader.i++;
    }
    if (!reader.isP('(')) {
      reader.name();
    }
    const cols = columnList(reader.group());
    if (cols) {
      table.uniques.push(cols);
    } else {
      warn(line, `sql: could not read a unique constraint of table "${table.name.label}"`);
    }
  } else if (!SKIPPED.has(reader.word())) {
    warn(line, `sql: could not read a constraint of table "${table.name.label}"`);
  }
  return true;
}

/** a column definition: name, type, then inline constraints */
function column(reader: Reader, table: Table, warn: Warn, line: number) {
  const nameTok = reader.peek();
  if (nameTok?.t !== 'id' && nameTok?.t !== 'qid') {
    warn(line, `sql: could not read a column of table "${table.name.label}"`);
    return;
  }
  reader.i++;
  const typeToks: Token[] = [];
  while (!reader.done && !(reader.peek()!.t === 'id' && TYPE_STOP.has(reader.word()))) {
    const group = reader.isP('(') ? reader.group() : undefined;
    if (group) {
      typeToks.push({ t: 'p', v: '(', line }, ...group, { t: 'p', v: ')', line });
    } else {
      typeToks.push(reader.peek()!);
      reader.i++;
    }
  }
  const col: Column = { name: nameTok.v, type: typeText(typeToks), notNull: false, pk: false, unique: false };
  while (!reader.done) {
    if (reader.eat('NOT', 'NULL')) {
      col.notNull = true;
    } else if (reader.eat('PRIMARY', 'KEY')) {
      col.pk = true;
      col.notNull = true;
    } else if (reader.eat('UNIQUE')) {
      col.unique = true;
    } else if (reader.word() === 'REFERENCES') {
      const ref = references(reader);
      if (ref) {
        table.fks.push({ cols: [col.name], ref, line });
      }
    } else if (!reader.group()) {
      reader.i++;
    }
  }
  table.cols.push(col);
}

function createTable(reader: Reader, schema: Schema, line: number) {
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
      column(defReader, table, schema.warn, def[0].line);
    }
  }
}

/** `ALTER TABLE [ONLY] [IF EXISTS] t ADD [CONSTRAINT n] …`, one or more ADDs */
function alterTable(reader: Reader, schema: Schema) {
  if (!reader.eat('TABLE')) {
    return;
  }
  reader.eat('IF', 'EXISTS');
  reader.eat('ONLY');
  const name = reader.name();
  if (!name) {
    return;
  }
  const rest = reader.toks.slice(reader.i);
  for (const part of splitCommas(rest)) {
    const partReader = new Reader(part);
    if (!partReader.eat('ADD')) {
      continue;
    }
    const table = tableOf(schema, name);
    if (partReader.word() === 'COLUMN') {
      partReader.i++;
      column(partReader, table, schema.warn, part[0].line);
    } else if (['CONSTRAINT', 'PRIMARY', 'FOREIGN', 'UNIQUE'].includes(partReader.word())) {
      tableConstraint(partReader, table, schema.warn, part[0].line);
    }
  }
}

// ---------------------------------------------------------------- output

const cell = (text: string) => text.replace(/\|/g, '/');

function keysOf(table: Table, col: Column) {
  const name = col.name.toLowerCase();
  const has = (cols: string[]) => cols.some((colName) => colName.toLowerCase() === name);
  const keys: string[] = [];
  const pk = col.pk || has(table.pk);
  if (pk) {
    keys.push('PK');
  }
  if (table.fks.some((fk) => has(fk.cols))) {
    keys.push('FK');
  }
  if (!pk && (col.unique || table.uniques.some((unique) => unique.length === 1 && has(unique)))) {
    keys.push('UK');
  }
  return keys.join(', ');
}

function cardLines(table: Table, id: string) {
  const head = `${id} ${q(table.name.label)}`;
  if (!table.cols.length) {
    return [head];
  }
  const keys = table.cols.map((col) => keysOf(table, col));
  const width = Math.max(...keys.map((key) => key.length));
  const rows = table.cols.map(
    (col, i) => `  | ${keys[i].padEnd(width)} | ${cell(col.name)} | ${cell(col.type) || ' '} |`,
  );
  return [`${head} {`, ...rows, '}'];
}

/** `0..n to 1`: many rows (or one, when the key is unique) point at one row (or none, when nullable) */
function cardinality(table: Table, fk: ForeignKey) {
  const lower = fk.cols.map((colName) => colName.toLowerCase());
  const col = (name: string) => table.cols.find((candidate) => candidate.name.toLowerCase() === name);
  const sameSet = (cols: string[]) =>
    cols.length === lower.length && cols.every((colName) => lower.includes(colName.toLowerCase()));
  const pkCols = table.pk.length ? table.pk : table.cols.filter((candidate) => candidate.pk).map((pkCol) => pkCol.name);
  const unique =
    sameSet(pkCols) ||
    table.uniques.some(sameSet) ||
    (lower.length === 1 && !!(col(lower[0])?.unique || col(lower[0])?.pk));
  const notNull = lower.every((name) => {
    const found = col(name);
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
    for (const toks of statements(tokenize(text))) {
      const reader = new Reader(toks);
      if (reader.eat('CREATE')) {
        reader.eat('OR', 'REPLACE');
        createTable(reader, schema, toks[0].line);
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
        schema.tables.set(fk.ref.key, { name: fk.ref, defined: false, cols: [], pk: [], uniques: [], fks: [] });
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
      const caption = `caption: ${q(cardinality(table, fk))}`;
      edges.push(`${ids.get(table.name.key)} -- ${ids.get(fk.ref.key)}: ${edgeLabel(fk.cols.join(', '))} [${caption}]`);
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
