; The grammar only knows lines of tokens. A word's meaning comes from where it
; stands: the first word of a line can be a keyword, `word:` at the start of a
; line is a setting or a panel row.

(comment) @comment
(string) @string
(number) @number
(color) @constant
(url) @link_uri
(variable) @variable
(class_name) @type
(arrow) @operator
(divider) @punctuation.special
(strong) @emphasis.strong
(emphasis) @comment
(strike) @comment
(code) @string.special

; [color: red, dashed]
(property name: (identifier) @property)
(props (identifier) @constant)

; a -> b: label text
(label (identifier) @string)

; title: Shop, revenue: 23
(line . (identifier) @property . (label))

; group api { / chart traffic "Traffic" { / import "./kit.yuhwa"
((line . (identifier) @keyword . [(identifier) (string) (props)])
  (#any-of? @keyword
    "group" "def" "theme" "import" "export" "layout"
    "sequence" "timeline" "chart" "git" "mindmap" "gantt" "kanban" "quadrant"
    "table" "legend" "browser" "terminal" "footer"))

((line . (identifier) @keyword .)
  (#eq? @keyword "layout"))

; export theme brand { / export def card(title) {
((line . (identifier) @_export . (identifier) @keyword)
  (#eq? @_export "export")
  (#any-of? @keyword "theme" "def"))

((line . (identifier) @_kw . (identifier) @type)
  (#any-of? @_kw "group" "theme"))

((line . (identifier) @_kw . (identifier) @function)
  (#eq? @_kw "def"))

((line . (identifier) @_export . (identifier) @_kw . (identifier) @type)
  (#eq? @_export "export")
  (#eq? @_kw "theme"))

((line . (identifier) @_export . (identifier) @_kw . (identifier) @function)
  (#eq? @_export "export")
  (#eq? @_kw "def"))

; import { brand } from "./kit.yuhwa"
((line . (identifier) @_import (identifier) @keyword)
  (#eq? @_import "import")
  (#any-of? @keyword "from" "as"))

["[" "]" "{" "}" "(" ")"] @punctuation.bracket
["," ";" ":"] @punctuation.delimiter

; left || right in a card row, a | b in a legend or footer
((punctuation) @punctuation.special (#eq? @punctuation.special "|"))
