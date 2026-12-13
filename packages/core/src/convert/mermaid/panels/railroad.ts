/**
 * Mermaid railroad diagrams: `railroad-ebnf-beta`, `railroad-abnf-beta`,
 * `railroad-peg-beta` and `railroad-beta` (constructor calls).
 *
 * The grammar text of the first three carries over as it is, with the panel's
 * `notation` set. The keyword names it; for plain `railroad-beta` it is read
 * from the rules themselves: `<-` is PEG; `/`, `%x41` or a `*a` prefix is
 * ABNF; anything else EBNF. Constructor calls are read
 * into the panel's expression tree and written back as EBNF.
 */
import { type Expr, toEbnf } from '../../../plugins/railroad/grammar.ts';
import { type Converter, type Ctx, type Line, panel, panelId } from '../util.ts';
import { type TitleState, readStatements } from './common.ts';

const IR_RE = /\b(?:terminal|nonterminal|sequence|choice|optional|zeroOrMore|oneOrMore|special)\s*\(/;

/** the text outside quoted strings and comments */
const bare = (text: string) =>
  text
    .replace(/"[^"]*"|'[^']*'/g, '""')
    .replace(/\/\*.*?\*\/|\(\*.*?\*\)/g, ' ')
    .replace(/(^|\s)#.*$/, '$1');

function notationOf(lines: string[]): 'ir' | 'ebnf' | 'abnf' | 'peg' {
  const text = lines.map(bare).join('\n');
  if (IR_RE.test(text)) {
    return 'ir';
  }
  if (/<-|←/.test(text)) {
    return 'peg';
  }
  if (/%[xdb][0-9a-f]/i.test(text) || /(?:^|[\s(=/[])\d*\*\d*[\p{L}"(%[<]/u.test(text) || /\//.test(text)) {
    return 'abnf';
  }
  return 'ebnf';
}

// -- railroad-beta: constructor calls ---------------------------------------

interface IrToken {
  value: string;
  quoted?: boolean;
}

function irTokens(src: string): IrToken[] {
  const out: IrToken[] = [];
  const tokenRe = /\s+|"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([\p{L}_][\p{L}\p{N}_-]*)|(.)/gu;
  for (const match of src.matchAll(tokenRe)) {
    if (match[1] !== undefined || match[2] !== undefined) {
      out.push({ value: (match[1] ?? match[2]).replace(/\\(.)/g, '$1'), quoted: true });
    } else if (match[3] ?? match[4]) {
      out.push({ value: match[3] ?? match[4] });
    }
  }
  return out;
}

const LIST: Record<string, 'seq' | 'choice'> = { sequence: 'seq', choice: 'choice' };
const ONE: Record<string, (item: Expr) => Expr> = {
  optional: (item) => ({ k: 'opt', item }),
  oneOrMore: (item) => ({ k: 'many', item, min: 1 }),
  zeroOrMore: (item) => ({ k: 'opt', item: { k: 'many', item, min: 1 } }),
};
const TEXT: Record<string, 'term' | 'nt' | 'special'> = { terminal: 'term', nonterminal: 'nt', special: 'special' };

/** one statement `name = call ;` as an EBNF rule line, or undefined */
function irRule(src: string, line: number, ctx: Ctx): string | undefined {
  const tokens = irTokens(src);
  let position = 0;
  const fail = (message: string) => {
    ctx.warn(line, `railroad: ${message}`);
    return undefined;
  };
  const expr = (): Expr | undefined => {
    const token = tokens[position++];
    if (!token) {
      return fail('the rule ends early');
    }
    if (token.quoted) {
      return { k: 'term', text: token.value };
    }
    if (tokens[position]?.value !== '(') {
      // a bare name reads as a reference to that rule
      return /^[\p{L}_]/u.test(token.value) ? { k: 'nt', text: token.value } : fail(`unexpected "${token.value}"`);
    }
    position++;
    const args: Expr[] = [];
    while (position < tokens.length && tokens[position].value !== ')') {
      if (tokens[position].value === ',') {
        position++;
        continue;
      }
      if (TEXT[token.value] && tokens[position].quoted) {
        args.push({ k: 'term', text: tokens[position++].value });
        continue;
      }
      const arg = expr();
      if (!arg) {
        return undefined;
      }
      args.push(arg);
    }
    position++;
    if (TEXT[token.value]) {
      const text = args[0]?.k === 'term' || args[0]?.k === 'nt' ? args[0].text : '';
      return { k: TEXT[token.value], text };
    }
    if (LIST[token.value]) {
      return args.length === 1 ? args[0] : { k: LIST[token.value], items: args };
    }
    if (ONE[token.value]) {
      const item: Expr = args.length === 1 ? args[0] : { k: 'seq', items: args };
      return ONE[token.value](item);
    }
    return fail(`unknown constructor "${token.value}"`);
  };
  const name = tokens[position++];
  if (!name || name.quoted || tokens[position++]?.value !== '=') {
    return fail(`could not read "${src.trim().slice(0, 40)}"`);
  }
  const tree = expr();
  return tree && `${name.value} = ${toEbnf(tree)} ;`;
}

/** statements end at a `;` outside strings; they may span lines */
function irRules(lines: Line[], ctx: Ctx): string[] {
  const out: string[] = [];
  let pending = '';
  let start = 0;
  for (const statement of lines) {
    if (!pending) {
      start = statement.line;
    }
    for (const part of statement.text.split(/(;)(?=(?:[^"]*"[^"]*")*[^"]*$)/)) {
      if (part === ';') {
        const rule = pending.trim() && irRule(pending, start, ctx);
        if (rule) {
          out.push(rule);
        }
        pending = '';
        start = statement.line;
      } else {
        pending += part + ' ';
      }
    }
  }
  if (pending.trim()) {
    const rule = irRule(pending, start, ctx);
    if (rule) {
      out.push(rule);
    }
  }
  return out;
}

export const railroad: Converter = (lines, ctx) => {
  const state: TitleState = {};
  const rules: Line[] = [];
  readStatements(lines, ctx, state, (statement) => {
    if (/^(?:config|style|classDef)\b/.test(statement.text)) {
      ctx.warnOnce('rr-style', statement.line, 'railroad: styling statements are skipped');
      return true;
    }
    rules.push(statement);
    return true;
  });
  const title = state.title ?? ctx.title;
  const named = ctx.type?.match(/^railroad-(ebnf|abnf|peg)(?:-beta)?$/)?.[1] as 'ebnf' | 'abnf' | 'peg' | undefined;
  const notation = named ?? notationOf(rules.map((rule) => rule.text));
  let body: string[];
  if (notation === 'ir') {
    body = irRules(rules, ctx);
  } else {
    // keep the author's line breaks, one indent level in; a lone `}` would
    // end the panel, so it joins the line before
    body = [];
    for (const rule of rules) {
      if (rule.text === '}' && body.length) {
        body[body.length - 1] += ' ' + rule.text;
      } else {
        body.push(rule.text);
      }
    }
  }
  if (!body.length) {
    ctx.warn(lines[0]?.line ?? 1, 'railroad: no rules, so the diagram is empty');
  }
  const props = notation === 'abnf' || notation === 'peg' ? [`notation: ${notation}`] : [];
  return panel('railroad', panelId(title, 'grammar'), title, props, body);
};
