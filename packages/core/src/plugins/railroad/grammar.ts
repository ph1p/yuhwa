/**
 * Grammar rules for the railroad panel: a tokenizer and a recursive-descent
 * parser for three notations, all read into one expression tree.
 *
 * - `ebnf`: ISO 14977 and W3C style. `=`, `::=` or `:=` defines; `,` or a space
 *   concatenates; `|` alternates; `[a]` and `a?` are optional, `{a}` and `a*`
 *   repeat, `a+` is one or more, `3 * a` a count, `a - b` an exception;
 *   `? text ?` is a special sequence; comments are `(* *)` and `/* *\/`.
 * - `abnf`: RFC 5234. `/` alternates, `*a`, `1*a`, `2*4a`, `3a` repeat, `[a]`
 *   is optional; `%x41`, `%d65-90` are terminals, `<prose>` is prose; `;`
 *   starts a comment unless it ends the line.
 * - `peg`: `<-` defines, `/` is the ordered choice, `&a` and `!a` look ahead,
 *   `.` is any character, `[a-z]` a character class; `#` starts a comment.
 *
 * A rule ends at `;` (or `.` in EBNF), or where the next rule starts. `|` and
 * `/` both alternate in every notation. Nothing here throws: a token the
 * parser does not expect is reported and skipped.
 */

export type Notation = 'ebnf' | 'abnf' | 'peg';

export type Expr =
  | { k: 'term'; text: string }
  | { k: 'nt'; text: string }
  | { k: 'special'; text: string }
  | { k: 'seq'; items: Expr[] }
  | { k: 'choice'; items: Expr[] }
  | { k: 'opt'; item: Expr }
  | { k: 'many'; item: Expr; min: 0 | 1; label?: string }
  | { k: 'group'; item: Expr; label: string }
  | { k: 'skip' };

export interface Rule {
  name: string;
  expr: Expr;
  /** body line of the rule's name */
  line: number;
}

type TokenKind = 'id' | 'str' | 'term' | 'special' | 'op' | 'num' | 'rep';

interface Token {
  kind: TokenKind;
  value: string;
  line: number;
  /** a repetition prefix (ABNF `2*4`): its bounds */
  min?: number;
  max?: number;
}

const DEF_OPS = new Set(['=', '::=', ':=', '<-', '=/', '←']);
const ID = /^[\p{L}_][\p{L}\p{N}_]*(?:-[\p{L}\p{N}_]+)*/u;

/** splits the body into tokens; `lines` keeps each token's body line */
function tokenize(body: string[], notation: Notation, warn: (i: number, msg: string) => void): Token[] {
  const toks: Token[] = [];
  let inComment: string | null = null;
  const prevOp = () => {
    const last = toks[toks.length - 1];
    return !last || (last.kind === 'op' && /^(=|::=|:=|\||,|\(|\[|\{|-|=\/)$/.test(last.value));
  };
  body.forEach((src, line) => {
    let i = 0;
    const push = (kind: TokenKind, value: string, extra?: Partial<Token>) => toks.push({ kind, value, line, ...extra });
    while (i < src.length) {
      if (inComment) {
        const end = src.indexOf(inComment, i);
        if (end < 0) {
          return;
        }
        i = end + inComment.length;
        inComment = null;
        continue;
      }
      const rest = src.slice(i);
      const char = src[i];
      if (/\s/.test(char)) {
        i++;
        continue;
      }
      // comments
      if (rest.startsWith('(*') && notation !== 'abnf') {
        inComment = '*)';
        i += 2;
        continue;
      }
      if (rest.startsWith('/*')) {
        inComment = '*/';
        i += 2;
        continue;
      }
      if (char === '#' && notation === 'peg') {
        return;
      }
      if (char === ';' && notation === 'abnf' && rest.slice(1).trim()) {
        return;
      }
      // strings, with ABNF's %s / %i case prefix
      const stringMatch = rest.match(/^(?:%[si])?("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/);
      if (stringMatch) {
        push('str', stringMatch[1].slice(1, -1).replace(/\\(.)/g, '$1'));
        i += stringMatch[0].length;
        continue;
      }
      if (char === '"' || char === "'") {
        warn(line, `railroad: unclosed string ${rest}`);
        push('str', rest.slice(1));
        return;
      }
      // ABNF numeric values, W3C #x code points
      const numericMatch =
        rest.match(/^%[xdb][0-9a-f]+(?:(?:\.[0-9a-f]+)+|-[0-9a-f]+)?/i) ?? rest.match(/^#x[0-9a-f]+/i);
      if (numericMatch && (numericMatch[0][0] === '%' || notation !== 'peg')) {
        push('term', numericMatch[0]);
        i += numericMatch[0].length;
        continue;
      }
      // character classes
      if (char === '[' && notation !== 'abnf') {
        const classMatch = rest.match(/^\[(?:[^\]\\]|\\.)+\]/);
        if (
          classMatch &&
          (notation === 'peg' || /^\[\^|#x|^\[[^\s\]]-[^\s\]]/.test(classMatch[0])) &&
          !/\s/.test(classMatch[0])
        ) {
          push('term', classMatch[0]);
          i += classMatch[0].length;
          continue;
        }
      }
      // EBNF special sequence `? text ?` where an operand is expected
      if (char === '?' && notation === 'ebnf' && prevOp()) {
        const end = src.indexOf('?', i + 1);
        if (end > 0) {
          push('special', src.slice(i + 1, end).trim());
          i = end + 1;
          continue;
        }
      }
      // `<name>`: ABNF prose, a BNF name elsewhere
      if (char === '<' && !rest.startsWith('<-')) {
        const proseMatch = rest.match(/^<([^<>]+)>/);
        if (proseMatch) {
          push(notation === 'abnf' ? 'special' : 'id', proseMatch[1].trim());
          i += proseMatch[0].length;
          continue;
        }
      }
      // ABNF repetition prefixes: *, 1*, 2*4, 3
      if (notation === 'abnf') {
        const repeatMatch = rest.match(/^(\d*)\*(\d*)/) ?? rest.match(/^(\d+)/);
        if (repeatMatch) {
          const exact = !repeatMatch[0].includes('*');
          const min = repeatMatch[1] ? Number(repeatMatch[1]) : 0;
          const max = exact ? min : repeatMatch[2] ? Number(repeatMatch[2]) : Infinity;
          push('rep', repeatMatch[0], { min, max });
          i += repeatMatch[0].length;
          continue;
        }
      }
      const num = rest.match(/^\d+/);
      if (num) {
        push('num', num[0]);
        i += num[0].length;
        continue;
      }
      const id = rest.match(ID);
      if (id) {
        push('id', id[0]);
        i += id[0].length;
        continue;
      }
      const op = rest.match(/^(::=|:=|<-|=\/|[=|/,;.()[\]{}?*+\-&!←:])/);
      if (op) {
        push('op', op[0] === ':' ? '=' : op[0]);
        i += op[0].length;
        continue;
      }
      warn(line, `railroad: unexpected "${char}"`);
      i++;
    }
  });
  return toks;
}

const seq = (items: Expr[]): Expr => (items.length === 1 ? items[0] : { k: 'seq', items });

/** a count as a loop label: `3×`, `2–4×`, `2+×` */
function countLabel(min: number, max: number) {
  if (max === Infinity) {
    return `${min}+×`;
  }
  return min === max ? `${min}×` : `${min}–${max}×`;
}

/** `a` repeated from `min` to `max` times */
function repeat(item: Expr, min: number, max: number): Expr {
  if (max === 0) {
    return { k: 'skip' };
  }
  if (min === 0 && max === 1) {
    return { k: 'opt', item };
  }
  if (min === 1 && max === 1) {
    return item;
  }
  if (max === Infinity && min <= 1) {
    return min ? { k: 'many', item, min: 1 } : { k: 'opt', item: { k: 'many', item, min: 1 } };
  }
  const loop: Expr = { k: 'many', item, min: 1, label: countLabel(min, max) };
  return min === 0 ? { k: 'opt', item: loop } : loop;
}

function parseRules(toks: Token[], notation: Notation, warn: (i: number, msg: string) => void): Rule[] {
  let pos = 0;
  const peek = (offset = 0): Token | undefined => toks[pos + offset];
  const isOp = (token: Token | undefined, ...ops: string[]) =>
    !!token && token.kind === 'op' && ops.includes(token.value);
  const ruleStart = (offset = 0) => peek(offset)?.kind === 'id' && isOp(peek(offset + 1), ...DEF_OPS);
  const ends = () => !peek() || isOp(peek(), ';') || (notation === 'ebnf' && isOp(peek(), '.')) || ruleStart();
  const line = () => peek()?.line ?? toks[toks.length - 1]?.line ?? 0;

  function choice(): Expr {
    const alts = [sequence()];
    while (isOp(peek(), '|', '/')) {
      pos++;
      alts.push(sequence());
    }
    if (alts.length === 1) {
      return alts[0];
    }
    // an empty alternative makes the rest optional
    const rest = alts.filter((alt) => alt.k !== 'skip');
    if (rest.length < alts.length) {
      return rest.length
        ? { k: 'opt', item: rest.length === 1 ? rest[0] : { k: 'choice', items: rest } }
        : { k: 'skip' };
    }
    return { k: 'choice', items: alts };
  }

  function sequence(): Expr {
    const items: Expr[] = [];
    while (!ends() && !isOp(peek(), '|', '/', ')', ']', '}')) {
      if (isOp(peek(), ',')) {
        pos++;
        continue;
      }
      const before = pos;
      const item = term();
      if (item) {
        items.push(item);
      }
      if (pos === before) {
        warn(line(), `railroad: unexpected "${peek()!.value}"`);
        pos++;
      }
    }
    return items.length ? seq(items) : { k: 'skip' };
  }

  /** a factor, then EBNF's `- exception` */
  function term(): Expr | null {
    const operand = factor();
    if (operand && notation === 'ebnf' && isOp(peek(), '-')) {
      pos++;
      const exception = factor();
      if (exception) {
        return { k: 'seq', items: [operand, { k: 'group', item: exception, label: 'except' }] };
      }
    }
    return operand;
  }

  function factor(): Expr | null {
    const token = peek();
    if (!token) {
      return null;
    }
    // prefixes
    if (notation === 'peg' && isOp(token, '&', '!')) {
      pos++;
      const operand = factor();
      return operand
        ? { k: 'group', item: operand, label: token.value === '&' ? 'followed by' : 'not followed by' }
        : null;
    }
    if (token.kind === 'rep') {
      pos++;
      const operand = factor();
      return operand ? repeat(operand, token.min!, token.max!) : null;
    }
    if (token.kind === 'num' && isOp(peek(1), '*')) {
      pos += 2;
      const operand = factor();
      const count = Number(token.value);
      return operand ? repeat(operand, count, count) : null;
    }
    let operand = primary();
    if (!operand) {
      return null;
    }
    // postfixes
    for (;;) {
      const next = peek();
      if (isOp(next, '?')) {
        operand = { k: 'opt', item: operand };
      } else if (isOp(next, '*')) {
        operand = { k: 'opt', item: { k: 'many', item: operand, min: 1 } };
      } else if (isOp(next, '+')) {
        operand = { k: 'many', item: operand, min: 1 };
      } else {
        return operand;
      }
      pos++;
    }
  }

  function primary(): Expr | null {
    const token = peek();
    if (!token) {
      return null;
    }
    switch (token.kind) {
      case 'id':
        pos++;
        return { k: 'nt', text: token.value };
      case 'str':
        pos++;
        return { k: 'term', text: token.value };
      case 'term':
        pos++;
        return { k: 'term', text: token.value };
      case 'special':
        pos++;
        return { k: 'special', text: token.value };
      case 'num':
        pos++;
        return { k: 'term', text: token.value };
    }
    if (notation === 'peg' && isOp(token, '.')) {
      pos++;
      return { k: 'special', text: 'any character' };
    }
    const close = { '(': ')', '[': ']', '{': '}' }[token.value];
    if (token.kind !== 'op' || !close) {
      return null;
    }
    pos++;
    const inner = choice();
    if (isOp(peek(), close)) {
      pos++;
    } else {
      warn(line(), `railroad: missing "${close}"`);
    }
    if (token.value === '[') {
      return { k: 'opt', item: inner };
    }
    if (token.value === '{') {
      // ISO's `{ a }-` is one or more
      if (isOp(peek(), '-') && notation === 'ebnf' && (ends() || !peek(1) || peek(1)!.kind === 'op')) {
        pos++;
        return { k: 'many', item: inner, min: 1 };
      }
      return { k: 'opt', item: { k: 'many', item: inner, min: 1 } };
    }
    return inner;
  }

  const rules: Rule[] = [];
  const byName = new Map<string, Rule>();
  while (pos < toks.length) {
    if (!ruleStart()) {
      const token = peek()!;
      if (!isOp(token, ';', '.')) {
        warn(token.line, `railroad: expected a rule like \`name = …;\`, found "${token.value}"`);
      }
      // skip to the next rule
      pos++;
      while (pos < toks.length && !ruleStart()) {
        pos++;
      }
      continue;
    }
    const name = peek()!;
    const op = peek(1)!.value;
    pos += 2;
    const expr = choice();
    if (peek() && !ends()) {
      warn(line(), `railroad: unexpected "${peek()!.value}"`);
    }
    if (isOp(peek(), ';', '.')) {
      pos++;
    }
    const prev = byName.get(name.value);
    if (op === '=/' && prev) {
      // ABNF incremental alternatives
      const items = prev.expr.k === 'choice' ? prev.expr.items : [prev.expr];
      prev.expr = { k: 'choice', items: [...items, expr] };
      continue;
    }
    const rule: Rule = { name: name.value, expr, line: name.line };
    if (prev) {
      warn(name.line, `railroad: rule "${name.value}" is defined twice`);
    }
    byName.set(name.value, rule);
    rules.push(rule);
  }
  for (const rule of rules) {
    rule.expr = simplify(rule.expr);
  }
  return rules;
}

/** flattens nested sequences and choices and folds empty parts */
function simplify(expr: Expr): Expr {
  switch (expr.k) {
    case 'seq': {
      const items = expr.items
        .map(simplify)
        .flatMap((item) => (item.k === 'seq' ? item.items : item.k === 'skip' ? [] : [item]));
      return items.length ? seq(items) : { k: 'skip' };
    }
    case 'choice': {
      const items = expr.items.map(simplify).flatMap((item) => (item.k === 'choice' ? item.items : [item]));
      if (items.some((item) => item.k === 'skip')) {
        const rest = items.filter((item) => item.k !== 'skip');
        return rest.length
          ? simplify({ k: 'opt', item: rest.length === 1 ? rest[0] : { k: 'choice', items: rest } })
          : { k: 'skip' };
      }
      return items.length === 1 ? items[0] : { k: 'choice', items };
    }
    case 'opt': {
      const item = simplify(expr.item);
      if (item.k === 'skip' || item.k === 'opt') {
        return item;
      }
      return { k: 'opt', item };
    }
    case 'many':
      return { ...expr, item: simplify(expr.item) };
    case 'group':
      return { ...expr, item: simplify(expr.item) };
    default:
      return expr;
  }
}

/** reads a whole body */
export function parseGrammar(body: string[], notation: Notation, warn: (i: number, msg: string) => void): Rule[] {
  return parseRules(tokenize(body, notation, warn), notation, warn);
}

const quote = (text: string) => (text.includes('"') ? `'${text}'` : `"${text}"`);

/** an expression in this panel's EBNF, for the Mermaid converter */
export function toEbnf(expr: Expr): string {
  const wrap = (text: string, inner: Expr) => (inner.k === 'seq' || inner.k === 'choice' ? `( ${text} )` : text);
  switch (expr.k) {
    case 'term':
      return quote(expr.text);
    case 'nt':
      return expr.text;
    case 'special':
      return `? ${expr.text} ?`;
    case 'skip':
      return '( )';
    case 'seq':
      return expr.items.map((item) => (item.k === 'choice' ? `( ${toEbnf(item)} )` : toEbnf(item))).join(' , ');
    case 'choice':
      return expr.items.map((item) => toEbnf(item)).join(' | ');
    case 'opt':
      return expr.item.k === 'many' && !expr.item.label ? `{ ${toEbnf(expr.item.item)} }` : `[ ${toEbnf(expr.item)} ]`;
    case 'many':
      return `${wrap(toEbnf(expr.item), expr.item)}+`;
    case 'group':
      return toEbnf(expr.item);
  }
}
