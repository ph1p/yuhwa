# From Mermaid or JSON

Every API and CLI command accepts three input formats and detects the format
from the content.

## Mermaid flowcharts

Mermaid `graph` and `flowchart` diagrams render as they are:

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
yuhwa convert flow.mmd -o flow.yuhwa
```

| Mermaid | yuhwa |
| --- | --- |
| `TD` `TB` `LR` `RL` `BT` | `direction` |
| `A[x]` `A(x)` | default shape |
| `A{x}` `A{{x}}` `A[(x)]` `A((x))` `A([x])` `A[/x/]` | diamond, hexagon, cylinder, circle, pill, parallelogram |
| `-->` `---` `-.->` `==>` `<-->` | `->` `--` `..>` `=>` `<->` |
| `-->\|label\|` and `-- label -->` | edge label |
| `subgraph id [Title] … end` | `group` |
| `classDef`, `class`, `:::name`, `style` | classes and props |

`click`, `linkStyle` and per-subgraph directions are skipped with a warning.
Other Mermaid diagram types (sequence, gantt, …) give an error.

### What yuhwa does differently

| Mermaid | yuhwa |
| --- | --- |
| styles repeat on every node, or need `classDef` plus `class` lines | `.svc [tone: blue]` once, `.primary .svc [bold]` to extend |
| no variables | `$brand: violet`, then `tone: $brand` anywhere |
| no reuse of node patterns | `def service(id, label) { … }`, then `service(cart, "Cart")` |
| one file per diagram | `import`, with `export` lists and `import { a as b }` |
| positions cannot be fixed | drag in the editor; positions land in a `layout { }` block |
| a flowchart or a sequence, not both | graph and [panels](./panels) in one file |
| errors stop the render | warnings with line numbers and *did you mean* hints; the rest still renders |

## JSON

Programs and tool-calling models can send structured data instead of text. The
object has optional `title`, `direction`, `theme`, `settings`, `classes`,
`groups`, `nodes` and `edges` keys. Any other key on a node, edge or group is a
prop.

```json
{
  "title": "Checkout",
  "direction": "down",
  "classes": { "svc": { "tone": "blue" } },
  "groups": [{ "id": "core", "label": "Core", "tone": "slate" }],
  "nodes": [
    { "id": "api", "label": "API", "group": "core", "class": "svc", "sub": "Node 22" },
    { "id": "db", "label": "Postgres", "shape": "cylinder" }
  ],
  "edges": [
    { "from": "api", "to": ["db", "cache"], "label": "read", "arrow": "-->" }
  ]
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
