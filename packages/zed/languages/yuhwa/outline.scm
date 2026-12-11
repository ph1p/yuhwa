;; The outline panel and breadcrumbs: groups, themes, defs, panels and the
;; layout block. The grammar has lines, not blocks, so the outline is flat.

; group api { / theme brand / def card(title) { / chart traffic "Traffic" {
((line . (identifier) @context . [(identifier) (string)] @name) @item
  (#any-of? @context
    "group" "theme" "def"
    "sequence" "timeline" "chart" "git" "mindmap" "gantt" "kanban" "storymap" "quadrant" "files"))

; export group api { / export theme brand / export def card(title) {
((line . (identifier) @context @_export . (identifier) @context @_kw . (identifier) @name) @item
  (#eq? @_export "export")
  (#any-of? @_kw "group" "theme" "def"))

; sequence { / layout {
((line . (identifier) @name . "{") @item
  (#any-of? @name
    "layout"
    "sequence" "timeline" "chart" "git" "mindmap" "gantt" "kanban" "storymap" "quadrant" "files"))
