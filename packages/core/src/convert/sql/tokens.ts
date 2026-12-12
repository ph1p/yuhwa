export interface Token {
  /** id: bare word, qid: quoted identifier, str: string literal, num, punct: punctuation */
  kind: 'id' | 'qid' | 'str' | 'num' | 'punct';
  value: string;
  line: number;
}

export interface Name {
  /** lookup key: the name in lower case */
  key: string;
  /** the name as written, with a schema other than the default one */
  label: string;
}

export const DEFAULT_SCHEMAS: Set<string> = new Set(['public', 'dbo', 'main']);
const WORD = /[\p{L}_][\p{L}\p{N}_$]*/uy;
const NUMBER = /\d+(?:\.\d+)?/y;
const DOLLAR = /\$([\p{L}_][\p{L}\p{N}_]*)?\$/uy;

/** the tokens of the whole text, comments dropped */
export function tokenize(text: string): Token[] {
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
      out.push({ kind: 'str', value, line: start });
    } else if (char === '"' || char === '`' || (char === '[' && !/[\]\d]/.test(text[i + 1] ?? ']'))) {
      const start = line;
      const closer = char === '[' ? ']' : char;
      const end = closeQuote(closer);
      const value = text
        .slice(i + 1, end - 1)
        .split(closer + closer)
        .join(closer);
      skipTo(end);
      out.push({ kind: 'qid', value, line: start });
    } else if (char === '$' && ((DOLLAR.lastIndex = i), DOLLAR.test(text))) {
      // a dollar-quoted body ($$ … $$ or $tag$ … $tag$), like a function's
      const tag = text.slice(i, DOLLAR.lastIndex);
      const close = text.indexOf(tag, DOLLAR.lastIndex);
      const end = close < 0 ? length : close + tag.length;
      const start = line;
      const value = text.slice(i, end);
      skipTo(end);
      out.push({ kind: 'str', value, line: start });
    } else if (((WORD.lastIndex = i), WORD.test(text))) {
      out.push({ kind: 'id', value: text.slice(i, WORD.lastIndex), line });
      i = WORD.lastIndex;
    } else if (((NUMBER.lastIndex = i), NUMBER.test(text))) {
      out.push({ kind: 'num', value: text.slice(i, NUMBER.lastIndex), line });
      i = NUMBER.lastIndex;
    } else {
      out.push({ kind: 'punct', value: char, line });
      i++;
    }
  }
  return out;
}

/** statements: the tokens between top-level `;` */
export function statements(tokens: Token[]): Token[][] {
  const out: Token[][] = [];
  let current: Token[] = [];
  let depth = 0;
  for (const token of tokens) {
    if (token.kind === 'punct') {
      if (token.value === '(') {
        depth++;
      } else if (token.value === ')') {
        depth = Math.max(0, depth - 1);
      } else if (token.value === ';' && depth === 0) {
        if (current.length) {
          out.push(current);
        }
        current = [];
        continue;
      }
    }
    current.push(token);
  }
  if (current.length) {
    out.push(current);
  }
  return out;
}

/** a cursor over one statement's tokens */
export class Reader {
  position: number = 0;
  readonly tokens: Token[];
  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }
  get done(): boolean {
    return this.position >= this.tokens.length;
  }
  peek(offset: number = 0): Token | undefined {
    return this.tokens[this.position + offset];
  }
  /** the bare word at the cursor, upper-cased, or '' */
  word(offset: number = 0): string {
    const token = this.peek(offset);
    return token?.kind === 'id' ? token.value.toUpperCase() : '';
  }
  /** consume these bare words in a row, if they are all there */
  eat(...words: string[]): boolean {
    if (words.every((word, offset) => this.word(offset) === word)) {
      this.position += words.length;
      return true;
    }
    return false;
  }
  isPunct(value: string, offset: number = 0): boolean {
    const token = this.peek(offset);
    return token?.kind === 'punct' && token.value === value;
  }
  /** the tokens inside the parentheses at the cursor, which it consumes */
  group(): Token[] | undefined {
    if (!this.isPunct('(')) {
      return undefined;
    }
    let depth = 0;
    const start = this.position + 1;
    for (; this.position < this.tokens.length; this.position++) {
      const token = this.tokens[this.position];
      if (token.kind === 'punct' && token.value === '(') {
        depth++;
      } else if (token.kind === 'punct' && token.value === ')' && --depth === 0) {
        this.position++;
        return this.tokens.slice(start, this.position - 1);
      }
    }
    return undefined;
  }
  /** a name: an identifier, optionally schema-qualified */
  name(): Name | undefined {
    const parts: string[] = [];
    const token = this.peek();
    if (token?.kind !== 'id' && token?.kind !== 'qid') {
      return undefined;
    }
    parts.push(token.value);
    this.position++;
    while (this.isPunct('.') && (this.peek(1)?.kind === 'id' || this.peek(1)?.kind === 'qid')) {
      parts.push(this.peek(1)!.value);
      this.position += 2;
    }
    const table = parts[parts.length - 1];
    const schema = parts.length > 1 ? parts[parts.length - 2] : undefined;
    const label = schema && !DEFAULT_SCHEMAS.has(schema.toLowerCase()) ? `${schema}.${table}` : table;
    return { key: label.toLowerCase(), label };
  }
}

/** split tokens on top-level commas */
export function splitCommas(tokens: Token[]): Token[][] {
  const out: Token[][] = [[]];
  let depth = 0;
  for (const token of tokens) {
    if (token.kind === 'punct' && token.value === '(') {
      depth++;
    } else if (token.kind === 'punct' && token.value === ')') {
      depth--;
    } else if (token.kind === 'punct' && token.value === ',' && depth === 0) {
      out.push([]);
      continue;
    }
    out[out.length - 1].push(token);
  }
  return out.filter((part) => part.length);
}

/** the column names in `(a, b)` */
export function columnList(tokens: Token[] | undefined): string[] | undefined {
  if (!tokens) {
    return undefined;
  }
  const columnNames = splitCommas(tokens).map((part) => part[0]);
  return columnNames.every((token) => token && (token.kind === 'id' || token.kind === 'qid'))
    ? columnNames.map((token) => token.value)
    : undefined;
}

/** a type written back from its tokens: `numeric(10, 2)`, `timestamp with time zone`, `int[]` */
export function typeText(tokens: Token[]): string {
  let out = '';
  for (const token of tokens) {
    const text = token.kind === 'id' ? token.value.toLowerCase() : token.kind === 'qid' ? token.value : token.value;
    if (token.kind === 'punct' && (text === '(' || text === ')' || text === '[' || text === ']')) {
      out += text;
    } else if (token.kind === 'punct' && text === ',') {
      out += ', ';
    } else {
      out += out && !/[([ ]$/.test(out) ? ' ' + text : text;
    }
  }
  return out.trim();
}
