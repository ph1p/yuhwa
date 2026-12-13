export interface Token {
  /** the text; a string, template, regex or JSX element is one token */
  text: string;
  kind: 'id' | 'num' | 'str' | 'punct';
  start: number;
  end: number;
  /** a line break comes before it */
  newlineBefore: boolean;
}

/** keywords after which `/` starts a regex and `<` a JSX element */
const EXPR_KEYWORDS = new Set([
  'return',
  'typeof',
  'case',
  'do',
  'else',
  'in',
  'of',
  'new',
  'delete',
  'void',
  'throw',
  'instanceof',
  'yield',
  'await',
]);
const ID_START = /[A-Za-z_$\u0080-￿]/;
const ID_PART = /[\w$\u0080-￿]/;

export class Lexer {
  private pos = 0;
  private prev: Token | undefined;
  private readonly source: string;
  private readonly jsx: boolean;

  constructor(source: string, jsx: boolean) {
    this.source = source;
    this.jsx = jsx;
  }

  all(): Token[] {
    const tokens: Token[] = [];
    for (let tok = this.next(); tok; tok = this.next()) {
      tokens.push(tok);
    }
    return tokens;
  }

  /** an expression may start here: `/` is a regex, `<` a JSX element */
  private exprStart() {
    const previous = this.prev;
    if (!previous) {
      return true;
    }
    if (previous.kind === 'punct') {
      return ![')', ']', '}'].includes(previous.text);
    }
    return previous.kind === 'id' && EXPR_KEYWORDS.has(previous.text);
  }

  next(): Token | undefined {
    const { source } = this;
    let newline = false;
    // whitespace and comments
    for (;;) {
      const char = source[this.pos];
      if (char === '\n') {
        newline = true;
        this.pos++;
      } else if (char === ' ' || char === '\t' || char === '\r' || char === '\f' || char === '\v' || char === '﻿') {
        this.pos++;
      } else if (char === '/' && source[this.pos + 1] === '/') {
        const end = source.indexOf('\n', this.pos);
        this.pos = end < 0 ? source.length : end;
      } else if (char === '/' && source[this.pos + 1] === '*') {
        const end = source.indexOf('*/', this.pos + 2);
        const stop = end < 0 ? source.length : end + 2;
        newline ||= source.slice(this.pos, stop).includes('\n');
        this.pos = stop;
      } else {
        break;
      }
    }
    if (this.pos >= source.length) {
      return undefined;
    }
    const start = this.pos;
    const char = source[start];
    let kind: Token['kind'] = 'punct';
    if (ID_START.test(char) || (char === '#' && ID_START.test(source[start + 1] ?? ''))) {
      this.pos++;
      while (this.pos < source.length && ID_PART.test(source[this.pos])) {
        this.pos++;
      }
      kind = 'id';
    } else if (/\d/.test(char) || (char === '.' && /\d/.test(source[start + 1] ?? ''))) {
      while (this.pos < source.length && /[\w.]/.test(source[this.pos])) {
        this.pos++;
      }
      kind = 'num';
    } else if (char === '"' || char === "'") {
      this.quoted(char);
      kind = 'str';
    } else if (char === '`') {
      this.template();
      kind = 'str';
    } else if (char === '/' && this.exprStart()) {
      this.regex();
      kind = 'str';
    } else if (char === '<' && this.jsx && this.exprStart() && /[A-Za-z>]/.test(source[start + 1] ?? '')) {
      this.element();
      kind = 'str';
    } else if (source.startsWith('=>', start) || source.startsWith('?.', start)) {
      this.pos += 2;
    } else if (source.startsWith('...', start)) {
      this.pos += 3;
    } else {
      this.pos++;
    }
    const tok: Token = { text: source.slice(start, this.pos), kind, start, end: this.pos, newlineBefore: newline };
    this.prev = tok;
    return tok;
  }

  private quoted(quote: string) {
    const { source } = this;
    this.pos++;
    while (this.pos < source.length && source[this.pos] !== quote && source[this.pos] !== '\n') {
      this.pos += source[this.pos] === '\\' ? 2 : 1;
    }
    this.pos++;
  }

  private template() {
    const { source } = this;
    this.pos++;
    while (this.pos < source.length && source[this.pos] !== '`') {
      if (source[this.pos] === '\\') {
        this.pos += 2;
      } else if (source.startsWith('${', this.pos)) {
        this.pos += 2;
        this.untilBrace();
      } else {
        this.pos++;
      }
    }
    this.pos++;
  }

  /** lexes an embedded expression up to its closing `}` */
  private untilBrace() {
    const saved = this.prev;
    this.prev = undefined;
    let depth = 0;
    for (let tok = this.next(); tok; tok = this.next()) {
      if (tok.text === '{') {
        depth++;
      } else if (tok.text === '}' && depth-- === 0) {
        break;
      }
    }
    this.prev = saved;
  }

  private regex() {
    const { source } = this;
    let inClass = false;
    this.pos++;
    while (this.pos < source.length && source[this.pos] !== '\n') {
      const char = source[this.pos];
      if (char === '\\') {
        this.pos++;
      } else if (char === '[') {
        inClass = true;
      } else if (char === ']') {
        inClass = false;
      } else if (char === '/' && !inClass) {
        break;
      }
      this.pos++;
    }
    this.pos++;
    while (this.pos < source.length && ID_PART.test(source[this.pos])) {
      this.pos++;
    }
  }

  /** a JSX element from its `<`: tag, attributes, children and closing tag */
  private element() {
    const { source } = this;
    this.pos++;
    // the tag name and attributes
    while (this.pos < source.length) {
      const char = source[this.pos];
      if (char === '{') {
        this.pos++;
        this.untilBrace();
      } else if (char === '"' || char === "'") {
        this.quoted(char);
      } else if (char === '/' && source[this.pos + 1] === '>') {
        this.pos += 2;
        return;
      } else if (char === '>') {
        this.pos++;
        break;
      } else {
        this.pos++;
      }
    }
    // children, up to the closing tag
    while (this.pos < source.length) {
      const char = source[this.pos];
      if (char === '<' && source[this.pos + 1] === '/') {
        const end = source.indexOf('>', this.pos);
        this.pos = end < 0 ? source.length : end + 1;
        return;
      }
      if (char === '<') {
        this.element();
      } else if (char === '{') {
        this.pos++;
        this.untilBrace();
      } else {
        this.pos++;
      }
    }
  }
}
