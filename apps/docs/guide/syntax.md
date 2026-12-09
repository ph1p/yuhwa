# Syntax

A yuhwa file reads like notes: one thing per line, written the way you would
say it. Start with arrows and add detail only where it helps.

```yuhwa
web -> api -> db
```

Name things, label the edges and add a little colour:

```yuhwa
web "Storefront" -> api "Orders API": place order
api -> db "Postgres" [cylinder, amber]: SQL
```

When a line gets long, put the props on their own lines below it:

```yuhwa
title: Order pipeline

api "Orders API"
  color: blue
  sub: Kotlin · 3 pods
  link: https://example.com/orders

db "Postgres" [cylinder, amber]

api -> db: SQL
  style: dashed
```

For a large diagram, name the look once with [classes](#classes) and
[variables](#variables), stamp out repeated parts with
[components](#components), and split the file with
[imports](./panels#imports).

`//` starts a comment at the start of a line or after a space, so the `//`
in `https://example.com` stays text. There is no other comment syntax: a line
starting with `#` is an error.

The statements:

1. Settings
2. Nodes
3. Edges
4. Classes, variables and components
5. Groups
6. Props
7. The `layout` block

## Settings

A setting is `key: value` on its own line, usually at the top of the file.
Settings hold for the whole diagram. Groups, nodes, edges and panels take
props in `[...]` instead, and some props override a setting for that one
element.

A **rank** is one step of the flow. In a `right` or `left` diagram the ranks
are columns, so `rank-gap` is the space between columns and `gap` the space
between nodes in a column. In `down` or `up` the ranks are rows.

| space                    | whole diagram (setting) | one group (prop)                              |
| ------------------------ | ----------------------- | --------------------------------------------- |
| between nodes in a rank  | `gap`                   | `gap`                                         |
| between ranks            | `rank-gap`              | `gap`, where only the group's own edges cross |
| around the edge          | `padding` (diagram)     | `padding` (inside the border)                 |
| between graph and panels | `panel-gap`             |                                               |

| setting        | values                                                                                                                                                                                                                                                            | default                 |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| `title`        | text, with [inline markup](#cards)                                                                                                                                                                                                                                | none                    |
| `subtitle`     | muted line under the title                                                                                                                                                                                                                                        | none                    |
| `footer`       | `a \| b \| c`: a strip under the diagram, items spread edge to edge ([plugin](./plugins#footer))                                                                                                                                                                  | none                    |
| `theme`        | `paper` `midnight` `blueprint` `mono` `pastel` `terminal` `sepia` `frost` `contrast` `ocean` `ember` `dusk`, or [your own](./themes#your-own-theme), or [`auto`](./themes#auto) to follow light or dark mode. Keys in brackets adjust it: `auto [accent: violet]` | `paper`                 |
| `direction`    | `right` `down` `left` `up`; Mermaid's `LR` `RL` `TB` `TD` `BT` work too                                                                                                                                                                                           | `right`                 |
| `curve`        | `smooth` `orthogonal` `straight`                                                                                                                                                                                                                                  | `smooth`                |
| `gap`          | space between nodes in a rank, px                                                                                                                                                                                                                                 | `36`                    |
| `rank-gap`     | space between ranks, px                                                                                                                                                                                                                                           | `72` (`96` with groups) |
| `max-width`    | fit the diagram into this width, px: ranks wrap into rows ([more](#fitting-a-narrow-column))                                                                                                                                                                      | none                    |
| `padding`      | space around the diagram, px                                                                                                                                                                                                                                      | `24`                    |
| `shape`        | default node shape                                                                                                                                                                                                                                                | `rounded`               |
| `font`         | font family or fallback list, e.g. `Inter`, `Lora, Georgia, serif` ([fonts](./fonts.md))                                                                                                                                                                          | theme font              |
| `font-size`    | px                                                                                                                                                                                                                                                                | theme size              |
| `background`   | colour, or `none` for transparent                                                                                                                                                                                                                                 | theme background        |
| `grid`         | `true`, `false` or a colour                                                                                                                                                                                                                                       | theme default           |
| `shadow`       | `true` / `false`                                                                                                                                                                                                                                                  | theme default           |
| `radius`       | node corner radius, px                                                                                                                                                                                                                                            | theme default           |
| `stroke-width` | node border width, px                                                                                                                                                                                                                                             | theme default           |
| `edge-color`   | default colour of every edge, sequence message and Gantt arrow                                                                                                                                                                                                    | theme edge colour       |
| `look`         | `clean`, or `sketch` to draw lines and shapes as if by hand ([more](./themes#hand-drawn-look))                                                                                                                                                                    | `clean`                 |
| `edge-width`   | their default width, px                                                                                                                                                                                                                                           | theme default           |
| `accent`       | colour of `` `code` ``, chips and bars in cards                                                                                                                                                                                                                   | theme accent            |
| `panels`       | `row` `column` `grid` `wrap` for [arranging panels](./panels#arranging) alongside the graph                                                                                                                                                                       | `row`                   |
| `panel-gap`    | space between the graph and panels, px                                                                                                                                                                                                                            | `48`                    |
| `merge`        | `in` `out` `both`: edges that share a node, side and look join into one line there ([more](#merging-edges))                                                                                                                                                       | `none`                  |
| `wrap`         | wrap node labels wider than this, px                                                                                                                                                                                                                              | none                    |
| `legend`       | `.class Label \| color Label \| --> Label`: a key under the diagram ([plugin](./plugins#legend))                                                                                                                                                                  | none                    |
| `lanes`        | `on` `off`: every top-level group becomes a [swimlane](../diagrams/swimlane)                                                                                                                                                                                      | `off`                   |

An unknown setting gives a warning that suggests the closest known one
(`titel` → `title`). The setting is kept, so typos stay visible.

## Nodes

```
id ["Label"] [.class ...] [[props]]
```

```yuhwa
web
api "API Gateway"
.store [amber]
db "Orders DB" .store [cylinder]
```

- `id` is letters, digits, `_` and `-`. It is what edges refer to.
- The label defaults to the id. Labels use `"double"` or `'single'` quotes.
  `\n` inside a label makes a line break.
- Declaring the same id twice merges the props. The later value wins.

Several nodes can go on one line, separated by commas:

```yuhwa
a "Alpha", b "Beta", c "Gamma" [green]
```

A node does not have to be declared. Using an id in an edge creates it.

## Edges

```
a -> b [-> c ...] [: label] [.class ...] [[props]]
```

```yuhwa
user -> web -> api
api -> db: SQL
api -> cache: read-through [dashed]
api -> audit: [flow]
```

### Arrows

| arrow      | line   | heads        |
| ---------- | ------ | ------------ |
| `->`       | solid  | at the end   |
| `-->`      | dashed | at the end   |
| `..>`      | dotted | at the end   |
| `=>` `==>` | thick  | at the end   |
| `<->`      | solid  | at both ends |
| `--` `-`   | solid  | none         |

Props can override all of these: `style`, `width`, `head` and `tail`.

### Labels and props after a colon

Edge labels, classes and props always go after a colon. The colon keeps them
apart from inline node declarations (see the next section).

```yuhwa
a -> b: add item
.warn [red]
a -> b: "label: with a colon"
a -> b: retry .warn [width: 2]
a -> b: [dotted]
```

A label without quotes runs to the first class or `[`. Use quotes when the
label contains `:`, `[`, `.` at the start of a word, or leading spaces.

### Inline nodes

A label, classes or props written directly after an id in an edge declare that
node, exactly like a node statement:

```yuhwa
web "Web" [blue] -> api "API" -> db "DB" [cylinder]: SQL
```

Here `[cylinder]` belongs to `db` and `SQL` labels every edge on the
line.

A quoted string after the last node without a colon is an error. The message
shows the fix: `(edge labels go after a colon: a -> b: "label")`.

In the same way, `a -> b [dashed]` dashes the border of `b`, not the edge.
Write `a -> b: [dashed]`, or put `style: dashed` on the next line. An edge-only
prop on a node, like `[thick]`, gives a warning that says so.

### Chains and fan-out

`a -> b -> c` creates two edges. Commas fan out:

```yuhwa
web, mobile -> api          // two edges
api -> users, orders, cart  // three edges
```

The label, classes and props after the colon apply to every edge created by the
statement.

### Repeated edges

Two edges between the same nodes are both drawn. In the `layout` block the
second one is addressed as `a->b#2`.

## Classes

A class is a named set of props.

```yuhwa
.svc [blue, rounded]
.store [amber, cylinder]
.async [dashed, flow]

orders "Orders" .svc
db .store
orders -> queue: publish .async
```

- A class can apply to nodes, edges and groups. Props that do not fit the
  target are ignored.
- Several classes apply left to right. Props written on the element override
  all classes.
- An unknown class gives a warning.

A class can build on other classes. The new class gets their props, then its
own:

```yuhwa
.svc [blue, rounded]
.primary .svc [bold, stroke-width: 2]
.legacy .svc [gray, dashed]

api "API" .primary
old "Old API" .legacy
api -> old
```

## Variables

A variable holds a value you use in many places. Define it with
`$name: value`, then write `$name` in labels, props, settings and panel
bodies.

```yuhwa
$brand: violet
$db: "Postgres 16"
title: Shop
accent: $brand

.svc [$brand]
api "API" .svc -> orders-db "$db" [cylinder]
```

- Define a variable before you use it. A later definition replaces the value
  for the lines after it.
- Write `${name}` when letters follow directly: `${id}_db`.
- `$$` is a literal `$`. A `$` before a digit stays as it is: `"costs $5"`.
- An unknown variable gives a warning and the text stays unchanged.

### Global variables

Variables can also come from outside the file. They work like a definition at
its top, so the file's own `$name: value` wins:

- A [`yuhwa.kit.yu`](./themes#one-kit-for-every-diagram) shares its variables
  with every diagram in its folder and below, and with the files they import.
- `--var name=value` (repeatable) sets one on the command line:
  `yuhwa render diagram.yu --var env=staging`. It wins over the kit.
- `render(source, { vars: { env: 'staging' } })` does the same from
  JavaScript.

```yuhwa no-render
title: Deploy to $env
app -> db "$env database"
```

## Components

A component stamps out the same lines many times. Define it with `def`, then
call it like a function:

```yuhwa
$db: Postgres
.svc [blue, rounded]
.store [amber, cylinder]

def service(id, label, lang = Go) {
  $id "$label" .svc [sub: $lang]
  ${id}_db "$db" .store
  $id -> ${id}_db
}

service(orders, "Orders")
service(payments, "Payments", Rust)
service(search, "Search", lang: Kotlin)
gateway "Gateway" -> orders, payments, search
```

- Parameters are variables inside the body. `name = value` gives a default.
- Arguments go by position or by name (`lang: Rust`). Quote an argument that
  holds a comma.
- A body can hold nodes, edges, groups, cards and calls to other components.
- File variables are fixed when the component is defined, so a component
  works the same after it is imported.
- `def` is top-level only. Errors inside a call point at the call line.
- The visual editor cannot edit a generated line in place. A prop you change
  there is added as a new line for that node.

## Groups

```
group id ["Label"] [.class ...] [[props]] {
  members
}
```

```yuhwa
group backend "Backend" [blue] {
  api "API"
  worker "Worker"
  group data "Data" {
    db [cylinder]
  }
}

group edge "Edge" { cdn, waf }
```

- The id is optional: `group "Order service" {` gets the id
  `order-service`.
- Nodes declared or referenced inside the braces become members.
- Groups nest.
- Edges can be written inside or outside a group. Where an edge is written
  does not change membership of nodes that are already in a group.
- Edges can not point at a group.
- `[lane]` on a top-level group, or the `lanes: on` setting, makes it a
  [swimlane](../diagrams/swimlane): a band across the whole diagram.

## Props

Props are a comma-separated list in square brackets:

```
[key: value, key: "quoted value", flag]
```

A key without a value means `true`. Values can be bare words, numbers, colours
or quoted strings.

A bare value that only fits one key stands for that key:

| written                | means                             |
| ---------------------- | --------------------------------- |
| `[blue]`               | `[color: blue]`                   |
| `[cylinder]`           | `[shape: cylinder]`               |
| `[orthogonal]`         | `[curve: orthogonal]`             |
| `[dashed]`, `[dotted]` | a dashed or dotted line or border |
| `[thick]`              | a line twice as wide (edges)      |

So `db "Postgres" [cylinder, amber, bold]` needs no keys at all.

### One prop per line

Props can also go on their own lines, indented below the statement. This
reads better than a long `[...]` list:

```yuhwa
.svc
  color: blue
  shape: rounded

group payments "Payments" {
  color: green
  pay "Payment API" .svc
    sub: Rust
    tooltip: "charges, refunds, payouts"
  ledger [cylinder]
}

pay -> ledger: write
  style: dashed
  caption: append only
```

- A `key: value` line indented deeper than a node, edge, class or group line
  belongs to that statement.
- Inside a group, a `key: value` line at the members' indent belongs to the
  group.
- The value runs to the end of the line, so commas need no quotes.
- Both styles can be mixed. A line below wins over the same key in `[...]`.
- The visual editor keeps the style: it edits the prop line, and adds new
  props as lines too.

### Colours

Any colour prop accepts:

- a CSS colour: `#2563eb`, `rgb(…)`, `tomato`
- a palette name: `blue`, `amber`, … The theme picks a fitting shade.
- a palette name with a shade: `blue-600`, `slate-100` (50, 100 … 900, 950)

### `color`

`color` sets fill, border and text colour together. It is the quickest way to
colour something. Write it bare, `[blue]`, or as `[color: blue]`.

Palette names: `slate` `gray` `red` `orange` `amber` `lime` `green` `teal`
`cyan` `blue` `indigo` `purple` `pink`. The theme picks shades that fit, so
they look right in light and dark themes.

Any CSS colour works too, bare or with the key: `[#e11d48]`, `[#e11d4880]`,
`[rgb(225, 29, 72)]`, `[hsl(350 80% 50%)]`, `[tomato]`. Yuhwa derives the
fill, border and text from it.

`tone` is the old name of `color` and still works.

### Node props

| prop                        | values                                                                                                                                                |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shape`                     | `rounded` `box` `pill` `circle` `ellipse` `diamond` `hexagon` `cylinder` `parallelogram` `document` `note` `text` `person` `actor` (alias `stickman`) |
| `color`                     | palette name or any CSS colour: fill, border and label in one                                                                                         |
| `fill`                      | colour                                                                                                                                                |
| `stroke`                    | border colour                                                                                                                                         |
| `text`                      | label colour                                                                                                                                          |
| `sub`                       | second, smaller line of text                                                                                                                          |
| `sub-color`                 | colour of the `sub` line                                                                                                                              |
| `icon`                      | emoji or short text shown before the label                                                                                                            |
| `border` / `stroke-width`   | border width, px                                                                                                                                      |
| `border-style`              | `solid` `dashed` `dotted`                                                                                                                             |
| `dashed`                    | shorthand for `border-style: dashed`                                                                                                                  |
| `radius`                    | corner radius, px                                                                                                                                     |
| `bold` / `italic`           | flags                                                                                                                                                 |
| `font`                      | label font: `sans` `serif` `mono` or font names (quote a list: `font: "Lora, serif"`)                                                                 |
| `font-size` / `font-weight` | numbers                                                                                                                                               |
| `shadow`                    | `true` / `false`                                                                                                                                      |
| `opacity`                   | 0 to 1                                                                                                                                                |
| `width` / `height`          | box size, px                                                                                                                                          |
| `max-width`                 | wrap the label at this width, px (overrides the `wrap` setting)                                                                                       |
| `link`                      | URL; the node becomes a link in the SVG. Only http(s), mailto, `#anchor` and relative links render                                                    |
| `tooltip`                   | text shown on hover                                                                                                                                   |
| `meta`                      | muted text at the top right of a card                                                                                                                 |
| `caps`                      | small-caps header label                                                                                                                               |
| `mono`                      | `false` sets a card body in the diagram font                                                                                                          |
| `body-size` / `body-weight` | card body font size, px, and weight ([cards](#cards))                                                                                                 |
| `body-color`                | card body text colour; defaults to `text`                                                                                                             |
| `line-height`               | card body row height as a multiple of `body-size`, default `1.75`                                                                                     |
| `frame`                     | `browser <url>`, `window <title>` or `terminal <path>`: window chrome around a card ([plugin](./plugins#frames))                                      |
| `below` / `above`           | node id: place this node under or over that one ([placement](#placement))                                                                             |
| `right-of` / `left-of`      | node id: place this node to the right or left of that one                                                                                             |
| `rank`                      | node id: put this node in the same rank as that one                                                                                                   |
| `align`                     | `[side] id`: line this node up with another node or group ([aligning](#aligning-nodes))                                                               |
| `merge`                     | `in` `out` `both` `none`: merge the edges that end at this node ([merging](#merging-edges))                                                           |

`shape: text` draws only the label, with no box. Use it for annotations.

### Edge props

| prop                 | values                                                                    |
| -------------------- | ------------------------------------------------------------------------- |
| `style`              | `solid` `dashed` `dotted`                                                 |
| `width`              | line width, px                                                            |
| `color`              | line and label colour: palette name or any CSS colour                     |
| `stroke`             | line colour only                                                          |
| `curve`              | `smooth` `orthogonal` `straight`                                          |
| `head`               | `arrow` `open` `dot` `diamond` `bar` `none`                               |
| `tail`               | same values as `head`, for the start                                      |
| `flow` / `animate`   | animated dashes along the edge                                            |
| `opacity`            | 0 to 1                                                                    |
| `text`               | label text colour (`label-color` works too)                               |
| `font`               | label font: `sans` `serif` `mono` or font names                           |
| `font-size`          | label font size, px                                                       |
| `font-weight`        | label weight: `400`, `600`, `700` ...                                     |
| `italic`             | italic label                                                              |
| `label-bg`           | label background colour                                                   |
| `exit` / `from-side` | `top` `right` `bottom` `left`                                             |
| `enter` / `to-side`  | `top` `right` `bottom` `left`                                             |
| `constraint`         | `false` keeps the edge from affecting the layout                          |
| `length`             | ranks the edge spans, 1 to 12 (default 1): pushes the target further away |
| `caption`            | small muted text under the label                                          |
| `rotate`             | `true` turns the label to run vertically                                  |
| `merge`              | `both`, `in`, `out`: which of its ends join shared lines; `none` never    |

The `curve:` setting picks the default for the whole diagram. An edge's own
`curve` overrides it, so one diagram can mix all three. A class works too:

```yuhwa
direction: right
curve: smooth

.wire [orthogonal, dashed]

api "API" -> db "DB" [shape: cylinder]: [orthogonal]
api -> cache "Cache": [straight]
api -> queue "Queue": .wire
queue -> worker "Worker"
```

Use `constraint: false` for feedback edges that would pull the layout apart.

### Merging edges

When many edges leave or enter the same node, `merge` draws them as one
line next to that node that splits (or joins) further out, with a single
arrow head. `in` merges the edges arriving at a node, `out` those leaving
it, `both` does both. Only edges on the same side with the same colour,
width, dash and heads merge, so a dashed edge stays its own line.

```yuhwa
direction: right
merge: both

ast "AST" -> html, ansi, jsx, text
html, ansi, jsx, text -> crate "Rust crate"
crate -> cli, wasm
```

`merge` also works on one node or group, for the edges that end there:
`t [merge: in]` merges only the edges arriving at `t`, and a group passes its
value on to every node inside. A node's own value wins over its group's, and
the innermost group wins over the setting. An edge's own `merge` decides for
both of its ends: `none` keeps it out of every trunk, `both` merges it even
when the setting is off, `in` or `out` merges only that end.

### Group props

| prop           | values                                                                                  |
| -------------- | --------------------------------------------------------------------------------------- |
| `color`        | palette name or any CSS colour                                                          |
| `fill`         | background colour                                                                       |
| `stroke`       | border colour                                                                           |
| `text`         | title colour                                                                            |
| `font`         | title font: `sans` `serif` `mono`                                                       |
| `font-size`    | title font size, px                                                                     |
| `font-weight`  | title weight, default `600`                                                             |
| `italic`       | italic title                                                                            |
| `border-style` | `solid` `dashed` `dotted`                                                               |
| `dashed`       | shorthand for `border-style: dashed`                                                    |
| `meta`         | muted text at the top right                                                             |
| `caps`         | small-caps title                                                                        |
| `align`        | `side` lines up the members; `[side] id` lines up the group with another node or group  |
| `merge`        | `in` `out` `both` `none` for every node inside                                          |
| `gap`          | space between the members, px; default the parent group's `gap`, else the `gap` setting |
| `padding`      | space inside the border, px, written like CSS: `18`, `8 24`, `8 24 16`, `8 24 16 32`    |
| `lane`         | on a top-level group: a [swimlane](../diagrams/swimlane) across the whole diagram       |

A group is as wide as its label and `meta` need. When other nodes leave too
little room beside the group, the label wraps onto more lines instead.

The defaults fit most diagrams. `gap` and `padding` change one group without
touching the rest. `gap` is the space between members side by side and,
where only the group's own edges cross, between its ranks too. An edge keeps
at least 20px for its arrow. `padding` takes one to four numbers in CSS order: one value
for every side, two for top and bottom then left and right, three for top,
left and right, bottom, and four for top, right, bottom, left. The top padding
is measured below the title. Nested groups take their parent's `gap` unless
they set their own.

```yuhwa
direction: right
group renderers "Renderers" [align: left, gap: 16, padding: 28 24] {
  svg "SVG"
  png "PNG"
  pdf "PDF"
}
core "Core" -> svg
core -> png
core -> pdf
```

### Text

Every element takes the same five text props: `text` (colour), `font`,
`font-size`, `font-weight` and `italic`. They style a node's label, an edge's label, a
group's title and a panel's title. On a panel, `font-size` also scales the
text inside it.

`font` takes the same values as the [`font` setting](./fonts.md): `sans`,
`serif`, `mono` or font names. Quote a list, since commas separate props:
`[font: "Lora, serif"]`.

To style only part of a text, wrap it in a span: `{keys | text}`. The keys are
`color`, `size`, `weight`, `font` and `italic`, separated by commas. A span's
`font` takes one name: `{font: mono | code}`. A bare colour
sets the colour, and a bare `bold` or `italic` sets that flag. Spans work in
every text: labels, `sub`, edge labels and captions, group and panel titles,
card bodies and panel items.

| span                            | result                   |
| ------------------------------- | ------------------------ |
| `{color: red \| text}`          | coloured text            |
| `{size: 18 \| text}`            | bigger text, px          |
| `{weight: 700 \| text}`         | heavier text             |
| `{italic \| text}`              | italic text              |
| `{font: mono \| text}`          | monospace text           |
| `{red, bold, size: 18 \| text}` | all at once, short form  |
| `{red: text}`                   | coloured text, as before |

The other [inline markup](#cards) (`**bold**`, `*muted*`, `[[chip]]` ...) works
in these texts too.

```yuhwa
direction: right

api "{size: 18, weight: 800 | API} {font: mono | v2}" [sub: "{green | ●} healthy", italic]
db "Orders" [shape: cylinder, font: serif, font-size: 16, font-weight: 700, text: indigo]

group back "Backend" [font-size: 14, font-weight: 800, text: teal] {
  api
  db
}

api -> db: "{bold | writes}, {italic | async}" [font-size: 13, text: orange]
```

## Cards

A node with a `{ }` body becomes a card: a header with the label, a divider,
and monospace lines below. A body opens with `{` at the end of the node line and
closes with a line that is only `}`.

```yuhwa
theme: terminal

checks "checks" [meta: 42s, caps] {
  ✓ typecheck || [[green: pass]]
  ✓ tests     || [[green: 128]]
  *skipped: e2e*
  ---
  bars: 3 5 4 6 8 7 9
}

release "release" [meta: v0.1.0, caps] {
  | type  | bump  |
  |-------|-------|
  | feat  | minor |
  | fix   | patch |
  ---
  ~~manual tagging~~
}

checks -> release: green
  caption: on main
```

Body lines:

| line                             | result                                                    |
| -------------------------------- | --------------------------------------------------------- |
| text                             | a line of text                                            |
| `left \|\| right`                | `right` is aligned to the right edge                      |
| `---`                            | a divider                                                 |
| empty line                       | a small gap                                               |
| `bars: 3 5 8`                    | a bar chart; `bars green: …` picks a colour               |
| `spark: 3 5 4 8`                 | a sparkline with a soft area                              |
| `progress: 72% tests`            | a labelled progress bar; `9/12 deploys` works too         |
| `stat: 99.9% uptime \| 42ms p95` | big numbers with labels, side by side                     |
| `\| a \| b \|`                   | a table row; a `\|---\|` row makes the row above a header |

`bars`, `spark`, `progress`, `stat` and tables come from the built-in
[plugins](./plugins). Each takes an optional colour after its keyword.

Inline markup inside a line:

| markup                            | result                      |
| --------------------------------- | --------------------------- |
| `**bold**`                        | bold                        |
| `*muted*`                         | muted colour                |
| `~~text~~`                        | struck through              |
| `` `code` ``                      | accent colour               |
| `[[chip]]` / `[[green: chip]]`    | a small outlined chip       |
| `{red: text}` / `{#f97316: text}` | coloured text               |
| `{size: 18, weight: 700 \| text}` | styled text ([text](#text)) |

`meta` puts muted text at the top right, `caps` turns the header into small
caps. With `shape: text` the card has no frame.

The header and the body are styled apart. `font-size`, `font-weight` and `text`
set the header label. `body-size`, `body-weight`, `body-color` and
`line-height` set the body lines; inline colours still win over `body-color`.

```yuhwa
theme: midnight

laptop "~/shop" [frame: window your laptop, font-size: 18, body-size: 15, body-weight: 500, body-color: #e2e8f0, line-height: 1.6] {
  $ lf setup vps --host <server-ip>
  {green: ✓} docker · ufw · fail2ban · traefik
  $ lf deploy
  {green: ✓} live → https://shop.example.com
}
```

## Placement

A placement prop puts one node next to another. The value is the other node's id.

```yuhwa
firewall -> traefik -> app
journal [below: traefik]
cron [right-of: app]
```

| prop       | where the node goes                           |
| ---------- | --------------------------------------------- |
| `below`    | under the other node                          |
| `above`    | over the other node                           |
| `right-of` | to the right of the other node                |
| `left-of`  | to the left of the other node                 |
| `rank`     | in the same rank (column or row) as the other |

The directions are on screen. They do not turn with `direction`.
A placement draws no edge.
It replaces the old trick of an invisible edge (`a -> b: [opacity: 0]`).
Placement works inside groups, and across them.

A node takes one placement prop.
An unknown id, a group id, the node's own id and a loop of placements each give a warning with the line.
Edges win over placement.
When an edge runs the other way, the placement is dropped with a warning.

## Fitting a narrow column

The `max-width` setting keeps a wide diagram inside a column.
When the diagram is wider than the limit, its ranks wrap into rows, like words in a paragraph.
Each row starts at the left. Edges to the next row run through the gap between the rows.

```yuhwa
max-width: 640
commit -> lint -> test -> build -> scan -> stage -> e2e -> prod
```

A diagram that already fits does not change.
A group is never split: all its ranks stay in one row.
Only `direction: right` and `direction: left` wrap.
A `down` or `up` diagram grows in height, so it is left as it is.
A single rank or group wider than the limit stays wider.
Pinned nodes (the `layout` block) turn wrapping off.

## The `layout` block

The visual editor writes manual positions into a `layout` block at the end of
the file. It can also be written by hand.

```yuhwa
a -> b: HTTPS
b -> c

layout {
  a at 40 40
  b at 260 40 size 160 64
  c at 40 200
  a->b label 0 -14
  b->c via 340 224 ports bottom right
}
```

| line                     | meaning                                                                                                                                |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `id at X Y`              | pin a node or group at this top-left position                                                                                          |
| `id ... size W H`        | fixed size                                                                                                                             |
| `a->b via X Y [X Y ...]` | waypoints the edge passes through                                                                                                      |
| `a->b ... ports S S`     | start and end sides: `top` `right` `bottom` `left` (`auto` to let the router pick)                                                     |
| `a->b ... label DX DY`   | move the label from its default place                                                                                                  |
| `a->b#2 ...`             | the second edge from `a` to `b`, when there are several                                                                                |
| `rank a b c`             | keep these nodes in the same rank (row or column)                                                                                      |
| `align [side] a b c`     | line up nodes or groups: `center` (the default), `left`, `right`, `top` or `bottom`                                                    |
| `panel at X Y`           | pin a [panel](./panels) at this top-left position (panels take no `size`)                                                              |
| `panel:part D`           | nudge one part of a panel along the axis it moves on; the panel kind names its parts (see [git](../diagrams/git#adjusting-the-layout)) |
| `panel:part DX DY`       | nudge a part that moves freely in both directions                                                                                      |

Nodes without a position are still laid out automatically around the pinned
ones. Delete the block to return to full auto-layout.

`rank` lines are layout hints, not positions: the nodes still get placed
automatically, but share one rank. Nothing in a rank set is pinned.

### Aligning nodes

`align` lines are hints too. They line up nodes or whole groups on a shared
edge or centre line, and the rest of the layout follows. Across ranks (stacked
in a `down` diagram), `center`, `left` and `right` line up the boxes and
`top` or `bottom` puts them in one rank, aligned on that edge. In a `right`
diagram the roles swap. A group lines up by the box around its members.

The `align` prop does the same from a node or group: `queue [align: left worker]`
lines `queue` up with `worker`, `align: api` centres it on `api`. Sets that
share an id on the same side join into one.

#### Lining up a group's members

On a group, a side without an id lines up the group's own members inside its
box. The side is where they line up, in any direction:

- `left` and `right` put the members' left or right edges on one line.
- `top` and `bottom` do the same for the top or bottom edges.
- `center` centres them on one line.

Members joined by edges stay in their ranks. Members side by side line up as
one row, like a line of text, so `align: left` in a `down` diagram starts every
row at the left side of the group.

A group's `gap` and `align` also hold for members you dragged into place in the
editor (`a at x y` in the layout block). The members of each rank keep the
first one's place, restack with the group's gap and line up on the side.

```yuhwa
direction: right
group renderers "Renderers" [align: left] {
  svg "SVG"
  png "PNG image"
  pdf "PDF document"
}
core "Core" -> svg
core -> png
core -> pdf
```

```yuhwa
direction: down
group steps "Steps" [align: left] {
  a "Parse" -> b "Lay out the graph" -> c "Draw"
}
```

```yuhwa
direction: down
group edge "Edge" {
  dns -> lb
}
group app "App" {
  api -> auth
  api -> billing
}
lb -> api
cron -> billing
layout {
  align left edge app
}
```

## Panels, imports and exports

Sequence diagrams, timelines, charts and git histories can sit next to the
graph in the same file. A diagram can be split over files:

```
import "./styles.yu"                       // everything the file exports
import { api, .svc as .service } from "./x"    // only some things, renamed
import { service, $brand } from "./kit"        // components and variables
export api, data, .svc                         // what importers may take
export db "Orders DB" .store                   // export in front of a declaration
export $brand: violet                          // ... or a variable
export def service(id) { ... }                 // ... or a component
```

See [Combining diagrams](./panels#imports).

## Other input formats

The renderer also accepts JSON and supported Mermaid diagrams. See
[From Mermaid or JSON](./mermaid). For the look of each theme, see
[Themes and styling](./themes).

## Limits

Some inputs are capped, so that a mistyped number or a generated file cannot
stall a render:

| limit                                        | when it is passed                                   |
| -------------------------------------------- | --------------------------------------------------- |
| 2000 nodes and 2000 edges                    | an error; the graph is not drawn (panels still are) |
| numbers up to 100000 (`width`, `gap`, ...)   | a warning; the prop is clamped to 100000            |
| `layout` numbers within ±100000              | a warning; the `layout` line is ignored             |
| 20000 bends for long edges across many ranks | a warning; the longest edges are drawn straight     |

Split a larger diagram into files or panels.
