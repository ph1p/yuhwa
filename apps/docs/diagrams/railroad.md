# Railroad

A railroad (syntax) diagram draws a grammar rule as a track: follow any path
from the left mark to the right one and you spell a valid sentence. Terminals
are pills, references to other rules are boxes, and each rule gets its own
diagram, stacked in order.

```yuhwa
railroad json "JSON" {
  value = object | array | string | number | "true" | "false" | "null" ;
  object = "{" , [ member , { "," , member } ] , "}" ;
  member = string , ":" , value ;
  array = "[" , [ value , { "," , value } ] , "]" ;
}
```

Write one rule per statement, `name = definition ;`. A rule may span lines; it
ends at `;` or where the next rule starts. A box whose rule is in the panel
links to it.

The body reads EBNF by default, both the ISO 14977 and the W3C style:

| syntax              | meaning                                         |
| ------------------- | ----------------------------------------------- |
| `"if"` or `'if'`    | a terminal, drawn as a pill                     |
| `expr`              | another rule, drawn as a box                    |
| `a , b` or `a b`    | `a` then `b`                                    |
| <code>a \| b</code> | `a` or `b`                                      |
| `[ a ]` or `a?`     | `a` is optional                                 |
| `{ a }` or `a*`     | `a` zero or more times                          |
| `a+` or `{ a }-`    | `a` one or more times                           |
| `3 * a`             | `a` three times                                 |
| `( a b )`           | a group                                         |
| `a - b`             | `a` except `b`                                  |
| `? text ?`          | a special sequence, drawn dashed                |
| `(* *)`, `/* */`    | comments                                        |
| `=`, `::=`, `:=`    | all define a rule; a trailing `.` also ends one |

Keep a lone `}` off a line of its own: that closes the panel. Write
`{ a }` on one line, or put the `}` next to what follows it.

| header prop          | result                                                    |
| -------------------- | --------------------------------------------------------- |
| `notation: ebnf`     | read the body as EBNF (default)                           |
| `notation: abnf`     | read it as ABNF, RFC 5234                                 |
| `notation: peg`      | read it as a parsing expression grammar                   |
| `terminal: blue`     | colour of the terminal pills                              |
| `nonterminal: amber` | colour of the rule boxes                                  |
| `wrap: 600`          | break a rule wider than 600 px into rows; `0` never       |
| `width: 640`         | frame width; rows fit inside it, in place of `wrap`       |
| `font-size: 16`      | text size ([panel style](../guide/panels.md#panel-style)) |

## ABNF

`notation: abnf` reads the notation of internet standards. `/` separates
alternatives, a prefix repeats: `*a` zero or more, `1*a` one or more, `2*4a`
two to four times, `3a` exactly three. `%x41-5A` and `%d65` are terminals,
`=/` adds alternatives to a rule, and `;` starts a comment unless it ends the
line.

```yuhwa
railroad uri "URI" {
  notation: abnf

  URI = scheme ":" hier-part [ "?" query ] [ "#" fragment ]
  scheme = ALPHA *( ALPHA / DIGIT / "+" / "-" / "." ) ; RFC 3986
  dec-octet = DIGIT / %x31-39 DIGIT / "1" 2DIGIT / "25" %x30-35
  h16 = 1*4HEXDIG
}
```

## PEG

`notation: peg` reads `Name <- definition`. `/` is the ordered choice, `&a`
and `!a` look ahead without consuming, `.` is any character, `[a-z]` a
character class, and `#` starts a comment.

```yuhwa
railroad calc "Calculator" {
  notation: peg
  terminal: #3b82f6

  Expr <- Term (("+" / "-") Term)*
  Term <- Factor (("*" / "/") Factor)*
  Factor <- Number / "(" Expr ")"
  Number <- [0-9]+ ("." [0-9]+)?
  Ident <- !Keyword [a-z] [a-z0-9]*  # not a keyword
}
```

## Examples

### A long rule

Rules wider than `wrap` break into rows; the track returns along the left.
A rule may span several lines: it ends at its `;`.

```yuhwa
railroad select "SELECT" {
  wrap: 520

  select = "SELECT" , [ "DISTINCT" ] , columns , "FROM" , table ,
    [ "WHERE" , condition ] ,
    [ "ORDER" , "BY" , column , [ "ASC" | "DESC" ] ] ,
    [ "LIMIT" , number ] ;
  columns = "*" | column , { "," , column } ;
}
```

## Formatting and the editor

The formatter (`yuhwa lint --fix`, format on save in the editors) lays out an
EBNF body: one rule per line, and a rule wider than the line broken at its
top-level `,` and `|`, alternatives that hold a sequence on a line each. A rule you wrapped
yourself stays as it is while its lines fit. ABNF and PEG bodies, where a line
break ends a rule, and bodies with comments are left alone.

In the visual editor, resizing the panel sets its `width`, and the rows
reflow to fit it. The panel's parts list moves rules up and down, or removes
them.

## From Mermaid

`yuhwa convert` reads all four Mermaid railroad keywords.
`railroad-ebnf-beta`, `railroad-abnf-beta` and `railroad-peg-beta` keep their
rules as written and set `notation`. The constructor calls of `railroad-beta`
(`sequence(…)`, `choice(…)`, `terminal("…")`, …) become EBNF. A `title`
becomes the panel title; `accTitle`, `accDescr` and styling are skipped with a
warning.

```text
railroad-beta
  title Expression Grammar
  expression = sequence(
    nonterminal("term"),
    zeroOrMore(sequence(choice(terminal("+"), terminal("-")), nonterminal("term")))
  ) ;
```

becomes

```text
railroad expression-grammar "Expression Grammar" {
  expression = term , { ( "+" | "-" ) , term } ;
}
```
