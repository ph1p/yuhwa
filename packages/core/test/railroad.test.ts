import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editPart, fromMermaid, parse, render, renderText } from '../src/index.ts';
import { format } from '../src/lsp/format.ts';
import { use } from '../src/core/plugin.ts';
import { railroad } from '../src/plugins/railroad.ts';
import { toEbnf } from '../src/plugins/railroad/grammar.ts';

use(railroad);

const EBNF = `railroad json "JSON" {
  value = object | array | string | "true" ;
  array = "[" , [ value , { "," , value } ] , "]" ;
  object = "{" , [ member , { "," , member } ] , "}" ;
  member = string , ":" , value ;
}
`;

const data = (src: string) => parse(src).panels[0].data as any;
const errors = (src: string) => render(src).diagnostics.filter((d) => d.severity === 'error');
const rules = (src: string) => Object.fromEntries(data(src).rules.map((r: any) => [r.name, toEbnf(r.expr)]));

test('railroad: parses EBNF rules', () => {
  const d = parse(EBNF);
  assert.deepEqual(d.diagnostics, []);
  const rr = d.panels[0].data as any;
  assert.equal(rr.notation, 'ebnf');
  assert.deepEqual(
    rr.rules.map((r: any) => r.name),
    ['value', 'array', 'object', 'member'],
  );
  assert.deepEqual(rules(EBNF), {
    value: 'object | array | string | "true"',
    array: '"[" , [ value , { "," , value } ] , "]"',
    object: '"{" , [ member , { "," , member } ] , "}"',
    member: 'string , ":" , value',
  });
});

test('railroad: W3C EBNF postfix operators, comments and specials', () => {
  const src = `railroad g {
  number ::= sign? digit+ ( "." digit+ )? /* W3C */
  list = item ( "," item )* ; (* ISO *)
  any = ? any character ? - '"' ;
}
`;
  assert.deepEqual(parse(src).diagnostics, []);
  const r = rules(src);
  assert.equal(r.number, '[ sign ] , digit+ , [ "." , digit+ ]');
  assert.equal(r.list, 'item , { "," , item }');
  assert.equal(r.any, `? any character ? , '"'`);
});

test('railroad: parses ABNF', () => {
  const src = `railroad uri {
  notation: abnf
  scheme = ALPHA *( ALPHA / DIGIT / "+" ) ; letters first
  hex = 2*4HEXDIG / %x41-46
  three = 3DIGIT
  scheme =/ "x"
}
`;
  const d = parse(src);
  assert.deepEqual(d.diagnostics, []);
  const rr = d.panels[0].data as any;
  assert.equal(rr.notation, 'abnf');
  assert.equal(rr.rules.length, 3);
  const r = rules(src);
  assert.equal(r.scheme, 'ALPHA , { ALPHA | DIGIT | "+" } | "x"');
  assert.equal(r.hex, 'HEXDIG+ | "%x41-46"');
  const hex = rr.rules[1].expr.items[0];
  assert.equal(hex.label, '2–4×');
});

test('railroad: parses PEG', () => {
  const src = `railroad calc {
  notation: PEG
  Expr <- Term (("+" / "-") Term)* ;  # sums
  Ident <- !Keyword [a-z]+ &.
}
`;
  const d = parse(src);
  assert.deepEqual(d.diagnostics, []);
  const rr = d.panels[0].data as any;
  assert.equal(rr.notation, 'peg');
  assert.deepEqual(
    rr.rules.map((r: any) => r.name),
    ['Expr', 'Ident'],
  );
  const ident = rr.rules[1].expr;
  assert.equal(ident.k, 'seq');
  assert.deepEqual(
    ident.items.map((x: any) => x.label ?? x.k),
    ['not followed by', 'many', 'followed by'],
  );
});

test('railroad: renders end to end', () => {
  const r = render(EBNF);
  assert.deepEqual(r.diagnostics, []);
  assert.match(r.svg, /^<svg/);
  for (const s of ['value', 'member', 'true']) {
    assert.match(r.svg, new RegExp(s));
  }
  // nonterminals link to their rule
  assert.match(r.svg, /<a href="#[^"]*member"/);
});

test('railroad: options', () => {
  const plain = render(EBNF).svg;
  const tinted = render(EBNF.replace('"JSON" {', '"JSON" {\n  terminal: blue\n  nonterminal: #ffeecc'));
  assert.deepEqual(tinted.diagnostics, []);
  assert.notEqual(tinted.svg, plain);
  const bad = parse(EBNF.replace('"JSON" {', '"JSON" {\n  notation: yacc'));
  assert.ok(bad.diagnostics.length > 0);
});

test('railroad: long rules wrap into rows', () => {
  const long = `railroad g {\n  wrap: 300\n  r = ${Array.from({ length: 14 }, (_, k) => `"word${k}"`).join(' , ')} ;\n}\n`;
  assert.deepEqual(errors(long), []);
  const tall = render(long).svg.match(/ width="([\d.]+)" height="([\d.]+)"/)!;
  const wide = render(long.replace('wrap: 300', 'wrap: 0')).svg.match(/ width="([\d.]+)" height="([\d.]+)"/)!;
  assert.ok(Number(tall[1]) < Number(wide[1]));
  assert.ok(Number(tall[2]) > Number(wide[2]));
});

test('railroad: a panel width sets the row width, so resizing reflows', () => {
  const long = `railroad g {\n  wrap: 0\n  width: 400\n  r = ${Array.from({ length: 14 }, (_, k) => `"word${k}"`).join(' , ')} ;\n}\n`;
  const size = (src: string) =>
    render(src)
      .svg.match(/ width="([\d.]+)" height="([\d.]+)"/)!
      .slice(1)
      .map(Number);
  // `wrap: 0` still never breaks
  const [w0, h0] = size(long);
  const [w1, h1] = size(long.replace('  wrap: 0\n', ''));
  const [w2, h2] = size(long.replace('wrap: 0\n  width: 400', 'width: 700'));
  assert.ok(w1 < w0 && h1 > h0);
  assert.ok(w2 > w1 && h2 < h1);
});

test('railroad: format breaks long EBNF rules and leaves the rest', () => {
  const src = `railroad sql {
      select = "SELECT" , [ "DISTINCT" ] , columns , "FROM" , table , [ "WHERE" , condition ] , [ "ORDER" , "BY" , column ] ; columns = "*" | column , { "," , column } ;

      value = object | array | string | number | "true" | "false" | "null" | special_one | special_two ;
}
`;
  const out = `railroad sql {
  select = "SELECT" , [ "DISTINCT" ] , columns , "FROM" , table ,
    [ "WHERE" , condition ] , [ "ORDER" , "BY" , column ] ;
  columns = "*" | column , { "," , column } ;

  value = object | array | string | number | "true" | "false" | "null"
    | special_one | special_two ;
}
`;
  assert.equal(format(src), out);
  assert.equal(format(out), out);
  assert.deepEqual(rules(out), rules(src));
  // sequences in alternatives get a line each
  const alts = `railroad g {\n  r = "aaaaaaaaaa" , b , c , d | "eeeeeeeeeee" , f , g , h | "iiiiiiiiiii" , j , k , l ;\n}\n`;
  assert.equal(
    format(alts),
    'railroad g {\n  r = "aaaaaaaaaa" , b , c , d\n    | "eeeeeeeeeee" , f , g , h\n    | "iiiiiiiiiii" , j , k , l ;\n}\n',
  );
  // comments, ABNF and PEG keep their lines
  for (const body of [
    'railroad g {\n  a = b ; (* c *) d = e ; f = g ;\n}\n',
    'railroad g {\n  notation: abnf\n  a = b ; x\n}\n',
  ]) {
    assert.equal(format(body), body);
  }
});

test('railroad: rules move up and down, and go', () => {
  const src = 'railroad g {\n  a = "x" ;\n\n  b = a ,\n    a ;\n  c = b ;\n}\n';
  const r = editPart(src, 'g', { op: 'up', id: 'b' }, parse(src));
  assert.equal(r.source, 'railroad g {\n  b = a ,\n    a ;\n\n  a = "x" ;\n  c = b ;\n}\n');
  assert.equal(r.id, 'b');
  assert.equal(editPart(src, 'g', { op: 'down', id: 'c' }, parse(src)).source, src);
  assert.equal(
    editPart(src, 'g', { op: 'remove', id: 'a' }, parse(src)).source,
    'railroad g {\n\n  b = a ,\n    a ;\n  c = b ;\n}\n',
  );
  // rules sharing a line stay put
  const one = 'railroad g {\n  a = "x" ; b = a ;\n}\n';
  assert.equal(editPart(one, 'g', { op: 'up', id: 'b' }, parse(one)).source, one);
});

test('railroad: edge cases', () => {
  assert.deepEqual(errors('railroad g {\n}\n'), []);
  assert.deepEqual(parse('railroad g {\n}\n').diagnostics, []);
  // an undefined nonterminal is a plain box, not an error
  assert.deepEqual(errors('railroad g {\n  a = b ;\n}\n'), []);
  assert.doesNotMatch(render('railroad g {\n  a = b ;\n}\n').svg, /<a href/);
  // rules may span lines; a rule ends where the next starts
  const multi = data('railroad g {\n  a = "x"\n    | "y"\n  b = a ;\n}\n');
  assert.deepEqual(
    multi.rules.map((r: any) => r.name),
    ['a', 'b'],
  );
  // a stray token warns and the rest still parses
  const stray = parse('railroad g {\n  a = "x" ) "y" ;\n}\n');
  assert.ok(stray.diagnostics.some((d) => d.severity === 'warning'));
  assert.equal((stray.panels[0].data as any).rules.length, 1);
  assert.deepEqual(errors('railroad g {\n  a = "x" ) "y" ;\n}\n'), []);
  // unterminated groups and strings never throw
  for (const s of ['a = ( "x" ;', 'a = "open', 'a = [ { b', '= x ;', 'a = ;', 'a = | ;']) {
    assert.doesNotThrow(() => render(`railroad g {\n  ${s}\n}\n`));
  }
  // a rule defined twice warns
  assert.ok(parse('railroad g {\n  a = "x" ;\n  a = "y" ;\n}\n').diagnostics.length > 0);
});

const converted = (mmd: string) => {
  const r = fromMermaid(mmd);
  assert.deepEqual(errors(r.source), []);
  return r;
};

test('railroad: converts Mermaid EBNF', () => {
  const { source, warnings } = converted(`railroad-ebnf-beta
  title "JSON Grammar"
  accTitle: JSON
  value = object | array ;
  array = "[" [ value ( "," value )* ] "]" ;
  object = "{" { member
}
  "}" ;
`);
  assert.equal(warnings.length, 1); // accTitle
  assert.match(source, /^railroad json-grammar "JSON Grammar" \{\n {2}value = object \| array ;\n/);
  assert.doesNotMatch(source, /notation/);
  assert.match(source, /\{ member }\n/);
  assert.deepEqual(
    data(source).rules.map((r: any) => r.name),
    ['value', 'array', 'object'],
  );
});

test('railroad: converts Mermaid ABNF and PEG', () => {
  const abnf = converted(`railroad-abnf-beta
  title Email
  local-part = 1*( ALPHA / DIGIT / "." / "-" ) ;
  domain = label *( "." label ) ;
`);
  assert.deepEqual(abnf.warnings, []);
  assert.match(abnf.source, /^railroad email "Email" \{\n {2}notation: abnf\n\n/);
  assert.equal(data(abnf.source).rules.length, 2);
  const peg = converted(`railroad-peg-beta
  Factor <- Number / "(" Expression ")" ;
  Identifier <- !Keyword Letter Letter* ; # names
`);
  assert.deepEqual(peg.warnings, []);
  assert.match(peg.source, /^railroad grammar \{\n {2}notation: peg\n\n/);
  assert.equal(data(peg.source).rules.length, 2);
});

test('railroad: converts Mermaid constructor calls to EBNF', () => {
  const { source, warnings } = converted(`railroad-beta
  title Expression Grammar
  expression = sequence(
    nonterminal("term"),
    zeroOrMore(sequence(choice(terminal("+"), terminal("-")), nonterminal("term")))
  ) ;
  digit = choice(terminal("0"), terminal(";"), special("other digit"), optional(nonterminal("x"))) ;
  more = oneOrMore(terminal("a")) ;
  broken = frobnicate(terminal("a")) ;
`);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0].message, /frobnicate/);
  assert.match(source, /^railroad expression-grammar "Expression Grammar" \{/);
  assert.match(source, /\n {2}expression = term , \{ \( "\+" \| "-" \) , term \} ;\n/);
  assert.match(source, /\n {2}digit = "0" \| ";" \| \? other digit \? \| \[ x \] ;\n/);
  assert.match(source, /\n {2}more = "a"\+ ;\n/);
  assert.equal(data(source).rules.length, 3);
});

test('railroad: text form writes each rule as EBNF', () => {
  const src = 'railroad g {\n  list = "[" , [ item , { "," , item } ] , "]" ;\n  item = "a" | "b"+ ;\n}\n';
  const lines = renderText(src).text.split('\n').filter(Boolean);
  assert.deepEqual(lines, ['list ::= "[" , [ item , { "," , item } ] , "]" ;', 'item ::= "a" | "b"+ ;']);
  assert.match(renderText(src, { ascii: true }).text, /^[\x20-\x7e\n]*$/);
});
