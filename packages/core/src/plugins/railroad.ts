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
 * colors; `wrap: <px>` breaks a rule wider than that into rows (`0` never).
 * A panel `width` overrides `wrap`: rows fit the frame, so resizing reflows.
 */
import type { YuhwaPlugin, PanelCtx, PanelKind, PartChange, PartEdit, Theme } from '../plugin.ts';
import { perPass, posNum } from '../plugin.ts';
import { type Notation, type Rule, parseGrammar } from './railroad/grammar.ts';
import { type Tone, drawRule, layoutRule } from './railroad/draw.ts';
import { formatGrammar } from './railroad/format.ts';
import { contentEnd } from './shared.ts';

export interface Railroad {
  notation: Notation;
  rules: Rule[];
}

const NOTATIONS: Notation[] = ['ebnf', 'abnf', 'peg'];

/** a color option as box colors: a color name or any CSS color */
function tone(theme: Theme, color: string | undefined, fallback: Tone): Tone {
  return (color && theme.tone(color)) || fallback;
}

function drawCtx(ctx: PanelCtx, names: Set<string>) {
  const { theme } = ctx;
  const fs = ctx.fs * 0.95;
  const props = ctx.props;
  // a panel `width` (the editor's resize) sets the row width; `wrap: 0` still never breaks
  const wrap = props.wrap === '0' ? 0 : (ctx.width ?? posNum(props.wrap) ?? fs * 48);
  return {
    T: theme,
    fs,
    measure: ctx.measure,
    terminal: tone(
      theme,
      props.terminal,
      theme.tone('green') ?? { fill: theme.node.fill, stroke: theme.accent, text: theme.node.text },
    ),
    nonterminal: tone(theme, props.nonterminal, {
      fill: theme.node.fill,
      stroke: theme.node.stroke,
      text: theme.node.text,
    }),
    idPrefix: ctx.idPrefix ?? '',
    names,
    wrap,
    gap: fs * 1.4,
  };
}

const geometry = perPass(function geometry(diagram: Railroad, ctx: PanelCtx) {
  const drawContext = drawCtx(ctx, new Set(diagram.rules.map((rule) => rule.name)));
  const boxes = diagram.rules.map((rule) => layoutRule(rule, drawContext, drawContext.wrap));
  const ys: number[] = [];
  let y = 0;
  for (const ruleBox of boxes) {
    ys.push(y);
    y += ruleBox.h + drawContext.gap;
  }
  return {
    c: drawContext,
    boxes,
    ys,
    w: Math.max(0, ...boxes.map((ruleBox) => ruleBox.w)),
    h: Math.max(0, y - drawContext.gap),
  };
});

/**
 * `edit` (up, down, remove) on one rule's lines: from its name to the next
 * rule, blank lines after it left in place. Rules that share a line do not move.
 */
function editRule(body: string[], edit: PartEdit, diagram: Railroad): PartChange | null {
  const i = diagram.rules.findIndex((rule) => rule.name === ('id' in edit ? edit.id : undefined));
  const starts = diagram.rules.map((rule) => rule.line);
  if (i < 0 || edit.op === 'set' || edit.op === 'add' || starts.some((start, k) => k && start <= starts[k - 1])) {
    return null;
  }
  const block = (k: number): [number, number] => {
    return [starts[k], contentEnd(body, starts[k + 1] ?? body.length, starts[k] + 1)];
  };
  const [start, end] = block(i);
  if (edit.op === 'remove') {
    return { body: [...body.slice(0, start), ...body.slice(end)] };
  }
  const j = edit.op === 'up' ? i - 1 : i + 1;
  if (j < 0 || j >= starts.length) {
    return null;
  }
  // swap the two blocks, the lines between them staying where they are
  const [upper, lower] = j < i ? [block(j), [start, end]] : [[start, end], block(j)];
  const out = [
    ...body.slice(0, upper[0]),
    ...body.slice(lower[0], lower[1]),
    ...body.slice(upper[1], lower[0]),
    ...body.slice(upper[0], upper[1]),
    ...body.slice(lower[1]),
  ];
  return { body: out, id: diagram.rules[i].name };
}

export const railroadKind: PanelKind<Railroad> = {
  name: 'railroad',
  guide:
    'one grammar rule per statement, `name = definition ;`, drawn as a railroad diagram each. EBNF (default): `"x"` terminals, names for rules, `,` or a space in sequence, `|` alternatives, `[a]` or `a?` optional, `{a}` or `a*` zero or more, `a+` one or more, `( )` groups, `? text ?` a special sequence, `(* comments *)`. `notation: abnf` reads RFC 5234 (`/`, `*a`, `1*a`, `%x41`, `; comment`), `notation: peg` reads `Name <- a / b` with `&a`, `!a` and `.`. Keep a lone `}` off its own line: it ends the panel.',
  syntax: 'railroad id "Title" { notation: ebnf\\n  rule = "a" , ( b | c ) , { d } , [ e ] ; }',
  options: { notation: NOTATIONS, terminal: 'color', nonterminal: 'color', wrap: 'number' },
  help: {
    notation: 'grammar notation of the body: ebnf (default), abnf or peg',
    terminal: 'color of terminal pills',
    nonterminal: 'color of nonterminal boxes',
    wrap: 'break a rule wider than this many px into rows; 0 never. A panel width sets it',
  },
  parse(body, props, warn) {
    const raw = String(props.notation ?? 'ebnf').toLowerCase();
    const notation = (NOTATIONS as string[]).includes(raw) ? (raw as Notation) : 'ebnf';
    return { notation, rules: parseGrammar(body, notation, warn) };
  },
  parts(diagram) {
    return diagram.rules.map((rule) => ({
      id: rule.name,
      label: rule.name,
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
  measure(diagram, ctx) {
    const geom = geometry(diagram, ctx);
    return { w: geom.w, h: geom.h };
  },
  render(diagram, box, ctx) {
    const geom = geometry(diagram, ctx);
    const out: string[] = [];
    geom.boxes.forEach((ruleBox, i) => drawRule(ruleBox, box.x, box.y + geom.ys[i], geom.c, out));
    return out.join('');
  },
};

export const railroad: YuhwaPlugin = {
  name: 'railroad',
  panels: [railroadKind],
};
