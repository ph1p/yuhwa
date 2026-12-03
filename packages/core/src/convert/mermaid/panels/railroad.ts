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
const bare = (s: string): string =>
  s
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

interface IrTok {
  v: string;
  str?: boolean;
}

function irTokens(src: string): IrTok[] {
  const out: IrTok[] = [];
  const re = /\s+|"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([\p{L}_][\p{L}\p{N}_-]*)|(.)/gu;
  for (const m of src.matchAll(re)) {
    if (m[1] !== undefined || m[2] !== undefined) {
      out.push({ v: (m[1] ?? m[2]).replace(/\\(.)/g, '$1'), str: true });
    } else if (m[3] ?? m[4]) {
      out.push({ v: (m[3] ?? m[4])! });
    }
  }
  return out;
}

const LIST: Record<string, 'seq' | 'choice'> = { sequence: 'seq', choice: 'choice' };
const ONE: Record<string, (e: Expr) => Expr> = {
  optional: (item) => ({ k: 'opt', item }),
  oneOrMore: (item) => ({ k: 'many', item, min: 1 }),
  zeroOrMore: (item) => ({ k: 'opt', item: { k: 'many', item, min: 1 } }),
};
const TEXT: Record<string, 'term' | 'nt' | 'special'> = { terminal: 'term', nonterminal: 'nt', special: 'special' };

/** one statement `name = call ;` as an EBNF rule line, or undefined */
function irRule(src: string, line: number, ctx: Ctx): string | undefined {
  const toks = irTokens(src);
  let i = 0;
  const fail = (msg: string): undefined => {
    ctx.warn(line, `railroad: ${msg}`);
    return undefined;
  };
  const expr = (): Expr | undefined => {
    const t = toks[i++];
    if (!t) {
      return fail('the rule ends early');
    }
    if (t.str) {
      return { k: 'term', text: t.v };
    }
    if (toks[i]?.v !== '(') {
      // a bare name reads as a reference to that rule
      return /^[\p{L}_]/u.test(t.v) ? { k: 'nt', text: t.v } : fail(`unexpected "${t.v}"`);
    }
    i++;
    const args: Expr[] = [];
    while (i < toks.length && toks[i].v !== ')') {
      if (toks[i].v === ',') {
        i++;
        continue;
      }
      if (TEXT[t.v] && toks[i].str) {
        args.push({ k: 'term', text: toks[i++].v });
        continue;
      }
      const a = expr();
      if (!a) {
        return undefined;
      }
      args.push(a);
    }
    i++;
    if (TEXT[t.v]) {
      const text = args[0]?.k === 'term' || args[0]?.k === 'nt' ? args[0].text : '';
      return { k: TEXT[t.v], text };
    }
    if (LIST[t.v]) {
      return args.length === 1 ? args[0] : { k: LIST[t.v], items: args };
    }
    if (ONE[t.v]) {
      const item: Expr = args.length === 1 ? args[0] : { k: 'seq', items: args };
      return ONE[t.v](item);
    }
    return fail(`unknown constructor "${t.v}"`);
  };
  const name = toks[i++];
  if (!name || name.str || toks[i++]?.v !== '=') {
    return fail(`could not read "${src.trim().slice(0, 40)}"`);
  }
  const e = expr();
  return e && `${name.v} = ${toEbnf(e)} ;`;
}

/** statements end at a `;` outside strings; they may span lines */
function irRules(lines: Line[], ctx: Ctx): string[] {
  const out: string[] = [];
  let buf = '';
  let start = 0;
  for (const l of lines) {
    if (!buf) {
      start = l.line;
    }
    for (const part of l.text.split(/(;)(?=(?:[^"]*"[^"]*")*[^"]*$)/)) {
      if (part === ';') {
        const r = buf.trim() && irRule(buf, start, ctx);
        if (r) {
          out.push(r);
        }
        buf = '';
        start = l.line;
      } else {
        buf += part + ' ';
      }
    }
  }
  if (buf.trim()) {
    const r = irRule(buf, start, ctx);
    if (r) {
      out.push(r);
    }
  }
  return out;
}

export const railroad: Converter = (lines, ctx) => {
  const state: TitleState = {};
  const rules: Line[] = [];
  readStatements(lines, ctx, state, (l) => {
    if (/^(?:config|style|classDef)\b/.test(l.text)) {
      ctx.warnOnce('rr-style', l.line, 'railroad: styling statements are skipped');
      return true;
    }
    rules.push(l);
    return true;
  });
  const title = state.title ?? ctx.title;
  const named = ctx.type?.match(/^railroad-(ebnf|abnf|peg)(?:-beta)?$/)?.[1] as 'ebnf' | 'abnf' | 'peg' | undefined;
  const notation = named ?? notationOf(rules.map((l) => l.text));
  let body: string[];
  if (notation === 'ir') {
    body = irRules(rules, ctx);
  } else {
    // keep the author's line breaks, one indent level in; a lone `}` would
    // end the panel, so it joins the line before
    body = [];
    for (const l of rules) {
      if (l.text === '}' && body.length) {
        body[body.length - 1] += ' ' + l.text;
      } else {
        body.push(l.text);
      }
    }
  }
  if (!body.length) {
    ctx.warn(lines[0]?.line ?? 1, 'railroad: no rules, so the diagram is empty');
  }
  const props = notation === 'abnf' || notation === 'peg' ? [`notation: ${notation}`] : [];
  return panel('railroad', panelId(title, 'grammar'), title, props, body);
};
