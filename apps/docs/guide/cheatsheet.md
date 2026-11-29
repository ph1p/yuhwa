# Cheatsheet

Everything on one page. The full rules are in [Syntax](./syntax).

```yuhwa
title: Cheatsheet
direction: right

.svc [blue]
.store [amber, cylinder]

user "Customer" [circle, purple]
group core "Core" {
  api "API" .svc [sub: "Node, 3 pods"]
  worker "Worker" .svc
}
db "Postgres" .store

user -> api: HTTPS
api -> db: SQL
api --> worker: job [flow]
worker ..> db: [dashed]
```

## Statements

| write | means |
| --- | --- |
| `title: Checkout` | setting (`direction`, `theme`, `curve`, `legend` ...) |
| `api "API Gateway"` | node with id `api` and a label |
| `api "API" [color: blue, shape: hexagon]` | node with props |
| `api "API" [blue, hexagon]` | same: a bare value names its key |
| `a, b, c` | several nodes |
| `a -> b -> c` | chain |
| `a, b -> c` | fan-in (`a -> c`, `b -> c`) |
| `a -> b: label` | edge label |
| `a -> b: label [dashed]` | edge label and edge props |
| `a -> b: [dashed]` | edge props, no label |
| `.svc [blue]` | define a class |
| `api "API" .svc` | apply a class |
| `group core "Core" { ... }` | group, may nest |
| `$brand: #2563eb` then `[fill: $brand]` | variable |
| `def svc(id, name) { ... }` then `svc(api, "API")` | component |
| `import "./shared.yuhwa"` | pull in another file |
| `# comment` / `// comment` | comment |

## Arrows

| arrow | line | heads |
| --- | --- | --- |
| `->` | solid | end |
| `-->` | dashed | end |
| `..>` | dotted | end |
| `=>` | thick | end |
| `<->`, `<-->`, `<=>` | solid, dashed, thick | both |
| `--`, `-`, `..`, `==` | solid, solid, dotted, thick | none |
| `a <- b` | same as `b -> a` | |

## Props you use most

| prop | on | values |
| --- | --- | --- |
| `color` | node, group, edge | fill, border and text in one: `blue`, `#e11d48`, `rgb(…)`, `tomato` |
| `shape` | node | rounded, box, pill, circle, diamond, hexagon, cylinder, document, note, text ... |
| `sub` | node | second, smaller line |
| `icon` | node | an emoji before the label |
| `link` | node | URL; the node becomes clickable |
| `style` | edge, sequence message | solid, dashed, dotted |
| `edge-color`, `edge-width` | setting, panel | default ink and width of edges, messages, Gantt arrows |
| `flow` | edge | `true` animates the edge |
| `curve` | edge, setting | smooth, orthogonal, straight |
| `exit`, `enter` | edge | top, right, bottom, left, auto |
| `constraint` | edge | `false`: the edge does not affect layout |

`yuhwa guide` lists every prop and every allowed value. Tones: slate, gray,
red, orange, amber, lime, green, teal, cyan, blue, indigo, purple, pink.

## Panels

| block | draws |
| --- | --- |
| `sequence id "Title" { ... }` | sequence diagram |
| `timeline id "Title" { ... }` | timeline |
| `chart id "Title" [type: pie] { ... }` | bar, column, line, pie or donut chart |
| `git id "Title" { ... }` | git history |

Panel bodies hold one statement per line.
`panels: row|column|grid|wrap` arranges them next to the graph. See
[Combining diagrams](./panels).

## Common mistakes

| wrong | right | why |
| --- | --- | --- |
| `Web Server -> db` | `web "Web Server" -> db` | a multi-word label needs an id and quotes |
| `a -> b [dashed]` | `a -> b: [dashed]` | props before the colon style node `b` |
| `a -> b "calls"` | `a -> b: calls` | a quoted string after `b` renames `b` |
| `A[Label]` | `A "Label"` | Mermaid syntax |
| `a -->\|yes\| b` | `a --> b: yes` | Mermaid syntax |
| `subgraph x ... end` | `group x "X" { ... }` | Mermaid syntax |
| `%% note` | `# note` | Mermaid syntax |
| `core -> db` (group) | `api -> db` | edges connect nodes, not groups |

Every one of these gets a diagnostic that names the fix. Run
`yuhwa check file.yuhwa` and fix everything it reports.
