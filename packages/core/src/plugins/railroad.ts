/**
 * Railroad (syntax) diagrams as a panel: one diagram per grammar rule, stacked.
 *
 *   railroad json "JSON" {
 *     value = object | array | string | number | "true" | "false" | "null" ;
 *     array = "[" , [ value , { "," , value } ] , "]" ;
 *   }
 *
 * The body is a grammar in EBNF (the default), ABNF or PEG, picked with the
 * `notation` header option; `railroad/grammar.ts` reads all three into one
 * tree and `railroad/draw.ts` lays it out. Terminals are pills, nonterminals
 * boxes that link to their rule.
 *
 * Header options: `notation: ebnf | abnf | peg`; `terminal` and `nonterminal`
 * colours; `wrap: <px>` breaks a rule wider than that into rows (`0` never).
 * A panel `width` overrides `wrap`: rows fit the frame, so resizing reflows.
 */
import type { YuhwaPlugin, PanelCtx, PanelKind, PartChange, PartEdit, Theme } from '../plugin.ts';
import { perPass, posNum } from '../plugin.ts';
import { type Notation, type Rule, parseGrammar } from './railroad/grammar.ts';
import { type DrawCtx, type Tone, drawRule, layoutRule } from './railroad/draw.ts';
import { formatGrammar } from './railroad/format.ts';

export interface Railroad {
  notation: Notation;
  rules: Rule[];
}

const NOTATIONS: Notation[] = ['ebnf', 'abnf', 'peg'];

/** a colour option as box colours: a palette name or any CSS colour */
function tone(T: Theme, c: string | undefined, fallback: Tone): Tone {
  return (c && T.tone(c)) || fallback;
}

function drawCtx(ctx: PanelCtx, names: Set<string>): DrawCtx & { wrap: number; gap: number } {
  const { theme: T } = ctx;
  const fs = ctx.fs * 0.95;
  const props = ctx.props;
  // a panel `width` (the editor's resize) sets the row width; `wrap: 0` still never breaks
  const wrap = props.wrap === '0' ? 0 : (ctx.width ?? posNum(props.wrap) ?? fs * 48);
  return {
    T,
    fs,
    measure: ctx.measure,
    terminal: tone(T, props.terminal, T.tone('green') ?? { fill: T.node.fill, stroke: T.accent, text: T.node.text }),
    nonterminal: tone(T, props.nonterminal, { fill: T.node.fill, stroke: T.node.stroke, text: T.node.text }),
    idPrefix: ctx.idPrefix ?? '',
    names,
    wrap,
    gap: fs * 1.4,
  };
}

const geometry = perPass(function geometry(rr: Railroad, ctx: PanelCtx) {
  const c = drawCtx(ctx, new Set(rr.rules.map((r) => r.name)));
  const boxes = rr.rules.map((r) => layoutRule(r, c, c.wrap));
  const ys: number[] = [];
  let y = 0;
  for (const b of boxes) {
    ys.push(y);
    y += b.h + c.gap;
  }
  return {
    c,
    boxes,
    ys,
    w: Math.max(0, ...boxes.map((b) => b.w)),
    h: Math.max(0, y - c.gap),
  };
});

/**
 * `edit` (up, down, remove) on one rule's lines: from its name to the next
 * rule, blank lines after it left in place. Rules that share a line do not move.
 */
function editRule(body: string[], edit: PartEdit, rr: Railroad): PartChange | null {
  const i = rr.rules.findIndex((r) => r.name === ('id' in edit ? edit.id : undefined));
  const starts = rr.rules.map((r) => r.line);
  if (i < 0 || edit.op === 'set' || edit.op === 'add' || starts.some((l, k) => k && l <= starts[k - 1])) {
    return null;
  }
  const block = (k: number): [number, number] => {
    let end = starts[k + 1] ?? body.length;
    while (end > starts[k] + 1 && !body[end - 1].trim()) {
      end--;
    }
    return [starts[k], end];
  };
  const [s, e] = block(i);
  if (edit.op === 'remove') {
    return { body: [...body.slice(0, s), ...body.slice(e)] };
  }
  const j = edit.op === 'up' ? i - 1 : i + 1;
  if (j < 0 || j >= starts.length) {
    return null;
  }
  // swap the two blocks, the lines between them staying where they are
  const [a, b] = j < i ? [block(j), [s, e]] : [[s, e], block(j)];
  const out = [
    ...body.slice(0, a[0]),
    ...body.slice(b[0], b[1]),
    ...body.slice(a[1], b[0]),
    ...body.slice(a[0], a[1]),
    ...body.slice(b[1]),
  ];
  return { body: out, id: rr.rules[i].name };
}

export const railroadKind: PanelKind<Railroad> = {
  name: 'railroad',
  guide:
    'one grammar rule per statement, `name = definition ;`, drawn as a railroad diagram each. EBNF (default): `"x"` terminals, names for rules, `,` or a space in sequence, `|` alternatives, `[a]` or `a?` optional, `{a}` or `a*` zero or more, `a+` one or more, `( )` groups, `? text ?` a special sequence, `(* comments *)`. `notation: abnf` reads RFC 5234 (`/`, `*a`, `1*a`, `%x41`, `; comment`), `notation: peg` reads `Name <- a / b` with `&a`, `!a` and `.`. Keep a lone `}` off its own line: it ends the panel.',
  syntax: 'railroad id "Title" [notation: ebnf] { rule = "a" , ( b | c ) , { d } , [ e ] ; }',
  options: { notation: NOTATIONS, terminal: 'color', nonterminal: 'color', wrap: 'number' },
  help: {
    notation: 'grammar notation of the body: ebnf (default), abnf or peg',
    terminal: 'colour of terminal pills',
    nonterminal: 'colour of nonterminal boxes',
    wrap: 'break a rule wider than this many px into rows; 0 never. A panel width sets it',
  },
  parse(body, props, warn) {
    const raw = String(props.notation ?? 'ebnf').toLowerCase();
    const notation = (NOTATIONS as string[]).includes(raw) ? (raw as Notation) : 'ebnf';
    return { notation, rules: parseGrammar(body, notation, warn) };
  },
  parts(rr) {
    return rr.rules.map((r) => ({
      id: r.name,
      label: r.name,
      kind: 'rule',
      color: false,
      actions: ['up', 'down', 'remove'],
    }));
  },
  editPart: editRule,
  format(body, props) {
    // ABNF and PEG end a rule at the line break
    return String(props.notation ?? 'ebnf').toLowerCase() === 'ebnf' ? formatGrammar(body, 72) : null;
  },
  measure(rr, ctx) {
    const g = geometry(rr, ctx);
    return { w: g.w, h: g.h };
  },
  render(rr, box, ctx) {
    const g = geometry(rr, ctx);
    const out: string[] = [];
    g.boxes.forEach((b, i) => drawRule(b, box.x, box.y + g.ys[i], g.c, out));
    return out.join('');
  },
};

export const railroad: YuhwaPlugin = {
  name: 'railroad',
  panels: [railroadKind],
};
