# From Mermaid or JSON

The renderer detects yuhwa, Mermaid and JSON from the input. Use
`yuhwa convert` to save supported Mermaid or JSON diagrams as editable yuhwa
source.

## Mermaid

Paste a supported Mermaid diagram directly into the renderer. yuhwa converts
the source before drawing it. Flowcharts become a graph, and other supported
types become a [panel](./panels) or nodes and groups.

```yuhwa
flowchart LR
  A[Start] --> B{Valid?}
  B -->|yes| C((Done))
  B -.->|no| D[(Error log)]
  subgraph svc [Service]
    C
  end
```

Convert one to yuhwa source to restyle it:

```sh
yuhwa convert flow.mmd -o flow.yu
```

### What converts

| Mermaid                                                                | yuhwa                                                                                                                                                                                                                  |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `graph`, `flowchart`                                                   | nodes, edges and groups                                                                                                                                                                                                |
| `stateDiagram`, `stateDiagram-v2`                                      | nodes and groups. `[*]`, fork, join and choice states get small classes such as `.state-start`. Composite states become groups                                                                                         |
| `classDiagram`                                                         | card nodes (attributes, `---`, methods). Inheritance, composition and dependency become edges with `head`/`tail` markers. Cardinalities become the edge caption. Namespaces become groups                              |
| `erDiagram`                                                            | an entity block becomes a node with a `type \| name \| keys \| comment` table. A relationship becomes an edge with the cardinality as caption                                                                          |
| `sequenceDiagram`                                                      | `sequence` panel                                                                                                                                                                                                       |
| `timeline`                                                             | `timeline` panel                                                                                                                                                                                                       |
| `gitGraph`                                                             | `git` panel                                                                                                                                                                                                            |
| `pie`                                                                  | `chart` panel, `type: pie`                                                                                                                                                                                             |
| `xychart-beta`                                                         | `chart` panel, bar or line                                                                                                                                                                                             |
| `journey`                                                              | `journey` panel: sections, scored tasks and actors                                                                                                                                                                     |
| `mindmap`                                                              | `mindmap` panel                                                                                                                                                                                                        |
| `gantt`                                                                | `gantt` panel                                                                                                                                                                                                          |
| `quadrantChart`                                                        | `quadrant` panel                                                                                                                                                                                                       |
| `kanban`                                                               | `kanban` panel                                                                                                                                                                                                         |
| `packet`, `packet-beta`                                                | `packet` panel: rows of bit fields                                                                                                                                                                                     |
| `treemap`, `treemap-beta`                                              | `treemap` panel: nested rectangles sized by value                                                                                                                                                                      |
| `sankey`, `sankey-beta`                                                | `sankey` panel: weighted flows between nodes                                                                                                                                                                           |
| `venn-beta`                                                            | `venn` panel: overlapping sets                                                                                                                                                                                         |
| `ishikawa`, `ishikawa-beta`                                            | `ishikawa` (fishbone) panel: causes on the bones of an effect                                                                                                                                                          |
| `railroad-beta` and its `-ebnf`, `-abnf`, `-peg` forms                 | `railroad` panel: grammar rules as syntax diagrams                                                                                                                                                                     |
| `wardley-beta`                                                         | `wardley` panel: components on an evolution and visibility map                                                                                                                                                         |
| `cynefin-beta`                                                         | `cynefin` panel: items in the five domains                                                                                                                                                                             |
| `radar-beta`                                                           | a radar chart: axes and one polygon per series                                                                                                                                                                         |
| `treeView-beta`                                                        | `files` panel                                                                                                                                                                                                          |
| `swimlane-beta`                                                        | nodes and edges, one group per lane                                                                                                                                                                                    |
| `eventmodeling`                                                        | nodes in lanes along a timeline: commands, events, views                                                                                                                                                               |
| `architecture-beta`                                                    | nodes with an icon emoji, groups for `group`. Edge sides (`a:R -- L:b`) place the nodes next to each other and set `exit` and `enter`. Junctions become small dots                                                     |
| `block`, `block-beta`                                                  | nodes and groups pinned on Mermaid's grid in a `layout { }` block. `columns`, `:n` spans and `space` keep their places                                                                                                 |
| `C4Context`, `C4Container`, `C4Component`, `C4Dynamic`, `C4Deployment` | nodes in the C4 colours, people with the `person` shape. Boundaries and deployment nodes become dashed groups. `Rel` becomes an edge with the technology as caption. Dynamic diagrams number their steps               |
| `requirementDiagram`                                                   | cards with the kind (`«Requirement»`) and one line per field. Relationships become edges labelled `«satisfies»`, `«traces»` and so on                                                                                  |
| `usecase-beta`                                                         | actors with the `actor` shape, use cases as ellipses, `systemBoundary` as a group. Include and extend become dashed `«include»` and `«extend»` edges. Notes become note nodes, `json` blocks cards                     |
| `agentflow-beta`                                                       | nodes in the agentflow shapes (task, tool, input, decision, refdoc, action), `flow … end` as nested groups. `--x` gets a bar head, `-.-` is dotted. Connectors become dashed pills. Documentation keys become tooltips |

A `-beta` suffix is optional: `radar` converts like `radar-beta`, and
`railroad-peg` like `railroad-peg-beta`.

The standard `yuhwa` and `yuhwa/browser` builds register the built-in panels
automatically. With the [slim build](../api#slim-build), register the panels you
need with `use()` before rendering.

The node-based types render like any other graph, so classes, groups and
themes apply. A use case diagram:

```yuhwa
usecase-beta
  actor Customer
  systemBoundary shop["Online shop"]
    Browse("Browse catalog")
    Checkout("Check out")
    Pay("Pay")
  end
  Customer --> Browse
  Customer --> Checkout
  Checkout ..> : include Pay
```

Flowchart details:

| Mermaid                                             | yuhwa                                                   |
| --------------------------------------------------- | ------------------------------------------------------- |
| `TD` `TB` `LR` `RL` `BT`                            | `direction`                                             |
| `A[x]` `A(x)`                                       | default shape                                           |
| `A{x}` `A{{x}}` `A[(x)]` `A((x))` `A([x])` `A[/x/]` | diamond, hexagon, cylinder, circle, pill, parallelogram |
| `-->` `---` `-.->` `==>` `<-->`                     | `->` `--` `..>` `=>` `<->`                              |
| `-->\|label\|` and `-- label -->`                   | edge label                                              |
| `subgraph id [Title] … end`                         | `group`                                                 |
| `classDef`, `class`, `:::name`, `style`             | classes and props                                       |

Mermaid `style` and `classDef` colours pass through: `fill` and `stroke` keep
their hex or `rgb()` value. Mermaid's `color` is the text colour, so it becomes
`text-color`. yuhwa's own `color` prop sets the palette colour of a node.

### What gives a warning

The converter keeps going and lists what it skipped or changed:

- `click`, `linkStyle`, `accTitle` and `accDescr` are skipped.
- A `direction` inside a subgraph or composite state is skipped.
- Sequence `loop`, `alt`, `opt` and `par` blocks become `--- … ---` dividers.
  `rect` boxes and activations are skipped. Cross ends (`-x`) are drawn as
  normal arrows.
- State concurrency regions (`--`) are drawn as one region. Edges to a
  composite state attach to its start or end state inside.
- Class aggregation (`o--`) is drawn as a diamond, like composition.
- `xychart-beta` y-axis titles and ranges are skipped; the chart scales to the
  data.
- Mindmap icons and classes are skipped. Cloud, bang and hexagon shapes use
  the default look.
- Gantt `excludes`, a `dateFormat` other than `YYYY-MM-DD`, and lengths in
  seconds or minutes are approximated.
- Kanban priority `Very High` becomes `high`, `Very Low` becomes `low`.
- Architecture icons without an emoji equivalent use a generic one. Edges to
  a `{group}` attach to a node inside it. Placement across groups is
  approximate.
- Block arrows (`blockArrow<["label"]>(right)`) are drawn as an arrow sign
  next to their label. Block shapes yuhwa lacks (subroutine, trapezoid,
  asymmetric) use the nearest shape. An edge to a nested block ends on its
  first node.
- C4 `UpdateRelStyle`, `UpdateLayoutConfig`, `UpdateBoundaryStyle`, `Lay_*`
  and tags, sprites and links are skipped. `UpdateElementStyle` keeps its
  colours.
- Requirement fields other than `id`, `text`, `risk`, `verifymethod`, `type`
  and `docRef` are kept as lines. Unknown relationship kinds keep their
  label.
- Use case package tabs, business and hollow actors and actor icons are
  drawn as plain ones. Styles on edges are skipped.
- Agentflow collapsed flows are drawn open with a dashed frame. Per-flow
  `algorithm`, edge `curve` and edge animation are skipped. `description`,
  `model`, `params` and the other documentation keys become a tooltip.
- `radar-beta` becomes a `chart` of type radar. Unknown axes in a keyed curve
  and values that are not numbers are skipped.
- `wardley-beta` trend lines (`A -.- (x, y)`), `size` and `style` are skipped.
  `pipeline X { … }` becomes an indented block.
- `cynefin-beta` self-loops such as `clear --> clear` are skipped.
- `journey` keeps the actors and clamps scores outside 1 to 5 with a warning.
- Front matter `config` is not read, so per-diagram options such as packet
  `bitsPerRow`, sankey `showValues` or cynefin `seed` fall back to yuhwa's
  defaults.

### What gives an error

`zenuml` has no yuhwa equivalent yet. Write it as a `sequenceDiagram`
instead.

### What yuhwa does better

| Mermaid                                                            | yuhwa                                                                                |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| styles repeat on every node, or need `classDef` plus `class` lines | `.svc [#3b82f6]` once, `.primary extends .svc [bold]` to extend                      |
| colours are CSS strings per diagram type                           | one palette everywhere: `[red]`, `[color: teal]`, or a hex, `rgb()` or `hsl()` value |
| no variables                                                       | `$brand: #8b5cf6`, then `color: $brand` anywhere                                     |
| no reuse of node patterns                                          | `def service(id, label) { … }`, then `service(cart, "Cart")`                         |
| one file per diagram                                               | `import`, with `export` lists and `import { a as b }`                                |
| one diagram type per block                                         | a graph and any number of panels (sequence, chart, git, gantt, …) in one file        |
| positions cannot be fixed                                          | drag in the editor; positions land in a `layout { }` block                           |
| a gantt task needs an id and a date format                         | `design "Design": 10d from 2024-01-01`, and the next task follows on its own         |
| kanban metadata is a YAML-like `@{ }` block                        | chips: `- Fix login [owner: ana, priority: high]`                                    |
| a class or ER diagram is its own syntax                            | they are ordinary nodes, so classes, groups and themes apply                         |
| errors stop the render                                             | warnings with line numbers and _did you mean_ hints; the rest still renders          |

## JSON

Programs and tool-calling models can send structured data instead of text. The
object has optional `title`, `direction`, `theme`, `settings`, `classes`,
`groups`, `nodes` and `edges` keys. Any other key on a node, edge or group is a
prop.

```json
{
  "title": "Checkout",
  "direction": "down",
  "classes": { "svc": { "color": "blue" } },
  "groups": [{ "id": "core", "label": "Core", "color": "slate" }],
  "nodes": [
    { "id": "api", "label": "API", "group": "core", "class": "svc", "sub": "Node 22" },
    { "id": "db", "label": "Postgres", "shape": "cylinder" }
  ],
  "edges": [{ "from": "api", "to": ["db", "cache"], "label": "read", "arrow": "-->" }]
}
```

- `groups[].parent` nests a group in another one.
- `edges[].from` and `edges[].to` take an id or a list of ids (fan-out).
- `edges[].arrow` is one of the [arrows](./syntax#arrows). The default is `->`.
- `class` takes a name or a list of names.

`render()` also accepts the object directly. `yuhwa convert diagram.json`
prints the equivalent yuhwa source.

## In the editor

**Import** in the [visual editor](./editor#import) takes Mermaid, JSON or yuhwa:
paste it, pick a file, or drop one on the window. The editor converts it and
opens the result as a new file tab, or replaces the current one. A Markdown
file works too: the first `yuhwa`, `mermaid` or `json` fence is imported.
