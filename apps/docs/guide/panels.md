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
  actor user "Customer" [purple]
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

| setting          | result                                            |
| ---------------- | ------------------------------------------------- |
| `panels: row`    | side by side (default)                            |
| `panels: column` | stacked                                           |
| `panels: grid`   | a near-square grid                                |
| `panels: wrap`   | graph on top, panels in rows as wide as the graph |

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

### Panel style

Every panel takes these props for its box, next to its own:

| prop                   | result                                                       |
| ---------------------- | ------------------------------------------------------------ |
| `color: teal`          | tints the box, the border and the title                      |
| `theme: midnight`      | draws this panel in another theme                            |
| `background: #0f172a`  | box fill (`none` for no fill)                                |
| `border: orange`       | border colour, a width (`border: 2`) or `none`               |
| `border-width: 2`      | border width                                                 |
| `border-style: dashed` | `solid`, `dashed` or `dotted`                                |
| `radius: 4`            | corner radius                                                |
| `shadow`               | a drop shadow                                                |
| `frame: false`         | no box at all                                                |
| `edge-color: slate`    | colour of the panel's lines: sequence messages, Gantt arrows |
| `edge-width: 2`        | width of those lines                                         |

```yuhwa
panels: row

chart night "Night shift" [theme: midnight, shadow] {
  api: 42
  jobs: 18
}
chart draft "Draft numbers" [background: lightyellow, border: orange, border-style: dashed, radius: 4] {
  api: 30
  jobs: 12
}
```

Every panel takes `color` to colour its box and `frame: false` to drop it.
Parts take a colour too: a timeline event (`Q2 [green]: Launch`), a chart item
(`"Search" [teal]: 48`), a sequence participant, message or note, and a git
branch or commit (`[pink]`). Any colour may be a palette name, `#hex`, `rgb()`, `hsl()` or a CSS name.
On timeline, chart, gantt and quadrant lines the bracket may also end the
line: `Q2: Launch [green]`, `"Search": 48 [teal]`. A bracket at the end of
free text counts only when it is a colour, so `Q2: Launch [beta]` keeps its
text. The editor keeps a colour where you wrote it. The
[visual editor](./editor#styling) lists every part of a selected panel with a
colour picker.

## Sequence

```yuhwa no-render
sequence id "Title" [numbered] {
  participant api "API" [blue]   // declare to set label, colour or order
  actor user "Customer"                // rounded, for people
  participant web, db                  // order only
  user -> web: message                 // solid
  web --> user: reply                  // dashed
  web ..> db: async                    // dotted
  web => api: important                // thick
  api -> db: write [amber]              // a colour tints one message
  db --> api: rows [width: 2, head: open] // edge props style one message
  api -> api: self call
  note api: text over one participant
  note web, db: text across several
  --- section ---
}
```

Participants appear in order of first use unless declared. `numbered` puts a
number in front of every message. A colour in brackets at the end of a message
or note colours it: `a -> b: retry [red]`, `note api: slow [amber]`, or
`a -> b: [red]` without text. Messages take the edge props `width`,
`style: solid | dashed | dotted` (or `dashed`, `dotted`), `thick` and
`head: arrow | open | none` next to the colour:
`a -> b: audit [red, dotted, head: open]`. Message text takes the inline
markup: `**bold**`, `*muted*`, `` `code` ``.

The header styles the lifelines: `lifeline: <colour>` and
`lifeline-style: dashed | dotted | solid` (`dashed` by default).
`edge-color` and `edge-width` set the ink of every message.

To make room, nudge a part in the `layout` block or drag its handle in the
[visual editor](./editor#moving-things). A participant name widens the gap to
its left; `m3`, `note1` and `d1` (the third message, first note, first
`---` divider) add space above that row:

```yuhwa no-render
layout {
  login:api 40
  login:m3 24
}
```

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

Each event is `when [color]: title`, with `- detail` lines below. The colon
needs a space after it, so times like `12:30` work. `direction: down` runs
top to bottom (`vertical` is the old spelling).

Nudge an event to add space before it: `roadmap:Q2 40` names the event by its
`when` when that is one unique word, else by position (`e3` is the third).

## Chart

Each line is `label [color]: number`.

| prop   | values                                            |
| ------ | ------------------------------------------------- |
| `type` | `bar` (default), `column`, `line`, `pie`, `donut` |
| `unit` | appended to every value, e.g. `ms` or `%`         |

Bars, columns and lines use the theme accent unless a line sets a colour. Pie and
donut slices cycle through the palette. For small charts inside a node, use the
[card rows](./syntax#cards) `bars`, `spark` and `progress` instead.

A chart has one handle, `size`, at its bottom-right corner. `stats:size 80 40`
makes the plot 80 wider and 40 taller.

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

| line                                  | meaning                                                                                               |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `commit ["message"] [props]`          | a commit on the current branch                                                                        |
| `branch name [from X] [props]`        | create a branch and switch to it; `X` is a branch, a commit id or a tag (default: the current commit) |
| `checkout -b name` / `switch -c name` | the same as `branch name`                                                                             |
| `checkout name` / `switch name`       | switch to an existing branch                                                                          |
| `merge name ["message"] [props]`      | a merge commit with two parents; the message defaults to `Merge name`                                 |
| `cherry-pick X ["message"] [props]`   | copy commit `X` (id, tag or branch head) onto the current branch                                      |
| `tag v1`                              | tag the current commit                                                                                |

Commit and merge props:

| prop                              | result                                                                      |
| --------------------------------- | --------------------------------------------------------------------------- |
| `tag: v1`                         | a tag pill above the commit                                                 |
| `id: a1b2c3`                      | names the commit for `from` and `cherry-pick`; shown with `direction: down` |
| `type: highlight` / `[highlight]` | a filled square, for the commit that matters                                |
| `type: reverse` / `[reverse]`     | a crossed circle, for a revert                                              |
| a colour, like `[red]`            | colour of this commit                                                       |

Branch props: a colour, `label: "1.x"` (shown instead of the name) and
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

| header prop        | result                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------- |
| `main: trunk`      | name of the first branch                                                                                |
| `direction: down`  | top to bottom like `git log --graph`, with branch names at their heads (`vertical` is the old spelling) |
| `direction: right` | left to right (default)                                                                                 |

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

| part                | what moves                                                                                                                                                                                                            |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `feat`              | the lane of branch `feat`, and every lane after it                                                                                                                                                                    |
| `v1.0`, `fix`, `c3` | one commit, and every commit after it, along the time axis; named by `id`, else its first tag, else its position (`c1` is the first). A branch name wins: a commit with the same id or tag falls back to its position |
| `c5^1`              | the bend into commit `c5` from its parent on another lane (where a branch starts), along the time axis                                                                                                                |
| `c5^2`              | the bend into merge `c5` from the merged branch                                                                                                                                                                       |
| `c5^pick`           | the dashed cherry-pick line to `c5`, in both directions: two numbers, `DX DY`                                                                                                                                         |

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

## Mind map

```yuhwa
mindmap ideas "Launch plan" [layout: both] {
  **Launch**
    Marketing [pink]
      Blog posts
      Newsletter
    Product
      Beta [#16a34a]
      - Pricing page
    Sales [shape: pill]
}
```

Indentation is the tree: the first line is the root, each deeper line a child
of the last shallower one. `- ` and `* ` bullets are optional, so a Markdown
outline pastes as is. A trailing colour tints a node and its subtree; branches
without one take the next palette colour. `[shape: box | pill | plain | circle]`
changes one node's look.

| header prop              | result                                       |
| ------------------------ | -------------------------------------------- |
| `layout: both`           | branches on both sides of the root (default) |
| `layout: right` / `left` | all branches on one side                     |
| `layout: down`           | an org-chart style tree                      |
| `colors: mono`           | no automatic branch colours                  |

## Gantt

```yuhwa
gantt plan "Q1 plan" [today: 2025-01-20] {
  --- Design ---
  research "User research": 2025-01-06, 5d
  wireframes [blue, done]: after research, 4d
  review [milestone]: after wireframes
  --- Build ---
  api "Build API" [green, active]: 2025-01-15, 2w
  ui [crit]: after wireframes api, 10d
  launch [milestone]: 2025-02-14
}
```

A task is `id "Label" [props]: start, length`, or with the props at the end,
`id "Label": start, length [props]`. The start is a date
(`2025-01-06`, `2025-01-06 14:00`) or `after a b`, the latest end of those
tasks. Leave it out and the task starts where the one above ends. The length
is `3h`, `5d`, `2w` or an end date. Dependency arrows are drawn for you, and a
cycle or an unknown task gets a warning instead of a wrong chart.

| task prop                | result                      |
| ------------------------ | --------------------------- |
| a colour, like `[green]` | bar colour                  |
| `done`                   | muted bar and a ✓           |
| `active`                 | the open work is striped    |
| `crit`                   | red outline                 |
| `milestone`              | a diamond, no length        |
| `progress: 60%`          | fills that share of the bar |
| `owner: ana`             | a note after the bar        |

`--- Section ---` (or `section Name`) starts a group of rows, with a summary
bar over its tasks. `--- Build [teal] ---` colours the section and every task
in it that has no colour of its own.

| header prop | values                                                        |
| ----------- | ------------------------------------------------------------- |
| `today`     | a date or `now`: a marker line with a tag                     |
| `scale`     | `day`, `week` or `month` (default: fits the range)            |
| `bars`      | `soft` (default), `solid`, `outline` or `thin`                |
| `labels`    | `left` (a label column, default) or `bar` (names on the bars) |
| `notes`     | `length` (default), `dates` or `none`: what a bar says        |
| `density`   | `compact`, `normal` or `loose` row height                     |
| `arrows`    | `elbow` (default), `curved` or `hide`                         |
| `rows`      | `striped` (default) or `plain`                                |
| `grid`      | `show` (default) or `none`: the tick lines                    |
| `summary`   | `show` (default) or `hide`: the section bars                  |
| `weekends`  | `show` shades Saturdays and Sundays                           |

Elbow arrows run along the gap between rows, so they never cross a label.
A label that does not fit on its bar goes after it.

```yuhwa
gantt release "Release 2.0" [today: 2025-01-20, bars: solid, labels: bar, notes: dates, density: compact] {
  --- Design [violet] ---
  research "User research" [progress: 100%]: 2025-01-06, 5d
  wireframes [done]: after research, 4d
  --- Build [teal] ---
  api "Build API" [active, progress: 60%, owner: ana]: 2025-01-15, 2w
  ui "UI" [crit]: after wireframes api, 10d
  launch [milestone]: after ui
}
```

## Quadrant

```yuhwa
quadrant prio "Priorities" {
  x-axis Low effort -> High effort
  y-axis Low value -> High value
  q1 [green]: Quick wins
  q2: Big bets
  q3: Fill-ins
  q4 [red]: Money pit
  Search [teal]: 0.25, 0.8
  Billing: 0.7, 0.65
  Exports: 0.3, 0.3
}
```

`q1` is top right, `q2` top left, `q3` bottom left and `q4` bottom right, as
in Mermaid. A point is `Name [color]: x, y` with values from 0 to 1, or 0 to
100 when any value is above 1. Labels move aside so they never overlap the
points or each other.

## Kanban

```yuhwa
kanban sprint "Sprint 12" {
  Todo [gray]
    - Write docs [owner: ana, priority: high]
    - **Fix** login [red]
  Doing [blue, limit: 2]
    - API v2 [ticket: MER-12]
      needs the new auth flow
  Done [green]
    - Ship 1.0
}
```

A line at the outer indent starts a column, `- text` adds a card and deeper
lines are the card's details. Card props: a colour, `owner`, `ticket`,
`priority: low | medium | high`; any other `key: value` shows as a chip.
`limit: n` on a column is its WIP limit: the count turns red above it.

In the [visual editor](./editor#styling), select the board to edit it: open a
column or a card in the Parts list to set its colour, text, WIP limit, owner,
ticket or priority, move a card to another column, reorder with ↑ ↓, remove
it with ✕, or add cards and columns.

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

| where                        | how                                                                                |
| ---------------------------- | ---------------------------------------------------------------------------------- |
| CLI, `yuhwa md`              | from disk, relative to the input file                                              |
| VitePress fence (these docs) | from disk at build time                                                            |
| `<yuhwa-diagram src="...">`  | fetched next to the `src` file before rendering ([embedding](./embedding#imports)) |
| visual editor                | from the editor's other file tabs ([editor](./editor#files))                       |
| JavaScript                   | pass `resolve` and `file`, see the [API](../api#render)                            |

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
export .svc [color: $brand, rounded]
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
