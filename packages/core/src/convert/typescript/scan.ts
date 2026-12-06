/**
 * A small TypeScript declaration scanner: enough of the language to list the
 * top-level classes, interfaces, enums and object type aliases of a file with
 * their members. Function bodies and initializers are skipped by bracket
 * matching, so it needs no type checker and no `typescript` package.
 *
 * The lexer knows comments, strings, template literals, regular expressions
 * and (in .tsx/.jsx) JSX, the places where a bracket does not count.
 */

export interface SourceFile {
  path: string;
  text: string;
}

export interface Ref {
  field: string;
  type: string;
  many: boolean;
}

export interface Decl {
  name: string;
  id: string;
  label: string;
  sub?: string;
  file: string;
  exported: boolean;
  attrs: string[];
  methods: string[];
  extends: string[];
  implements: string[];
  refs: Ref[];
}

export interface Scan {
  decls: Decl[];
  /** the first syntax problem, as an offset into the text */
  error?: { pos: number; text: string };
}

const MAX_TYPE = 40;
const MAX_PARAMS = 60;
const MANY_RE = /\[\]|\b(?:ReadonlyArray|Array|ReadonlySet|Set|ReadonlyMap|Map)</;

/** collapses whitespace and cuts a long type to `max` characters */
export function short(text: string, max: number = MAX_TYPE): string {
  const collapsed = text.replace(/\s+/g, ' ').trim();
  return collapsed.length > max ? collapsed.slice(0, max - 1) + '…' : collapsed;
}

// ---------------------------------------------------------------- lexer

interface Token {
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

class Lexer {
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
  private exprStart(): boolean {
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

  private quoted(quote: string): void {
    const { source } = this;
    this.pos++;
    while (this.pos < source.length && source[this.pos] !== quote && source[this.pos] !== '\n') {
      this.pos += source[this.pos] === '\\' ? 2 : 1;
    }
    this.pos++;
  }

  private template(): void {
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
  private untilBrace(): void {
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

  private regex(): void {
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
  private element(): void {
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

// ---------------------------------------------------------------- parser

const MEMBER_MODIFIERS = new Set([
  'public',
  'private',
  'protected',
  'static',
  'readonly',
  'abstract',
  'override',
  'declare',
  'accessor',
  'async',
]);
const PARAM_MODIFIERS = new Set(['public', 'private', 'protected', 'readonly', 'override']);
/** a line that starts with one of these after depth 0 is a new statement */
const STATEMENT_START = new Set([
  'export',
  'import',
  'class',
  'interface',
  'enum',
  'type',
  'abstract',
  'declare',
  'function',
  'async',
  'const',
  'let',
  'var',
  'namespace',
  'module',
  '@',
]);
const OPEN: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
const CLOSE = new Set([')', ']', '}']);

interface Param {
  modifiers: string[];
  name: string;
  rest: boolean;
  optional: boolean;
  type: string;
}

class Parser {
  readonly decls: Decl[] = [];
  error: Scan['error'];
  private pos = 0;
  private readonly tokens: Token[];
  private readonly source: string;
  private readonly file: string;

  constructor(file: SourceFile) {
    this.file = file.path;
    this.source = file.text;
    this.tokens = new Lexer(file.text, /\.[jt]sx$/i.test(file.path)).all();
  }

  run(): void {
    while (this.pos < this.tokens.length) {
      const start = this.pos;
      this.statement();
      if (this.pos === start) {
        this.pos++;
      }
    }
  }

  // ------------------------------------------------ token helpers

  private tok(offset = 0): Token | undefined {
    return this.tokens[this.pos + offset];
  }

  private is(text: string, offset = 0): boolean {
    const tok = this.tokens[this.pos + offset];
    return !!tok && tok.text === text && tok.kind !== 'str';
  }

  private fail(text: string, tok = this.tok()): void {
    this.error ??= { pos: tok?.start ?? this.source.length, text };
  }

  private slice(from: number, to: number): string {
    if (to <= from) {
      return '';
    }
    return this.source.slice(this.tokens[from].start, this.tokens[to - 1].end);
  }

  /** can name a member: an identifier, string, number, `[computed]` or `#private` */
  private nameStart(tok: Token | undefined): boolean {
    return !!tok && (tok.kind !== 'punct' || tok.text === '[' || tok.text === '*');
  }

  /** skips `(…)`, `[…]` or `{…}` from its opener */
  private group(): void {
    let depth = 0;
    while (this.pos < this.tokens.length) {
      const token = this.tok()!;
      this.pos++;
      if (token.kind !== 'punct') {
        continue;
      }
      if (OPEN[token.text]) {
        depth++;
      } else if (CLOSE.has(token.text) && --depth <= 0) {
        return;
      }
    }
  }

  /** skips `<…>` type arguments or parameters */
  private angles(): void {
    let depth = 0;
    while (this.pos < this.tokens.length) {
      const token = this.tok()!;
      this.pos++;
      if (token.kind !== 'punct') {
        continue;
      }
      if (token.text === '<' || OPEN[token.text]) {
        depth++;
      } else if ((token.text === '>' || CLOSE.has(token.text)) && --depth <= 0) {
        return;
      }
    }
  }

  private decorators(): void {
    while (this.is('@')) {
      this.pos++;
      while (this.tok()?.kind === 'id' || this.is('.')) {
        this.pos++;
      }
      if (this.is('(')) {
        this.group();
      }
    }
  }

  /**
   * A line break before the current token ends what came before. In a type
   * a trailing `>` closes type arguments, in an expression it is an operator.
   */
  private lineEnds(type: boolean): boolean {
    const tok = this.tok();
    const prev = this.tokens[this.pos - 1];
    if (!tok?.newlineBefore || !prev) {
      return false;
    }
    const continues = (token: Token) =>
      token.kind === 'punct' && !CLOSE.has(token.text) && !(type && token.text === '>');
    const continueWords = ['extends', 'keyof', 'typeof', 'infer', 'is', 'as', 'satisfies', 'new', 'in', 'of'];
    if (continues(prev) || (prev.kind === 'id' && continueWords.includes(prev.text))) {
      return false;
    }
    if (
      tok.kind === 'punct' &&
      tok.text !== '[' &&
      tok.text !== '(' &&
      tok.text !== '{' &&
      tok.text !== '@' &&
      tok.text !== '#'
    ) {
      return false;
    }
    return !(tok.kind === 'id' && ['extends', 'as', 'satisfies', 'in', 'instanceof'].includes(tok.text));
  }

  /**
   * Reads up to a stop token at depth 0, a closer that leaves the depth, or a
   * line break that ends the line. Types count `<…>` as brackets, expressions
   * do not.
   */
  private until(stops: string[], type: boolean): string {
    const from = this.pos;
    let depth = 0;
    while (this.pos < this.tokens.length) {
      const token = this.tok()!;
      if (depth === 0 && this.pos > from && this.lineEnds(type)) {
        break;
      }
      if (token.kind === 'punct') {
        // `{` ends a return type only after a whole type: `(): { a: T } {`
        const prev = this.tokens[this.pos - 1];
        const ends =
          token.text !== '{' ||
          (this.pos > from && (prev.kind !== 'punct' || [')', ']', '>', '}'].includes(prev.text)));
        if (depth === 0 && stops.includes(token.text) && ends) {
          break;
        }
        if (OPEN[token.text] || (type && token.text === '<')) {
          depth++;
        } else if (CLOSE.has(token.text) || (type && token.text === '>')) {
          if (depth === 0) {
            break;
          }
          depth--;
        }
      }
      this.pos++;
    }
    return this.slice(from, this.pos);
  }

  private type(stops = [';', ',', '=']): string {
    const startToken = this.tok();
    const text = this.until(stops, true);
    if (!text) {
      this.fail('type expected', startToken);
    }
    return text;
  }

  /** an annotation `: T`, or '' */
  private annotation(stops?: string[]): string {
    if (!this.is(':')) {
      return '';
    }
    this.pos++;
    return this.type(stops);
  }

  /** skips `= expression` */
  private initializer(stops: string[]): string {
    if (!this.is('=')) {
      return '';
    }
    this.pos++;
    const startToken = this.tok();
    const text = this.until(stops, false);
    if (!text) {
      this.fail('expression expected', startToken);
    }
    return text;
  }

  /** a statement nothing here draws: up to `;`, or a line that starts a new one */
  private skipStatement(): void {
    let depth = 0;
    const from = this.pos;
    while (this.pos < this.tokens.length) {
      const token = this.tok()!;
      if (
        depth === 0 &&
        this.pos > from &&
        token.newlineBefore &&
        token.kind !== 'str' &&
        STATEMENT_START.has(token.text)
      ) {
        return;
      }
      this.pos++;
      if (token.kind !== 'punct') {
        continue;
      }
      if (OPEN[token.text]) {
        depth++;
      } else if (CLOSE.has(token.text)) {
        depth = Math.max(0, depth - 1);
      } else if (token.text === ';' && depth === 0) {
        return;
      }
    }
  }

  // ------------------------------------------------ statements

  private statement(): void {
    this.decorators();
    const modifiers = new Set<string>();
    for (;;) {
      const token = this.tok();
      const next = this.tok(1);
      if (!token || token.kind !== 'id' || !next) {
        break;
      }
      const word =
        token.text === 'export' ||
        token.text === 'declare' ||
        (token.text === 'default' && modifiers.has('export')) ||
        (token.text === 'abstract' && next.text === 'class') ||
        (token.text === 'const' && next.text === 'enum');
      if (!word) {
        break;
      }
      modifiers.add(token.text);
      this.pos++;
    }
    const keyword = this.tok();
    const name = this.tok(1);
    const named = name?.kind === 'id' && !['extends', 'implements'].includes(name.text);
    if (keyword?.text === 'class' && keyword.kind === 'id') {
      this.pos++;
      this.classDecl(named ? name.text : '', modifiers);
    } else if (keyword?.text === 'interface' && named) {
      this.pos += 2;
      this.interfaceDecl(name.text, modifiers);
    } else if (keyword?.text === 'enum' && named) {
      this.pos += 2;
      this.enumDecl(name.text, modifiers);
    } else if (keyword?.text === 'type' && named && (this.is('=', 2) || this.is('<', 2))) {
      this.pos += 2;
      this.typeDecl(name.text, modifiers);
    } else {
      this.skipStatement();
    }
  }

  private decl(name: string, modifiers: Set<string>, sub?: string): Decl {
    let label = name;
    if (this.is('<')) {
      label += `<${this.typeParams().join(', ')}>`;
    }
    return {
      name,
      id: '',
      label,
      sub,
      file: this.file,
      exported: modifiers.has('export'),
      attrs: [],
      methods: [],
      extends: [],
      implements: [],
      refs: [],
    };
  }

  /** the names of `<T, K extends X = Y>` */
  private typeParams(): string[] {
    const names: string[] = [];
    this.pos++;
    while (this.pos < this.tokens.length && !this.is('>')) {
      while (['const', 'in', 'out'].includes(this.tok()!.text) && this.tok(1)?.kind === 'id') {
        this.pos++;
      }
      if (this.tok()?.kind === 'id') {
        names.push(this.tok()!.text);
        this.pos++;
      }
      this.until([',', '>'], true);
      if (this.is(',')) {
        this.pos++;
      }
    }
    this.pos++;
    return names;
  }

  /** `Base<T>, Other` after `extends` or `implements`: the names without type arguments */
  private heritage(list: string[]): void {
    do {
      this.pos++;
      const from = this.pos;
      while (this.tok()?.kind === 'id' || this.is('.')) {
        if (this.tok()!.text === 'implements' || (this.tok()!.text === 'extends' && this.pos > from)) {
          break;
        }
        this.pos++;
      }
      const name = this.slice(from, this.pos);
      if (this.is('<')) {
        this.angles();
      }
      if (this.is('(')) {
        this.group();
      }
      if (name) {
        list.push(name);
      } else {
        this.fail('type expected');
      }
    } while (this.is(','));
  }

  /** `{`, or a warning */
  private open(): boolean {
    if (this.is('{')) {
      this.pos++;
      return true;
    }
    this.fail("'{' expected");
    this.skipStatement();
    return false;
  }

  /** runs `member` up to the closing `}` */
  private body(member: () => void): void {
    while (this.pos < this.tokens.length && !this.is('}')) {
      const start = this.pos;
      member();
      if (this.pos === start) {
        this.fail('unexpected token');
        this.pos++;
      }
    }
    if (this.is('}')) {
      this.pos++;
    } else {
      this.fail("'}' expected");
    }
  }

  private classDecl(name: string, modifiers: Set<string>): void {
    if (name) {
      this.pos++;
    }
    const decl = this.decl(name, modifiers, modifiers.has('abstract') ? '«abstract»' : undefined);
    while (this.is('extends') || this.is('implements')) {
      this.heritage(this.tok()!.text === 'extends' ? decl.extends : decl.implements);
    }
    if (!this.open()) {
      return;
    }
    const seen = new Set<string>();
    this.body(() => this.classMember(decl, seen));
    if (name) {
      this.decls.push(decl);
    }
  }

  private interfaceDecl(name: string, modifiers: Set<string>): void {
    const decl = this.decl(name, modifiers, '«interface»');
    if (this.is('extends')) {
      this.heritage(decl.extends);
    }
    if (!this.open()) {
      return;
    }
    const seen = new Set<string>();
    this.body(() => this.typeMember(decl, seen));
    this.decls.push(decl);
  }

  private enumDecl(name: string, modifiers: Set<string>): void {
    const decl = this.decl(name, modifiers, '«enum»');
    if (!this.open()) {
      return;
    }
    this.body(() => {
      if (this.is(',')) {
        this.pos++;
        return;
      }
      const key = this.tok()!;
      this.pos++;
      const initialValue = this.initializer([',', '}']);
      decl.attrs.push(key.text + (initialValue ? ` = ${short(initialValue)}` : ''));
    });
    this.decls.push(decl);
  }

  /** `type X = { … }` is a card; any other alias is skipped */
  private typeDecl(name: string, modifiers: Set<string>): void {
    const decl = this.decl(name, modifiers, '«type»');
    if (!this.is('=')) {
      this.fail("'=' expected");
      this.skipStatement();
      return;
    }
    this.pos++;
    if (!this.is('{') || this.mapped()) {
      this.type([';']);
      return;
    }
    this.pos++;
    const seen = new Set<string>();
    this.body(() => this.typeMember(decl, seen));
    const after = this.tok();
    if (!after || this.is(';') || (after.newlineBefore && !['&', '|', '[', '.'].includes(after.text))) {
      this.decls.push(decl);
    } else {
      // `{ … } & X`, `{ … }[]`: no object type
      this.type([';']);
    }
  }

  /** at `{`: a mapped type `{ -readonly [K in T]-?: … }`, no object type */
  private mapped(): boolean {
    let offset = 1;
    if (this.is('+', offset) || this.is('-', offset)) {
      offset++;
    }
    if (this.is('readonly', offset)) {
      offset++;
    }
    return this.is('[', offset) && this.tok(offset + 1)?.kind === 'id' && this.is('in', offset + 2);
  }

  // ------------------------------------------------ members

  /** a member's name: identifier, string, number, `#private` or `[computed]` */
  private memberName(): string {
    if (this.is('[')) {
      const from = this.pos;
      this.group();
      return this.slice(from, this.pos);
    }
    const tok = this.tok();
    if (!tok || tok.kind === 'punct') {
      this.fail('property name expected');
      return '';
    }
    this.pos++;
    return tok.text;
  }

  /** `?` (optional) or `!` (definite) after a name; true for `?` */
  private postfix(): boolean {
    if (this.is('?') || this.is('!')) {
      return this.tokens[this.pos++].text === '?';
    }
    return false;
  }

  /** the end of a member: `;` or `,`, else a line break */
  private memberEnd(): void {
    if (this.is(';') || this.is(',')) {
      this.pos++;
    }
  }

  private params(): Param[] {
    const parsed: Param[] = [];
    if (!this.is('(')) {
      this.fail("'(' expected");
      return parsed;
    }
    this.pos++;
    while (this.pos < this.tokens.length && !this.is(')')) {
      const start = this.pos;
      this.decorators();
      const modifiers: string[] = [];
      while (
        PARAM_MODIFIERS.has(this.tok()!.text) &&
        (this.nameStart(this.tok(1)) || this.is('{', 1) || this.is('...', 1))
      ) {
        modifiers.push(this.tok()!.text);
        this.pos++;
      }
      const rest = this.is('...');
      if (rest) {
        this.pos++;
      }
      let name: string;
      if (this.is('{') || this.is('[')) {
        name = this.is('{') ? '{…}' : '[…]';
        this.group();
      } else {
        name = this.memberName();
      }
      const optional = this.postfix();
      const type = this.annotation([',', '=']);
      const initialValue = this.initializer([',']);
      parsed.push({ modifiers, name, rest, optional: optional || !!initialValue, type });
      if (this.is(',')) {
        this.pos++;
      } else if (this.pos === start) {
        this.fail("')' expected");
        break;
      }
    }
    this.pos++;
    return parsed;
  }

  private paramList(params: Param[]): string {
    const list = params.map(
      (param) =>
        `${param.rest ? '...' : ''}${param.name}${param.optional ? '?' : ''}${param.type ? `: ${short(param.type)}` : ''}`,
    );
    const joined = list.join(', ');
    return `(${joined.length > MAX_PARAMS ? '…' : joined})`;
  }

  /** `<T>(…): R` from the `<` or `(`: the parameter list and the return type */
  private signature(): { params: Param[]; returnType: string } {
    if (this.is('<')) {
      this.angles();
    }
    const params = this.params();
    const returnType = this.annotation([';', ',', '{', '=']);
    return { params, returnType };
  }

  private property(decl: Decl, modifiers: string[], name: string, optional: boolean, type: string): void {
    decl.attrs.push(`${prefix(modifiers, name)}${name}${optional ? '?' : ''}${type ? ': ' + short(type) : ''}`);
    if (type) {
      decl.refs.push({ field: name, type, many: MANY_RE.test(type) });
    }
  }

  private method(
    decl: Decl,
    modifiers: string[],
    name: string,
    optional: boolean,
    signature: { params: Param[]; returnType: string },
  ): void {
    const returnType = signature.returnType ? `: ${short(signature.returnType)}` : '';
    decl.methods.push(
      `${prefix(modifiers, name)}${name}${optional ? '?' : ''}${this.paramList(signature.params)}${returnType}`,
    );
  }

  private classMember(decl: Decl, seen: Set<string>): void {
    if (this.is(';')) {
      this.pos++;
      return;
    }
    this.decorators();
    if (this.is('static') && this.is('{', 1)) {
      this.pos++;
      this.group();
      return;
    }
    const modifiers: string[] = [];
    while (MEMBER_MODIFIERS.has(this.tok()?.text ?? '') && this.nameStart(this.tok(1)) && !this.tok(1)!.newlineBefore) {
      modifiers.push(this.tokens[this.pos++].text);
    }
    if (this.is('*')) {
      this.pos++;
    }
    let accessor = '';
    if ((this.is('get') || this.is('set')) && this.nameStart(this.tok(1)) && !this.is('*', 1)) {
      accessor = this.tokens[this.pos++].text;
    }
    const name = this.memberName();
    const optional = this.postfix();
    if (this.is('(') || this.is('<')) {
      const signature = this.signature();
      if (this.is('{')) {
        this.group();
      } else {
        this.memberEnd();
      }
      if (name === 'constructor') {
        for (const param of signature.params) {
          if (param.modifiers.length) {
            this.property(decl, param.modifiers, param.name, param.optional, param.type);
          }
        }
      } else if (accessor) {
        const key = `accessor ${name}`;
        if (!seen.has(key)) {
          seen.add(key);
          this.property(
            decl,
            modifiers,
            name,
            false,
            accessor === 'get' ? signature.returnType : (signature.params[0]?.type ?? ''),
          );
        }
      } else {
        const key = (modifiers.includes('static') ? 'static ' : '') + name;
        if (!seen.has(key)) {
          seen.add(key);
          this.method(decl, modifiers, name, optional, signature);
        }
      }
      return;
    }
    // no `,`: an initializer such as `new Map<K, V>()` has one at depth 0
    const type = this.annotation([';', '=']);
    this.initializer([';']);
    this.memberEnd();
    if (name) {
      this.property(decl, modifiers, name, optional, type);
    }
  }

  /** a member of an interface or object type */
  private typeMember(decl: Decl, seen: Set<string>): void {
    if (this.is(';') || this.is(',')) {
      this.pos++;
      return;
    }
    const modifiers: string[] = [];
    while ((this.is('readonly') || this.is('get') || this.is('set')) && this.nameStart(this.tok(1))) {
      this.pos++;
    }
    if (this.is('(') || this.is('<') || (this.is('new') && (this.is('(', 1) || this.is('<', 1)))) {
      const ctor = this.is('new');
      if (ctor) {
        this.pos++;
      }
      const signature = this.signature();
      this.memberEnd();
      decl.methods.push(
        `${ctor ? 'new ' : ''}${this.paramList(signature.params)}${signature.returnType ? `: ${short(signature.returnType)}` : ''}`,
      );
      return;
    }
    if (this.is('[') && this.tok(1)?.kind === 'id' && this.is(':', 2)) {
      const key = this.tok(1)!.text;
      this.pos += 3;
      const keyType = this.type([']']);
      if (this.is(']')) {
        this.pos++;
      }
      const type = this.annotation([';', ',']);
      this.memberEnd();
      decl.attrs.push(`[${key}: ${short(keyType)}]: ${short(type)}`);
      return;
    }
    const name = this.memberName();
    const optional = this.postfix();
    if (this.is('(') || this.is('<')) {
      const signature = this.signature();
      this.memberEnd();
      if (!seen.has(name)) {
        seen.add(name);
        this.method(decl, modifiers, name, optional, signature);
      }
      return;
    }
    const type = this.annotation([';', ',']);
    this.memberEnd();
    if (name) {
      this.property(decl, modifiers, name, optional, type);
    }
  }
}

/** `+`, `-` or `#`, then `static ` and `abstract ` */
function prefix(modifiers: string[], name: string): string {
  const visibility =
    modifiers.includes('private') || name.startsWith('#') ? '-' : modifiers.includes('protected') ? '#' : '+';
  return (
    visibility + (modifiers.includes('static') ? 'static ' : '') + (modifiers.includes('abstract') ? 'abstract ' : '')
  );
}

/** the declarations of one file */
export function scan(file: SourceFile): Scan {
  const parser = new Parser(file);
  parser.run();
  return { decls: parser.decls, error: parser.error };
}
