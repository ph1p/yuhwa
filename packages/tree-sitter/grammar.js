/**
 * A minimal, highlighting-only grammar for yuhwa.
 *
 * yuhwa is line based and its keywords are only keywords in some positions
 * (`chart` starts a panel, but `chart -> db` is an edge from a node named
 * chart). So the grammar does not try to understand statements. It splits
 * the file into lines of tokens, with `[ ... ]` prop lists and the `: label`
 * tail of a line as the only structure. The queries in the Zed extension
 * decide what a word means from where it stands in its line.
 *
 * Comments come from the external scanner in src/scanner.c: `//` starts one
 * only at the start of a line or after whitespace, as in the yuhwa lexer,
 * so `a//b` and `https://x` stay text.
 */

const IDENT = /[\p{L}_][\p{L}\p{N}_]*(-[\p{L}\p{N}_]+)*/;
const VAR = /[A-Za-z_][A-Za-z0-9_]*/;

export default grammar({
  name: 'yuhwa',

  externals: ($) => [$.comment],

  extras: ($) => [/[ \t\r]/, $.comment],

  word: ($) => $.identifier,

  rules: {
    source_file: ($) => seq(optional($.line), repeat(seq('\n', optional($.line)))),

    line: ($) => choice(seq(repeat1($._token), optional($.label)), $.label),

    // everything after the first `:` outside a prop list: an edge or node label,
    // a setting's value or a panel row's value
    label: ($) => seq(':', repeat(choice($._token, ':'))),

    // `[[green: pass]]` inline markup nests a list in a list
    props: ($) => seq('[', repeat(choice($.property, $._token, ';')), ']'),

    property: ($) => seq(field('name', $.identifier), ':'),

    _token: ($) => choice($._value, $.props, $.arrow, '{', '}', '(', ')', ',', $.punctuation),

    _value: ($) =>
      choice(
        $.identifier,
        $.string,
        $.number,
        $.color,
        $.variable,
        $.escape,
        $.class_name,
        $.url,
        $.divider,
        $._markup,
        $.span_style,
      ),

    // **bold**, *muted*, ~~strike~~, `code` in labels and card rows
    _markup: ($) => choice($.strong, $.emphasis, $.strike, $.code),
    strong: () => /\*\*[^*\n]+\*\*/,
    emphasis: () => /\*[^*\s][^*\n]*\*/,
    strike: () => /~~[^~\n]+~~/,
    code: () => /`[^`\n]+`/,

    // the head of a style span `{size: 18, red | text}`, up to its `|`
    span_style: () => /\{[\w ,:#.()%-]+\|/,

    // `---` between card rows
    divider: () => /-{3,}/,

    identifier: () => IDENT,

    class_name: () => token(seq('.', IDENT)),

    // names as the yuhwa parser reads them: ASCII, no hyphen, so `$brand-color` is `$brand` then text
    variable: () => token(choice(seq('$', VAR), seq('${', VAR, '}'))),

    // `$$` writes a literal `$`
    escape: () => '$$',

    string: () => token(choice(/"([^"\\\n]|\\.)*"?/, /'([^'\\\n]|\\.)*'?/)),

    // one token, so `link: https://x` is not read as a `https:` property
    url: () => /[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\s,\]]*/,

    number: () => /-?\d+(\.\d+)?(%|px|ms|[smhdw])?/,

    color: () => /#[0-9a-fA-F]{3,8}/,

    // as the yuhwa lexer reads them: `->`, `<->`, `--`, `<-`, `..>`, `==`, `=` …
    arrow: () => /<?(--|-|\.\.|==|=)>?/,

    // any other character, so stray input never breaks the line
    punctuation: () => token(prec(-1, /[^\s]/)),
  },
});
