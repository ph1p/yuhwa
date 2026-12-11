; The grammar only knows lines of tokens. A word's meaning comes from where it
; stands: the first word of a line can be a keyword, `word:` at the start of a
; line is a setting or a panel row.

(comment) @comment
(string) @string
(number) @number
(color) @constant
(url) @link_uri
(variable) @variable
(escape) @string.escape
(class_name) @type
(arrow) @operator
(divider) @punctuation.special
(strong) @emphasis.strong
(emphasis) @comment
(strike) @comment
(code) @string.special
(span_style) @attribute

; [color: red, dashed]
(property name: (identifier) @property)
(props (identifier) @constant)

; a -> b: label text
(label (identifier) @string)

; $size = 5 defines a variable, the = is not an edge
((line . (variable) . (arrow) @punctuation.delimiter)
  (#eq? @punctuation.delimiter "="))

; title: Shop, revenue: 23
(line . (identifier) @property . (label))

; group api { / chart traffic "Traffic" { / sequence { / import "./kit.yu"
((line . (identifier) @keyword . [(identifier) (string) (props) "{"])
  (#any-of? @keyword
    "group" "def" "theme" "import" "export" "layout"
    "sequence" "timeline" "chart" "git" "mindmap" "gantt" "kanban" "storymap" "quadrant" "files"
    "packet" "treemap" "sankey" "venn" "ishikawa" "railroad" "wardley" "cynefin" "timing" "journey" "tree" "orgchart" "calendar" "canvas"))

((line . (identifier) @keyword .)
  (#eq? @keyword "layout"))

; export group api { / export theme brand / export def card(title) {
((line . (identifier) @_export . (identifier) @keyword)
  (#eq? @_export "export")
  (#any-of? @keyword "group" "theme" "def"))

; group api / theme brand / def card, each also after `export`
((line . ((identifier) @_export)? . (identifier) @_kw . (identifier) @type)
  (#eq? @_export "export")
  (#any-of? @_kw "group" "theme"))

; .primary extends .svc
((line . ((identifier) @_export)? . (class_name) . (identifier) @keyword)
  (#eq? @_export "export")
  (#eq? @keyword "extends"))

; theme night extends midnight
((line . ((identifier) @_export)? . (identifier) @_kw . (identifier) . (identifier) @keyword . (identifier) @type)
  (#eq? @_export "export")
  (#eq? @_kw "theme")
  (#eq? @keyword "extends"))

; color brand: #f97316, a color of its own in a theme body
((line . (identifier) @keyword . (identifier) @type . (label))
  (#eq? @keyword "color"))

((line . ((identifier) @_export)? . (identifier) @_kw . (identifier) @function)
  (#eq? @_export "export")
  (#eq? @_kw "def"))

; import { brand } from "./kit.yu"
((line . (identifier) @_import (identifier) @keyword)
  (#eq? @_import "import")
  (#any-of? @keyword "from" "as"))

["[" "]" "{" "}" "(" ")"] @punctuation.bracket
["," ";" ":"] @punctuation.delimiter

; left || right in a card row, a | b in a legend or footer
((punctuation) @punctuation.special (#eq? @punctuation.special "|"))
