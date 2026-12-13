# Combining diagrams

Sequence diagrams, timelines, charts, git histories and the other
[diagram types](../diagrams/) are **panels**: blocks next to the graph that
share its title, theme and footer. Split a diagram over files with `import`.

## Panels

A panel is a block with a kind, an id, an optional title and props. The
[diagram catalog](../diagrams/) lists the keyword, syntax and props of each
kind.

```yuhwa
title: Sign in
subtitle: the flow and the conversation behind it

web "Web" [#3b82f6] -> api "API" [#3b82f6] -> db "Postgres" [cylinder, #f59e0b]

sequence login "Sign in" {
  numbered: true

  actor user "Customer" [#8b5cf6]
  participant web, api, db
  user -> web: open /login
  web -> api: POST /login
  api -> db: find user
  db --> api: row
  note api: compares the **bcrypt** hash
  --- session ---
  api --> web: 200 + cookie
  web -> web: store token
}
```

Graph syntax does not apply inside a panel. The block ends at a line that is
only `}`.

### Arranging

`panels` lines up the graph and panels, graph first. `panel-gap` sets the
space between them (default 48).

| setting          | result                                            |
| ---------------- | ------------------------------------------------- |
| `panels: row`    | side by side (default)                            |
| `panels: column` | stacked                                           |
| `panels: grid`   | a near-square grid                                |
| `panels: wrap`   | graph on top, panels in rows as wide as the graph |

A file may hold only panels, no nodes.

### Connecting panels

An edge may name a panel id. It runs from or to the panel's border:

```yuhwa
api "API" [#3b82f6]
api -> plan: schedules

timeline plan "Plan" {
  2024: beta
  2025: launch
}
chart sales "Sales" {
  type: column

  Q1: 4
  Q2: 7
}

plan -> sales: drives
sales --> api: reports
```

Panels are placed after the graph, so these edges do not move them. Pick
sides with `exit` and `enter`.

### Panel style

Every panel takes these box props next to its own:

| prop                  | result                                                       |
| --------------------- | ------------------------------------------------------------ |
| `color: teal`         | tints the box, the border and the title                      |
| `theme: midnight`     | draws this panel in another theme                            |
| `background: #0f172a` | box fill (`none` for no fill)                                |
| `stroke: orange`      | border color, or `none`                                      |
| `stroke-width: 2`     | border width                                                 |
| `style: dashed`       | `solid`, `dashed` or `dotted`                                |
| `radius: 4`           | corner radius                                                |
| `shadow`              | a drop shadow                                                |
| `frame: true`         | the default box; `false` drops it even when styled           |
| `width: 480`          | the smallest frame width; wider frames stretch their content |
| `height: 300`         | the smallest frame height                                    |
| `edge-color: #64748b` | color of the panel's lines: sequence messages, Gantt arrows  |
| `edge-width: 2`       | width of those lines                                         |
| `text-color: indigo`  | title color                                                  |
| `font-size: 16`       | base font size: the title and all text inside scale with it  |
| `font-weight: 800`    | title weight                                                 |
| `italic`              | italic title                                                 |

```yuhwa
panels: row

chart night "Night shift" {
  theme: midnight
  shadow: true

  api: 42
  jobs: 18
}
chart draft "Draft numbers" {
  background: lightyellow
  stroke: #f97316
  style: dashed
  radius: 4

  api: 30
  jobs: 12
}
```

A panel has no box by default. `frame: true` draws the default box; `color`,
`background`, `stroke`, `shadow` or a panel `theme` draw a styled one;
`frame: false` drops it again.

Parts take a color too: a timeline event (`Q2 [#10b981]: Launch`), a chart item
(`"Search" [teal]: 48`), a sequence participant, message or note, and a git
branch or commit. A color is a name, `#hex`, `rgb()` or `hsl()`. On timeline,
chart, gantt and quadrant lines the bracket may also end the line:
`Q2: Launch [#10b981]`. At the end of free text a bracket counts only when it
is a color, so `Q2: Launch [beta]` keeps its text. The
[visual editor](./editor#styling) lists every part of a selected panel with a
color picker.

## Imports

`import` pulls in another file's classes, nodes, groups, edges and panels.
Settings such as `theme:` stay in their own file unless it exports them, see
[settings across files](#settings-across-files).

```yuhwa no-render
// shared/services.yu
.svc [#3b82f6]
.store [#f59e0b, cylinder]

web "Web" .svc
  sub: Next.js
api "API" .svc
db "Postgres" .store
```

```yuhwa
import "./shared/services.yu"
title: Checkout
direction: right

api [#8b5cf6]   // restyle an imported node
web -> api
api -> db: SQL
```

- The importing file wins: its settings, class props and node props override
  the imported ones.
- Paths are relative to the importing file. Imports nest. A file imported
  twice is merged once; a cycle is an error.
- An imported file's `layout { }` block is ignored; its `rank` lines are kept.
- Errors inside an imported file are reported on the `import` line, with the
  file and line.

Where files come from:

| where                        | how                                                                                |
| ---------------------------- | ---------------------------------------------------------------------------------- |
| CLI, `yuhwa md`              | from disk, relative to the input file                                              |
| VitePress fence (these docs) | from disk at build time                                                            |
| `<yuhwa-diagram src="...">`  | fetched next to the `src` file before rendering ([embedding](./embedding#imports)) |
| visual editor                | from the editor's other file tabs ([editor](./editor#files))                       |
| JavaScript                   | pass `resolve` and `file`, see the [API](../api#render)                            |

### Exports and selective imports

Without any `export` line, everything in a file is importable.

```yuhwa no-render
// shared/styles.yu
.svc [#3b82f6]
.store [#f59e0b, cylinder]
.internal [#f43f5e]           // private: not in the export list

export .svc, .store
```

```yuhwa no-render
// services.yu
export orders, payments          // a list, anywhere in the file
export search "Search" .svc      // or in front of a declaration

group orders "Orders" {
  orders-api "Orders API" .svc
  orders-db .store
}
payments "Payments" .svc
```

A kit file can hold the shared look, variables and components:

```yuhwa no-render
// kit.yu
export $brand: #8b5cf6
export .svc [color: $brand, rounded]
export .store [#f59e0b, cylinder]

export def service(id, label) {
  $id "$label" .svc
  ${id}_db .store
  $id -> ${id}_db
}
```

```yuhwa no-render
// checkout.yu
import "./kit.yu"
title: Checkout
service(cart, "Cart")
service(orders, "Orders")
cart -> orders
```

An importer takes everything exported, or names what it wants:

```yuhwa no-render
import "./shared/styles.yu"                        // .svc and .store
import orders, payments as billing from "./services.yu"
import .svc as .service from "./shared/styles.yu"
```

- Classes keep their dot (`.svc`), variables their `$` (`$brand`). Panels are
  picked by id, components by name.
- A component brings the classes its body names and can call the components
  of its own file.
- Picking a group brings its members. An edge comes along when both ends are
  picked. Classes come along when something picked uses them.
- `as` renames a node, group, panel, class, variable or component. Edges
  follow the new name.
- Naming something not exported is an error that lists the exports. Exporting
  a name the file does not declare is a warning.
- `import` and `export` are top-level only.

### Settings across files

Settings (`theme`, `direction`, `title`, `curve`, ...) belong to the file that
writes them. Importing never takes `title:` or `theme:`. To share a setting,
export it:

```yuhwa no-render
// kit.yu
export theme: midnight
export curve: orthogonal
export .svc [#3b82f6, rounded]
```

```yuhwa no-render
// checkout.yu
import "./kit.yu"          // takes theme: midnight and curve: orthogonal
title: Checkout
api "API" .svc -> db
```

- A plain `import` takes every exported setting. A selective import takes the
  ones it names: `import theme, .svc from "./kit.yu"`. A setting keeps its
  name, so `as` is an error.
- The importing file's own setting always wins (`theme: paper` beats the kit's).
- An exported setting does not close the file: without other `export` lines,
  its nodes and classes stay importable.
- Exported settings do not pass through. If `a.yu` imports the kit, a file
  importing `a.yu` does not get the kit's theme. Import the kit there too.
- For one theme project-wide, put `export theme: ...` in a kit file and import
  it everywhere. A host theme (`--theme`, the `theme` option) still overrides
  all of them.
