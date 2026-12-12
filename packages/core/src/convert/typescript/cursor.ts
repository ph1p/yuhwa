import type { Token } from './lexer.ts';
import type { Scan } from './types.ts';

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

/** the token position and the skipping helpers the declaration parser builds on */
export class TokenCursor {
  error: Scan['error'];
  protected pos: number = 0;
  protected readonly tokens: Token[];
  protected readonly source: string;

  constructor(tokens: Token[], source: string) {
    this.tokens = tokens;
    this.source = source;
  }

  protected tok(offset: number = 0): Token | undefined {
    return this.tokens[this.pos + offset];
  }

  protected is(text: string, offset: number = 0): boolean {
    const tok = this.tokens[this.pos + offset];
    return !!tok && tok.text === text && tok.kind !== 'str';
  }

  protected fail(text: string, tok: Token | undefined = this.tok()): void {
    this.error ??= { pos: tok?.start ?? this.source.length, text };
  }

  protected slice(from: number, to: number): string {
    if (to <= from) {
      return '';
    }
    return this.source.slice(this.tokens[from].start, this.tokens[to - 1].end);
  }

  /** can name a member: an identifier, string, number, `[computed]` or `#private` */
  protected nameStart(tok: Token | undefined): boolean {
    return !!tok && (tok.kind !== 'punct' || tok.text === '[' || tok.text === '*');
  }

  /** skips `(…)`, `[…]` or `{…}` from its opener */
  protected group(): void {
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
  protected angles(): void {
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

  protected decorators(): void {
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
  protected lineEnds(type: boolean): boolean {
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
  protected until(stops: string[], type: boolean): string {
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

  protected type(stops: string[] = [';', ',', '=']): string {
    const startToken = this.tok();
    const text = this.until(stops, true);
    if (!text) {
      this.fail('type expected', startToken);
    }
    return text;
  }

  /** an annotation `: T`, or '' */
  protected annotation(stops?: string[]): string {
    if (!this.is(':')) {
      return '';
    }
    this.pos++;
    return this.type(stops);
  }

  /** skips `= expression` */
  protected initializer(stops: string[]): string {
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
  protected skipStatement(): void {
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
}
