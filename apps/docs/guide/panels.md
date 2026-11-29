# Combining diagrams

One file can hold more than a flowchart. Sequence diagrams, timelines,
charts and git histories are **panels**: blocks that sit next to the graph and share its title,
theme and footer. And a diagram can be split over files with `import`.

## Panels

A panel is a block with a kind, an id, an optional title and props:

```yuhwa
title: Sign in
subtitle: the flow and the conversation behind it

web "Web" [blue] -> api "API" [blue] -> db "Postgres" [cylinder, amber]

sequence login "Sign in" [numbered] {
  actor user "Customer" [tone: purple]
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

The body belongs to the panel plugin: graph syntax does not apply inside it.
The block ends at a line that is only `}`.

### Arranging

`panels` sets how the graph and the panels line up. The graph comes first.
`panel-gap` sets the space between them (default 48).

| setting | result |
| --- | --- |
| `panels: row` | side by side (default) |
| `panels: column` | stacked |
| `panels: grid` | a near-square grid |

A file without nodes is fine. It is then just its panels:

```yuhwa
panels: grid

chart traffic "Traffic by region" [type: donut, unit: %] {
  EU: 46
  US: 31
  APAC: 23
}
chart latency "Latency p95" [unit: ms] {
  checkout: 120
  search [green]: 48
  login: 80
}
chart deploys "Deploys" [type: column] {
  Mon: 4
  Tue: 7
  Wed: 3
  Thu: 9
  Fri: 2
}
chart users "Users" [type: line] {
  Jan: 120
  Feb: 180
  Mar: 160
  Apr: 260
}
```

Every panel takes `tone` to colour its box and `frame: false` to drop it.

## Sequence

```yuhwa no-render
sequence id "Title" [numbered] {
  participant api "API" [tone: blue]   // declare to set label, tone or order
  actor user "Customer"                // rounded, for people
  participant web, db                  // order only
  user -> web: message                 // solid
  web --> user: reply                  // dashed
  web ..> db: async                    // dotted
  web => api: important                // thick
  api -> api: self call
  note api: text over one participant
  note web, db: text across several
  --- section ---
}
```

Participants appear in order of first use unless declared. `numbered` puts a
number in front of every message. Message text takes the inline markup:
`**bold**`, `*muted*`, `` `code` ``.

## Timeline

```yuhwa
theme: midnight
panels: column

timeline roadmap "Roadmap" {
  2025 Q1: Private beta
    - 40 design partners
  2025 Q2 [green]: **Launch**
    - public docs
    - pricing
  2025 Q4 [amber]: EU region
}
timeline day "Release day" [direction: down] {
  09:00: freeze
  12:30 [red]: deploy
    - canary 5%
  15:00 [green]: done
}
```

Each event is `when [tone]: title`, with `- detail` lines below. The colon
needs a space after it, so times like `12:30` work. `direction: down` runs
top to bottom (`vertical` is the old spelling).

## Chart

Each line is `label [tone]: number`.

| prop | values |
| --- | --- |
| `type` | `bar` (default), `column`, `line`, `pie`, `donut` |
| `unit` | appended to every value, e.g. `ms` or `%` |

Bars, columns and lines use the theme accent unless a line sets a tone. Pie and
donut slices cycle through the tones. For small charts inside a node, use the
[card rows](./syntax#cards) `bars`, `spark` and `progress` instead.

## Git

A branch history, drawn the way people sketch it on a whiteboard: one lane
per branch, tags above the commits, merges as filled dots.

```yuhwa
git flow "Release flow" {
  commit "init" [tag: v0.1.0]
  branch feature/login
  commit "login form"
  commit "oauth"
  checkout main
  commit "fix typo"
  branch fix/cache [amber]
  commit "cache headers"
  checkout main
  merge fix/cache [tag: v0.1.1]
  merge feature/login [tag: v0.2.0]
}
```

| line | meaning |
| --- | --- |
| `commit ["message"] [props]` | a commit on the current branch |
| `branch name [from X] [props]` | create a branch and switch to it; `X` is a branch, a commit id or a tag (default: the current commit) |
| `checkout -b name` / `switch -c name` | the same as `branch name` |
| `checkout name` / `switch name` | switch to an existing branch |
| `merge name ["message"] [props]` | a merge commit with two parents; the message defaults to `Merge name` |
| `cherry-pick X ["message"] [props]` | copy commit `X` (id, tag or branch head) onto the current branch |
| `tag v1` | tag the current commit |

Commit and merge props:

| prop | result |
| --- | --- |
| `tag: v1` | a tag pill above the commit |
| `id: a1b2c3` | names the commit for `from` and `cherry-pick`; shown with `direction: down` |
| `type: highlight` / `[highlight]` | a filled square, for the commit that matters |
| `type: reverse` / `[reverse]` | a crossed circle, for a revert |
| a tone, like `[red]` | colour of this commit |

Branch props: a tone, `label: "1.x"` (shown instead of the name) and
`order: 2` (moves the lane; lanes otherwise follow creation order).

A cherry-picked commit is drawn as a dashed circle, with a dashed line back to
the original. Picking a commit onto the branch it is already on gives a
warning, as does a commit id used twice. History starts on `main`.

```yuhwa
git hotfix "Hotfix on a release branch" {
  commit "v1.0" [tag: v1.0]
  commit "new api"
  checkout -b feature/search
  commit "search ui"
  checkout main
  commit "fix auth" [id: fix, highlight, tag: v1.1]
  merge feature/search [tag: v1.2]
  branch release/1.0 from v1.0 [label: "1.0.x", amber]
  cherry-pick fix [tag: v1.0.1]
}
```

| header prop | result |
| --- | --- |
| `main: trunk` | name of the first branch |
| `direction: down` | top to bottom like `git log --graph`, with branch names at their heads (`vertical` is the old spelling) |
| `direction: right` | left to right (default) |

```yuhwa
theme: midnight

git log "git log --graph" [direction: down, main: trunk] {
  commit "initial import" [id: 1a2b3c]
  branch api
  commit "add /orders" [id: 4d5e6f]
  checkout trunk
  commit "ci: cache deps" [id: 7a8b9c]
  checkout api
  commit "validate body" [id: 0d1e2f]
  checkout trunk
  merge api [id: 3a4b5c, tag: v2.0]
}
```

### Adjusting the layout

When a line lands in the wrong place, move it. Select the panel in the
[visual editor](./editor#moving-things) and drag its handles, or write the
offsets into the `layout` block by hand. Each line nudges one part of the
history by a distance along the axis that part moves on, so a nudge keeps
its meaning when you switch `direction`. Positive moves right on the time
axis (down with `direction: down`) and away from `main` across it:

| part | what moves |
| --- | --- |
| `feat` | the lane of branch `feat`, and every lane after it |
| `v1.0`, `fix`, `c3` | one commit, and every commit after it, along the time axis; named by `id`, else its first tag, else its position (`c1` is the first). A branch name wins: a commit with the same id or tag falls back to its position |
| `c5^1` | the bend into commit `c5` from its parent on another lane (where a branch starts), along the time axis |
| `c5^2` | the bend into merge `c5` from the merged branch |
| `c5^pick` | the dashed cherry-pick line to `c5`, in both directions: two numbers, `DX DY` |

```yuhwa
git flow "Release flow" {
  commit "init" [tag: v0.1.0]
  branch feature/login
  commit "login form"
  checkout main
  commit "fix typo"
  merge feature/login [tag: v0.2.0]
}

layout {
  flow at 0 0
  flow:feature/login 24
  flow:c3 36
  flow:v0.2.0^2 -24
}
```

`flow at X Y` pins the whole panel, like a node. A panel takes no `size`:
its content decides that. Older files may write `flow:c3 offset 36`; the
word `offset` is optional. Delete the lines to go back to the automatic
drawing.

## Imports

`import` pulls another file into this one: its classes, nodes, groups, edges,
and panels. Settings such as `theme:` stay in their own file unless the file
exports them, see [settings across files](#settings-across-files).

```yuhwa no-render
// shared/services.yuhwa
.svc [blue]
.store [amber, cylinder]

web "Web" .svc
  sub: Next.js
api "API" .svc
db "Postgres" .store
```

```yuhwa
import "./shared/services.yuhwa"
title: Checkout
direction: right

api [purple]   // restyle an imported node
web -> api
api -> db: SQL
```

- The importing file wins: its settings, class props and node props override
  the imported ones.
- Paths are relative to the importing file. Imports may import other files.
  A file imported twice is merged once; a cycle is an error.
- An imported file's `layout { }` block is ignored; its `rank` lines are kept.
- Errors inside an imported file are reported on the `import` line, with the
  file and line.

Where the files come from depends on where you render:

| where | how |
| --- | --- |
| CLI, `yuhwa md` | from disk, relative to the input file |
| VitePress fence (these docs) | from disk at build time |
| `<yuhwa-diagram src="...">` | fetched next to the `src` file before rendering ([embedding](./embedding#imports)) |
| visual editor | from the editor's other file tabs ([editor](./editor#files)) |
| JavaScript | pass `resolve` and `file`, see the [API](../api#render) |

### Exports and selective imports

A file can say what it offers with `export`. Without any `export` line,
everything is importable.

```yuhwa no-render
// shared/styles.yuhwa
.svc [blue]
.store [amber, cylinder]
.internal [red]           // private: not in the export list

export .svc, .store
```

```yuhwa no-render
// services.yuhwa
export orders, payments          // a list, anywhere in the file
export search "Search" .svc      // or in front of a declaration

group orders "Orders" {
  orders-api "Orders API" .svc
  orders-db .store
}
payments "Payments" .svc
```

For a large deck, keep one kit file with the shared look and building blocks:

```yuhwa no-render
// kit.yuhwa
export $brand: violet
export .svc [tone: $brand, rounded]
export .store [amber, cylinder]

export def service(id, label) {
  $id "$label" .svc
  ${id}_db .store
  $id -> ${id}_db
}
```

```yuhwa no-render
// checkout.yuhwa
import "./kit.yuhwa"
title: Checkout
service(cart, "Cart")
service(orders, "Orders")
cart -> orders
```

An importer takes everything that is exported, or names what it wants:

```yuhwa no-render
import "./shared/styles.yuhwa"                        // .svc and .store
import { orders, payments as billing } from "./services.yuhwa"
import { .svc as .service } from "./shared/styles.yuhwa"
```

- Classes carry their leading dot: `.svc`. Variables carry their `$`:
  `$brand`. Panels are picked by id, components by name.
- A component brings the classes its body names and can still call the
  components of its own file.
- Picking a group brings its members. An edge comes along when both of its
  ends are picked. Classes come along when something picked uses them.
- `as` renames a node, group, panel, class, variable or component. Edges
  follow the new name.
- Naming something that is not exported is an error that lists the exports.
  `export` of a name the file does not declare gives a warning.
- `import` and `export` are top-level only.

### Settings across files

Settings (`theme`, `direction`, `title`, `curve`, ...) belong to the file
that writes them. Importing a file takes its nodes and classes, never its
`title:` or `theme:`. So every file can have its own theme, and it shows when
that file is rendered on its own.

To share a setting, export it:

```yuhwa no-render
// kit.yuhwa
export theme: midnight
export curve: orthogonal
export .svc [blue, rounded]
```

```yuhwa no-render
// checkout.yuhwa
import "./kit.yuhwa"          // takes theme: midnight and curve: orthogonal
title: Checkout
api "API" .svc -> db
```

```yuhwa no-render
// admin.yuhwa
import "./kit.yuhwa"
theme: paper                   // its own setting wins over the import
```

- A plain `import` takes every exported setting. A selective import takes the
  ones it names: `import { theme, .svc } from "./kit.yuhwa"`. A setting keeps
  its name, so `as` is an error.
- The importing file's own setting always wins.
- An exported setting does not close the file: without other `export` lines,
  its nodes and classes stay importable.
- Exported settings do not pass through. If `admin.yuhwa` imports the kit,
  a file importing `admin.yuhwa` does not get the kit's theme. Import the kit
  there too.
- One global theme for a project: put `export theme: ...` in a kit file and
  import it everywhere. A host theme (`--theme`, the `theme` option) still
  overrides all of them.

### Mixing kinds

Imports and panels combine. Keep the architecture in one file, then build a
release page from it: the graph, the branch history and the numbers.

```yuhwa no-render
// release.yuhwa
import "./shared/services.yuhwa"
title: Release 2.0
panels: grid

web -> api
api -> db: SQL

git branches "Branches" {
  commit "v1" [tag: v1.0]
  branch checkout-v2
  commit "new cart"
  checkout main
  merge checkout-v2 [tag: v2.0]
}

chart errors "Errors after deploy" [type: line] {
  Mon: 12
  Tue: 4
  Wed: 2
}
```
