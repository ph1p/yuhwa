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

type TokKind = 'id' | 'str' | 'term' | 'special' | 'op' | 'num' | 'rep';

interface Tok {
  kind: TokKind;
  v: string;
  line: number;
  /** a repetition prefix (ABNF `2*4`): its bounds */
  min?: number;
  max?: number;
}

const DEF_OPS = new Set(['=', '::=', ':=', '<-', '=/', '←']);
const ID = /^[\p{L}_][\p{L}\p{N}_]*(?:-[\p{L}\p{N}_]+)*/u;

/** splits the body into tokens; `lines` keeps each token's body line */
export function tokenize(body: string[], notation: Notation, warn: (i: number, msg: string) => void): Tok[] {
  const toks: Tok[] = [];
  let inComment: string | null = null;
  const prevOp = () => {
    const t = toks[toks.length - 1];
    return !t || (t.kind === 'op' && /^(=|::=|:=|\||,|\(|\[|\{|-|=\/)$/.test(t.v));
  };
  body.forEach((src, line) => {
    let i = 0;
    const push = (kind: TokKind, v: string, extra?: Partial<Tok>) => toks.push({ kind, v, line, ...extra });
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
      const c = src[i];
      if (/\s/.test(c)) {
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
      if (c === '#' && notation === 'peg') {
        return;
      }
      if (c === ';' && notation === 'abnf' && rest.slice(1).trim()) {
        return;
      }
      // strings, with ABNF's %s / %i case prefix
      const sm = rest.match(/^(?:%[si])?("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/);
      if (sm) {
        push('str', sm[1].slice(1, -1).replace(/\\(.)/g, '$1'));
        i += sm[0].length;
        continue;
      }
      if (c === '"' || c === "'") {
        warn(line, `railroad: unclosed string ${rest}`);
        push('str', rest.slice(1));
        return;
      }
      // ABNF numeric values, W3C #x code points
      const nm = rest.match(/^%[xdb][0-9a-f]+(?:(?:\.[0-9a-f]+)+|-[0-9a-f]+)?/i) ?? rest.match(/^#x[0-9a-f]+/i);
      if (nm && (nm[0][0] === '%' || notation !== 'peg')) {
        push('term', nm[0]);
        i += nm[0].length;
        continue;
      }
      // character classes
      if (c === '[' && notation !== 'abnf') {
        const cm = rest.match(/^\[(?:[^\]\\]|\\.)+\]/);
        if (cm && (notation === 'peg' || /^\[\^|#x|^\[[^\s\]]-[^\s\]]/.test(cm[0])) && !/\s/.test(cm[0])) {
          push('term', cm[0]);
          i += cm[0].length;
          continue;
        }
      }
      // EBNF special sequence `? text ?` where an operand is expected
      if (c === '?' && notation === 'ebnf' && prevOp()) {
        const end = src.indexOf('?', i + 1);
        if (end > 0) {
          push('special', src.slice(i + 1, end).trim());
          i = end + 1;
          continue;
        }
      }
      // `<name>`: ABNF prose, a BNF name elsewhere
      if (c === '<' && !rest.startsWith('<-')) {
        const pm = rest.match(/^<([^<>]+)>/);
        if (pm) {
          push(notation === 'abnf' ? 'special' : 'id', pm[1].trim());
          i += pm[0].length;
          continue;
        }
      }
      // ABNF repetition prefixes: *, 1*, 2*4, 3
      if (notation === 'abnf') {
        const rm = rest.match(/^(\d*)\*(\d*)/) ?? rest.match(/^(\d+)/);
        if (rm) {
          const exact = !rm[0].includes('*');
          const min = rm[1] ? Number(rm[1]) : 0;
          const max = exact ? min : rm[2] ? Number(rm[2]) : Infinity;
          push('rep', rm[0], { min, max });
          i += rm[0].length;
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
      warn(line, `railroad: unexpected "${c}"`);
      i++;
    }
  });
  return toks;
}

const seq = (items: Expr[]): Expr => (items.length === 1 ? items[0] : { k: 'seq', items });

/** a count as a loop label: `3×`, `2–4×`, `2+×` */
function countLabel(min: number, max: number): string {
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

export function parseRules(toks: Tok[], notation: Notation, warn: (i: number, msg: string) => void): Rule[] {
  let p = 0;
  const peek = (o = 0): Tok | undefined => toks[p + o];
  const isOp = (t: Tok | undefined, ...vs: string[]) => !!t && t.kind === 'op' && vs.includes(t.v);
  const ruleStart = (o = 0) => peek(o)?.kind === 'id' && isOp(peek(o + 1), ...DEF_OPS);
  const ends = () => !peek() || isOp(peek(), ';') || (notation === 'ebnf' && isOp(peek(), '.')) || ruleStart();
  const line = () => peek()?.line ?? toks[toks.length - 1]?.line ?? 0;

  function choice(): Expr {
    const alts = [sequence()];
    while (isOp(peek(), '|', '/')) {
      p++;
      alts.push(sequence());
    }
    if (alts.length === 1) {
      return alts[0];
    }
    // an empty alternative makes the rest optional
    const rest = alts.filter((a) => a.k !== 'skip');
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
        p++;
        continue;
      }
      const before = p;
      const t = term();
      if (t) {
        items.push(t);
      }
      if (p === before) {
        warn(line(), `railroad: unexpected "${peek()!.v}"`);
        p++;
      }
    }
    return items.length ? seq(items) : { k: 'skip' };
  }

  /** a factor, then EBNF's `- exception` */
  function term(): Expr | null {
    const a = factor();
    if (a && notation === 'ebnf' && isOp(peek(), '-')) {
      p++;
      const b = factor();
      if (b) {
        return { k: 'seq', items: [a, { k: 'group', item: b, label: 'except' }] };
      }
    }
    return a;
  }

  function factor(): Expr | null {
    const t = peek();
    if (!t) {
      return null;
    }
    // prefixes
    if (notation === 'peg' && isOp(t, '&', '!')) {
      p++;
      const a = factor();
      return a ? { k: 'group', item: a, label: t.v === '&' ? 'followed by' : 'not followed by' } : null;
    }
    if (t.kind === 'rep') {
      p++;
      const a = factor();
      return a ? repeat(a, t.min!, t.max!) : null;
    }
    if (t.kind === 'num' && isOp(peek(1), '*')) {
      p += 2;
      const a = factor();
      const n = Number(t.v);
      return a ? repeat(a, n, n) : null;
    }
    let a = primary();
    if (!a) {
      return null;
    }
    // postfixes
    for (;;) {
      const s = peek();
      if (isOp(s, '?')) {
        a = { k: 'opt', item: a };
      } else if (isOp(s, '*')) {
        a = { k: 'opt', item: { k: 'many', item: a, min: 1 } };
      } else if (isOp(s, '+')) {
        a = { k: 'many', item: a, min: 1 };
      } else {
        return a;
      }
      p++;
    }
  }

  function primary(): Expr | null {
    const t = peek();
    if (!t) {
      return null;
    }
    switch (t.kind) {
      case 'id':
        p++;
        return { k: 'nt', text: t.v };
      case 'str':
        p++;
        return { k: 'term', text: t.v };
      case 'term':
        p++;
        return { k: 'term', text: t.v };
      case 'special':
        p++;
        return { k: 'special', text: t.v };
      case 'num':
        p++;
        return { k: 'term', text: t.v };
    }
    if (notation === 'peg' && isOp(t, '.')) {
      p++;
      return { k: 'special', text: 'any character' };
    }
    const close = { '(': ')', '[': ']', '{': '}' }[t.v];
    if (t.kind !== 'op' || !close) {
      return null;
    }
    p++;
    const inner = choice();
    if (isOp(peek(), close)) {
      p++;
    } else {
      warn(line(), `railroad: missing "${close}"`);
    }
    if (t.v === '[') {
      return { k: 'opt', item: inner };
    }
    if (t.v === '{') {
      // ISO's `{ a }-` is one or more
      if (isOp(peek(), '-') && notation === 'ebnf' && (ends() || !peek(1) || peek(1)!.kind === 'op')) {
        p++;
        return { k: 'many', item: inner, min: 1 };
      }
      return { k: 'opt', item: { k: 'many', item: inner, min: 1 } };
    }
    return inner;
  }

  const rules: Rule[] = [];
  const byName = new Map<string, Rule>();
  while (p < toks.length) {
    if (!ruleStart()) {
      const t = peek()!;
      if (!isOp(t, ';', '.')) {
        warn(t.line, `railroad: expected a rule like \`name = …;\`, found "${t.v}"`);
      }
      // skip to the next rule
      p++;
      while (p < toks.length && !ruleStart()) {
        p++;
      }
      continue;
    }
    const name = peek()!;
    const op = peek(1)!.v;
    p += 2;
    const expr = choice();
    if (peek() && !ends()) {
      warn(line(), `railroad: unexpected "${peek()!.v}"`);
    }
    if (isOp(peek(), ';', '.')) {
      p++;
    }
    const prev = byName.get(name.v);
    if (op === '=/' && prev) {
      // ABNF incremental alternatives
      const items = prev.expr.k === 'choice' ? prev.expr.items : [prev.expr];
      prev.expr = { k: 'choice', items: [...items, expr] };
      continue;
    }
    const rule: Rule = { name: name.v, expr, line: name.line };
    if (prev) {
      warn(name.line, `railroad: rule "${name.v}" is defined twice`);
    }
    byName.set(name.v, rule);
    rules.push(rule);
  }
  for (const r of rules) {
    r.expr = simplify(r.expr);
  }
  return rules;
}

/** flattens nested sequences and choices and folds empty parts */
export function simplify(e: Expr): Expr {
  switch (e.k) {
    case 'seq': {
      const items = e.items.map(simplify).flatMap((x) => (x.k === 'seq' ? x.items : x.k === 'skip' ? [] : [x]));
      return items.length ? seq(items) : { k: 'skip' };
    }
    case 'choice': {
      const items = e.items.map(simplify).flatMap((x) => (x.k === 'choice' ? x.items : [x]));
      if (items.some((x) => x.k === 'skip')) {
        const rest = items.filter((x) => x.k !== 'skip');
        return rest.length
          ? simplify({ k: 'opt', item: rest.length === 1 ? rest[0] : { k: 'choice', items: rest } })
          : { k: 'skip' };
      }
      return items.length === 1 ? items[0] : { k: 'choice', items };
    }
    case 'opt': {
      const item = simplify(e.item);
      if (item.k === 'skip' || item.k === 'opt') {
        return item;
      }
      return { k: 'opt', item };
    }
    case 'many':
      return { ...e, item: simplify(e.item) };
    case 'group':
      return { ...e, item: simplify(e.item) };
    default:
      return e;
  }
}

/** reads a whole body */
export function parseGrammar(body: string[], notation: Notation, warn: (i: number, msg: string) => void): Rule[] {
  return parseRules(tokenize(body, notation, warn), notation, warn);
}

const quote = (s: string) => (s.includes('"') ? `'${s}'` : `"${s}"`);

/** an expression in this panel's EBNF, for the Mermaid converter */
export function toEbnf(e: Expr): string {
  const wrap = (s: string, x: Expr) => (x.k === 'seq' || x.k === 'choice' ? `( ${s} )` : s);
  switch (e.k) {
    case 'term':
      return quote(e.text);
    case 'nt':
      return e.text;
    case 'special':
      return `? ${e.text} ?`;
    case 'skip':
      return '( )';
    case 'seq':
      return e.items.map((x) => (x.k === 'choice' ? `( ${toEbnf(x)} )` : toEbnf(x))).join(' , ');
    case 'choice':
      return e.items.map((x) => toEbnf(x)).join(' | ');
    case 'opt':
      return e.item.k === 'many' && !e.item.label ? `{ ${toEbnf(e.item.item)} }` : `[ ${toEbnf(e.item)} ]`;
    case 'many':
      return `${wrap(toEbnf(e.item), e.item)}+`;
    case 'group':
      return toEbnf(e.item);
  }
}
