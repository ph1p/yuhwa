# Syntax

A yuhwa file reads like notes: one thing per line, written the way you would
say it. Start with arrows and add detail only where it helps.

```yuhwa
web -> api -> db
```

For a large diagram, name the look once with [classes](#classes) and
[variables](#variables), stamp out repeated parts with
[components](#components), and split the file with
[imports](./panels#imports).

This page describes yuhwa 2.0. Coming from 1.x? See
[Migrating from 1.x to 2.0](./migrate).

## The rules

Each symbol has one meaning:

| write                 | means                                       | example                                      |
| --------------------- | ------------------------------------------- | -------------------------------------------- |
| `key: value`          | a setting, a prop, or a thing and its value | `title: Shop`, `api -> db: SQL`, `EU: 46`    |
| `[ ]`                 | props on one line, after what they style    | `db "Postgres" [cylinder, #f59e0b]`          |
| indented `key: value` | the same props, one per line                | see [Props](#props)                          |
| `{ }`                 | contents: members, body text, panel items   | `group core {`, `sequence login {`           |
| `{props \| text}`     | styles part of a text                       | `{#10b981, bold \| healthy}`                 |
| `,`                   | separates the items of a list               | `theme: sepia, ocean`, `a, b -> c`           |
| space                 | separates the parts of one value            | `padding: 8 24`, `at 40 40`                  |
| `\|`                  | separates free-text columns                 | `footer: v2 \| 2026`, `\| a \| b \|`         |
| `at`                  | a position                                  | `a at 40 40`, `Search at 0.25 0.8`           |
| `..`                  | a range                                     | `0..15`, `2026-03-09..2026-03-13`            |
| `( )`                 | calls a component                           | `service(orders, "Orders")`                  |
| `---`                 | a divider; `--- X ---` a named section      | `--- Build ---`                              |
| `extends`             | builds on another theme or class            | `theme brand extends paper`, `.a extends .b` |
| `" "`                 | a label after an id, or a value with spaces | `api "Orders API"`, `unit: " GB"`            |

Four habits follow from them:

- **Props come after what they style.** A node's props follow the node, an
  edge's props follow the edge's label, a panel item's props follow its name.
- **Short props go in `[ ]`, long ones go on indented lines.** Both mean the
  same thing.
- **`{ }` holds contents, never props.** The one exception is a span:
  `{props | text}`, where the part before `|` is written like `[ ]`.
- **One name per thing.** There are no aliases. `yuhwa check` names the
  right word for a wrong one.

`//` starts a comment at the start of a line or after a space, so the `//`
in `https://example.com` stays text. There is no other comment syntax: a line
starting with `#` is an error. Flags are `true` and `false` everywhere.

The grammar lines below use `?` for "optional" and `*` for "any number".

## Settings

A setting is `key: value` on its own line, usually at the top. It holds for
the whole diagram. Groups, nodes, edges and panels take props instead, and
some props override a setting for that one element.

```yuhwa
title: Shop
subtitle: Orders and payments
direction: right
theme: paper, midnight
font: Lora, Georgia, serif
padding: 24 48
gap: 36
rank-gap: 72
max-width: 960
curve: smooth
lanes: false
accent: #8b5cf6
legend: .svc Service | .store Store | --> async job
footer: v2.0 | updated 2026-12 | team shop
```

- A list takes commas: `theme: paper, midnight` is a light and a dark theme.
- A value made of parts takes spaces: `padding: 24 48` is top and bottom,
  then left and right.
- `legend` and `footer` take free text, so they split on `|`.
- `direction` is `right`, `down`, `left` or `up`.
- Quick look settings (`accent`, `background`, `font`, `edge-color` …) work
  here. Everything else about colors goes in a [theme](#themes).

A **rank** is one step of the flow. In a `right` or `left` diagram the ranks
are columns, so `rank-gap` is the space between columns and `gap` the space
between nodes in a column. In `down` or `up` the ranks are rows.

| space                    | whole diagram (setting) | one group (prop)                              |
| ------------------------ | ----------------------- | --------------------------------------------- |
| between nodes in a rank  | `gap`                   | `gap`                                         |
| between ranks            | `rank-gap`              | `gap`, where only the group's own edges cross |
| around the edge          | `padding` (diagram)     | `padding` (inside the border)                 |
| between graph and panels | `panel-gap`             |                                               |

| setting          | values                                                                                                                                                                                                       | default                 |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------- |
| `title`          | text, with [inline markup](#text)                                                                                                                                                                            | none                    |
| `subtitle`       | muted line under the title                                                                                                                                                                                   | none                    |
| `footer`         | `a \| b \| c`: a strip under the diagram, items spread edge to edge ([plugin](./plugins#footer))                                                                                                             | none                    |
| `theme`          | `paper` `midnight` `blueprint` `mono` `pastel` `terminal` `sepia` `frost` `contrast` `ocean` `ember` `dusk`, or [your own](./themes#your-own-theme), or two, `light, dark`, for a [pair](./themes#dark-mode) | `paper`                 |
| `direction`      | `right` `down` `left` `up`                                                                                                                                                                                   | `right`                 |
| `curve`          | `smooth` `orthogonal` `straight`                                                                                                                                                                             | `smooth`                |
| `gap`            | space between nodes in a rank, px                                                                                                                                                                            | `36`                    |
| `rank-gap`       | space between ranks, px                                                                                                                                                                                      | `72` (`96` with groups) |
| `max-width`      | fit the diagram into this width, px: ranks wrap into rows ([more](#fitting-a-narrow-column))                                                                                                                 | none                    |
| `padding`        | space around the diagram, px                                                                                                                                                                                 | `24`                    |
| `shape`          | default node shape                                                                                                                                                                                           | `rounded`               |
| `font`           | font family or fallback list, e.g. `Inter`, `Lora, Georgia, serif` ([fonts](./fonts.md))                                                                                                                     | theme font              |
| `font-size`      | px                                                                                                                                                                                                           | theme size              |
| `background`     | color, or `none` for transparent                                                                                                                                                                             | theme background        |
| `grid`           | `true`, `false` or a color                                                                                                                                                                                   | theme default           |
| `shadow`         | `true` / `false`                                                                                                                                                                                             | theme default           |
| `radius`         | node corner radius, px                                                                                                                                                                                       | theme default           |
| `stroke-width`   | node border width, px                                                                                                                                                                                        | theme default           |
| `edge-color`     | default color of every edge, sequence message and Gantt arrow                                                                                                                                                | theme edge color        |
| `edge-width`     | their default width, px                                                                                                                                                                                      | theme default           |
| `look`           | `clean`, or `sketch` to draw lines and shapes as if by hand ([more](./themes#hand-drawn-look))                                                                                                               | `clean`                 |
| `accent`         | color of `` `code` ``, chips and bars in cards                                                                                                                                                               | theme accent            |
| other theme keys | `node-fill`, `series`, `mode` and the rest go in a [theme](#themes); as settings they warn                                                                                                                   | theme default           |
| `panels`         | `row` `column` `grid` `wrap` for [arranging panels](./panels#arranging) alongside the graph                                                                                                                  | `row`                   |
| `panel-gap`      | space between the graph and panels, px                                                                                                                                                                       | `48`                    |
| `merge`          | `in` `out` `both`: edges that share a node, side and look join into one line there ([more](#merging-edges))                                                                                                  | `none`                  |
| `wrap`           | wrap node labels wider than this, px                                                                                                                                                                         | none                    |
| `legend`         | `.class Label \| color Label \| --> Label`: a key under the diagram ([plugin](./plugins#legend))                                                                                                             | none                    |
| `lanes`          | `true` `false`: every top-level group becomes a [swimlane](../diagrams/swimlane)                                                                                                                             | `false`                 |

An unknown setting gives a warning that suggests the closest known one
(`titel` → `title`). The setting is kept, so typos stay visible.

## Nodes

```
id "Label"? .class* [props]?
```

```yuhwa
web
api "API Gateway"
db "Orders DB" [cylinder]
a "Alpha", b "Beta", c "Gamma" [#10b981]
```

- An id is letters, digits, `_` and `-`. Edges refer to it.
- The label defaults to the id. Labels use `"double"` or `'single'` quotes.
  `\n` in a label breaks the line.
- In a list, props style the node they follow: `[#10b981]` styles only `c`.
- Declaring an id twice merges the props. The later value wins.
- An id used in an edge creates the node.

When the props get long, put them on indented lines below:

```yuhwa
api "Orders API"
  sub: Kotlin · 3 pods
  icon: 🛒
  link: https://example.com/orders
  tooltip: owns the order lifecycle
  text-color: #1e3a8a
```

## Edges

```
a -> b (-> c)* (: label)? .class* [props]?
```

```yuhwa
user -> web -> api
api -> db: SQL
api -> cache: read-through [dashed]
api -> audit: [flow]
a, b -> c
c -> d, e
```

An edge's props come after its label. `api -> cache [dashed]` styles the node
`cache`, since props follow what they style. Without a label, write the
colon: `api -> audit: [flow]`. An edge-only prop on a node, like `[thick]`,
gives a warning that says so.

A label without quotes runs to the first class or `[`. Use quotes when the
label contains `:`, `[`, `.` at the start of a word, or leading spaces:

```yuhwa
.warn [#f43f5e]
a -> b: "label: with a colon"
a -> b: retry .warn [stroke-width: 2]
```

Long edge props go on indented lines too:

```yuhwa
api -> db: SQL
  style: dashed
  caption: read replica
  exit: bottom
  enter: top
```

### Arrows

| arrow  | line   | heads |
| ------ | ------ | ----- |
| `->`   | solid  | end   |
| `-->`  | dashed | end   |
| `..>`  | dotted | end   |
| `=>`   | thick  | end   |
| `<->`  | solid  | both  |
| `<-->` | dashed | both  |
| `<..>` | dotted | both  |
| `<=>`  | thick  | both  |
| `--`   | solid  | none  |
| `==`   | thick  | none  |

`a <- b` is `b -> a`. A dashed or dotted line without heads is
`a -- b: [dashed]`, so `---` stays a divider and `..` stays a range. Props
can override every arrow: `style`, `stroke-width`, `head` and `tail`.

### Inline nodes

A node can be declared inside an edge. Its label and props follow its id,
exactly like a node statement:

```yuhwa
web "Storefront" -> api "Orders API": place order
api -> db "Postgres" [cylinder, #f59e0b]: SQL [dashed]
```

Here `[cylinder, #f59e0b]` styles `db`, and `[dashed]` styles the edge.

A quoted string after the last node is that node's label, not the edge's:
`a -> b "x"` labels `b` and gives a warning that shows the edge form,
`a -> b: x`.

### Chains and fan-out

`a -> b -> c` creates two edges. Commas fan out:

```yuhwa
web, mobile -> api          // two edges
api -> users, orders, cart  // three edges
```

The label, classes and props after the colon apply to every edge created by
the statement.

### Repeated edges

Two edges between the same nodes are both drawn. In the `layout` block the
second one is addressed as `a -> b edge 2`.

### Curves

The `curve:` setting picks the default for the whole diagram. An edge's own
`curve` overrides it, so one diagram can mix all three. A class works too:

```yuhwa
curve: smooth

.wire [orthogonal, dashed]

api "API" -> db "DB" [cylinder]: [orthogonal]
api -> cache "Cache": [straight]
api -> queue "Queue": .wire
queue -> worker "Worker"
```

Use `constraint: false` for feedback edges that would pull the layout apart.

### Merging edges

When many edges leave or enter the same node, `merge` draws them as one
line next to that node that splits (or joins) further out, with a single
arrow head. `in` merges the edges arriving at a node, `out` those leaving
it, `both` does both. Only edges on the same side with the same color,
width, dash and heads merge, so a dashed edge stays its own line.

```yuhwa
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

## Props

Props are `key: value` pairs. On one line they go in `[ ]`, separated by
commas. On indented lines they need no brackets and no commas:

```yuhwa
db "Postgres" [shape: cylinder, color: #f59e0b, bold]

db "Postgres"
  shape: cylinder
  color: #f59e0b
  bold: true
```

- Inside `[ ]`, a key alone means `true`: `[bold]`. On a line, write
  `bold: true`.
- A list value inside `[ ]` needs quotes, since commas separate props:
  `[font: "Lora, serif"]`. On a line it does not: `font: Lora, serif`.
- A `key: value` line indented deeper than a node, edge, class or group line
  belongs to that statement. The value runs to the end of the line.
- Both styles can be mixed. A line below wins over the same key in `[ ]`.
- The visual editor keeps the style: it edits the prop line, and adds new
  props as lines too.

A bare value that fits only one key names it:

| written                | means                             |
| ---------------------- | --------------------------------- |
| `[#f59e0b]`, `[blue]`  | `[color: #f59e0b]`                |
| `[cylinder]`           | `[shape: cylinder]`               |
| `[orthogonal]`         | `[curve: orthogonal]`             |
| `[dashed]`, `[dotted]` | a dashed or dotted line or border |
| `[thick]`              | a line twice as wide (edges)      |

So `db "Postgres" [cylinder, #f59e0b, bold]` needs no keys at all.

### Colors

Any color prop accepts:

- a CSS color: `#2563eb`, `rgb(59 130 246)`, `tomato`
- a color name: `slate` `gray` `red` `orange` `amber` `lime` `green` `teal`
  `cyan` `blue` `indigo` `purple` `pink`. The theme picks shades that fit, so
  they look right in light and dark themes.
- a color name with a shade: `blue-600`, `slate-100` (50, 100 … 900, 950).
  As `color`, the shade is the border; fill and text stay the theme's shades
  for that name
- a color name the theme defines with `color NAME: VALUE`, with or without a
  shade: `brand`, `brand-200` (see [themes](#themes))

`color` sets fill, border and text color together. It is the quickest way to
color something: `[#e11d48]`, `[#e11d4880]`, `[hsl(350 80% 50%)]` or
`[color: blue]`. Yuhwa derives the fill, border and text from it. A hex
color adapts to the theme too: dark themes darken its fill.

The examples on these pages use hex codes, so a color never reads like a
keyword. Color names work in every place a hex code does.

### Node props

| prop                        | values                                                                                                                              |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `shape`                     | `rounded` `box` `pill` `circle` `ellipse` `diamond` `hexagon` `cylinder` `parallelogram` `document` `note` `plain` `person` `actor` |
| `color`                     | fill, border and label in one                                                                                                       |
| `fill` / `stroke`           | background / border color                                                                                                           |
| `text-color`                | label color                                                                                                                         |
| `style`                     | border `solid` `dashed` `dotted`                                                                                                    |
| `stroke-width`              | border width, px                                                                                                                    |
| `sub` / `sub-color`         | second, smaller line of text and its color                                                                                          |
| `icon`                      | emoji or short text shown before the label                                                                                          |
| `radius`                    | corner radius, px                                                                                                                   |
| `shadow`                    | `true` / `false`                                                                                                                    |
| `opacity`                   | 0 to 1                                                                                                                              |
| `bold` / `italic`           | flags                                                                                                                               |
| `font`                      | label font: `sans` `serif` `mono` or font names                                                                                     |
| `font-size` / `font-weight` | numbers                                                                                                                             |
| `width` / `height`          | box size, px                                                                                                                        |
| `max-width`                 | wrap the label at this width, px (overrides the `wrap` setting)                                                                     |
| `link`                      | URL; the node becomes a link in the SVG. Only http(s), mailto, `#anchor` and relative links render                                  |
| `tooltip`                   | text shown on hover                                                                                                                 |
| `meta`                      | muted text at the top right of a card                                                                                               |
| `caps`                      | small-caps header label                                                                                                             |
| `mono`                      | `false` sets a card body in the diagram font                                                                                        |
| `body-size` / `body-weight` | card body font size, px, and weight ([cards](#cards))                                                                               |
| `body-color`                | card body text color; defaults to `text-color`                                                                                      |
| `line-height`               | card body row height as a multiple of `body-size`, default `1.75`                                                                   |
| `frame`                     | `browser <url>`, `window <title>` or `terminal <path>`: window chrome around a card ([plugin](./plugins#frames))                    |
| `below` / `above`           | node id: place this node under or over that one ([placement](#placement))                                                           |
| `right-of` / `left-of`      | node id: place this node to the right or left of that one                                                                           |
| `rank`                      | node id: put this node in the same rank as that one                                                                                 |
| `align`                     | `side? id`: line this node up with another node or group ([aligning](#aligning-nodes))                                              |
| `merge`                     | `in` `out` `both` `none`: merge the edges that end at this node ([merging](#merging-edges))                                         |

`shape: plain` draws only the label, with no box. Use it for annotations.

### Edge props

| prop           | values                                                                    |
| -------------- | ------------------------------------------------------------------------- |
| `style`        | `solid` `dashed` `dotted`                                                 |
| `stroke-width` | line width, px                                                            |
| `color`        | line and label color                                                      |
| `stroke`       | line color only                                                           |
| `text-color`   | label color                                                               |
| `curve`        | `smooth` `orthogonal` `straight`                                          |
| `head`         | `arrow` `open` `dot` `diamond` `bar` `none`                               |
| `tail`         | same values as `head`, for the start                                      |
| `flow`         | animated dashes along the edge                                            |
| `opacity`      | 0 to 1                                                                    |
| `exit`         | `top` `right` `bottom` `left` `auto`: the side the edge leaves from       |
| `enter`        | `top` `right` `bottom` `left` `auto`: the side it arrives at              |
| `caption`      | small muted text under the label                                          |
| `label-fill`   | label background color                                                    |
| `rotate`       | `true` turns the label to run vertically                                  |
| `constraint`   | `false` keeps the edge from affecting the layout                          |
| `length`       | ranks the edge spans, 1 to 12 (default 1): pushes the target further away |
| `merge`        | `both`, `in`, `out`: which of its ends join shared lines; `none` never    |
| `font`         | label font: `sans` `serif` `mono` or font names                           |
| `font-size`    | label font size, px                                                       |
| `font-weight`  | label weight: `400`, `600`, `700` …                                       |
| `italic`       | italic label                                                              |

Nodes and edges share their names: `stroke` and `stroke-width` are the
border of a node and the line of an edge, `fill` a background.

### Text

Every element takes the same five text props: `text-color`, `font`,
`font-size`, `font-weight` and `italic`. They style a node's label, an edge's
label, a group's title and a panel's title. On a panel, `font-size` also
scales the text inside it. Nodes also take `bold`.

`font` takes the same values as the [`font` setting](./fonts.md): `sans`,
`serif`, `mono` or font names.

To style part of a text, wrap it in a span: `{props | text}`. The part
before `|` is written like `[ ]`, with the text props as keys plus the flags
`bold`, `muted` and `chip`. A bare color sets the text color, and a bare
flag turns it on. A span's `font` takes one name: `{font: mono | code}`.
Spans work in every text: labels, `sub`, edge labels and captions, group and
panel titles, card bodies and panel items.

| span                                  | result                |
| ------------------------------------- | --------------------- |
| `{#e11d48 \| text}`                   | colored text          |
| `{bold \| text}`, `{italic \| text}`  | bold, italic          |
| `{muted \| text}`                     | muted color           |
| `{font-size: 18 \| text}`             | bigger, px            |
| `{font-weight: 800 \| text}`          | heavier               |
| `{font: mono \| text}`                | monospace             |
| `{chip \| text}`                      | a small outlined chip |
| `{chip, #10b981 \| text}`             | a colored chip        |
| `{#e11d48, bold, font-size: 18 \| x}` | all at once           |

Markdown shortcuts work in every text too:

| markup       | same as              |
| ------------ | -------------------- |
| `**bold**`   | `{bold \| bold}`     |
| `*italic*`   | `{italic \| italic}` |
| `~~struck~~` | struck through       |
| `` `code` `` | accent color         |

```yuhwa
api "{font-size: 18, font-weight: 800 | API} {font: mono | v2}"
  sub: {#10b981 | ●} healthy
db "Orders" [cylinder, font: serif, text-color: #6366f1]

group back "Backend" {
  font-size: 14
  font-weight: 800
  text-color: #14b8a6

  api
  db
}

api -> db: **writes**, *async* [font-size: 13, text-color: #f97316]
```

## Classes

A class is a named set of props. It is written like a node, with a `.` in
front, and builds on another class with `extends`:

```yuhwa
.svc [#3b82f6, rounded]
.store [#f59e0b, cylinder]
.async [dashed, flow]
.primary extends .svc [bold, stroke-width: 2]
.legacy extends .svc
  color: #78716c
  style: dashed
  sub-color: #a8a29e

orders "Orders" .primary
old "Old orders" .legacy
db .store
orders -> queue: publish .async
```

- A class applies to nodes, edges and groups. Props that do not fit are
  ignored.
- Several classes apply left to right. Props on the element win.
- A class that extends another gets its props first, then its own.
- An unknown class gives a warning.

## Variables

A variable holds a value you use in many places. Define it with
`$name: value`, then write `$name` in labels, props, settings and panel
bodies.

```yuhwa
$brand: #8b5cf6
$db: Postgres 16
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
- `"vars"` in a [`yuhwa.config.json`](./plugins#project-defaults) does the
  same.
- `--var name=value` (repeatable) sets one on the command line:
  `yuhwa render diagram.yu --var env=staging`. It wins over the kit.
- `render(source, { vars: { env: 'staging' } })` does the same from
  JavaScript.

```yuhwa no-render
title: Deploy to $env
app -> db "$env database"
```

## Components

A component stamps out lines. `( )` is used only here. A default and a
named argument are both written `name: value`:

```yuhwa
.svc [#3b82f6, rounded]
.store [#f59e0b, cylinder]

def service(id, label, lang: Go) {
  $id "$label" .svc [sub: $lang]
  ${id}_db "Postgres" .store
  $id -> ${id}_db
}

service(orders, "Orders")
service(payments, "Payments", Rust)
service(search, "Search", lang: Kotlin)
gateway "Gateway" -> orders, payments, search
```

- Parameters are variables inside the body.
- Arguments go by position or by name (`lang: Kotlin`). Quote an argument
  that holds a comma.
- A body can hold nodes, edges, groups, cards and calls to other components.
- File variables are fixed when the component is defined, so a component
  works the same after it is imported.
- `def` is top-level only. Errors inside a call point at the call line.
- The visual editor cannot edit a generated line in place. A prop you change
  there is added as a new line for that node.

## Groups

```
group id? "Label"? .class* [props]? {
  props, one per line
  members
}
```

```yuhwa
group backend "Backend" {
  fill: #eff6ff
  stroke: #3b82f6
  style: dashed
  gap: 24
  align: left

  api "API"
  worker "Worker"
  group data "Data" [#f59e0b] {
    db [cylinder]
  }
}

group edge "Edge" { cdn, waf }
```

- The props come first, one per line. The first line that is not a prop
  starts the members.
- Short props can stay in `[ ]` on the head line.
- The id is optional: `group "Order service" {` gets the id
  `order-service`.
- Nodes declared or referenced inside the braces become members. Groups
  nest.
- Edges can be written inside or outside a group. Where an edge is written
  does not change the membership of nodes that are already in a group.
- Edges can not point at a group.
- `lane: true` on a top-level group, or the `lanes: true` setting, makes it a
  [swimlane](../diagrams/swimlane): a band across the whole diagram.

### Group props

| prop          | values                                                                                  |
| ------------- | --------------------------------------------------------------------------------------- |
| `color`       | fill, border and title in one                                                           |
| `fill`        | background color                                                                        |
| `stroke`      | border color                                                                            |
| `text-color`  | title color                                                                             |
| `font`        | title font: `sans` `serif` `mono`                                                       |
| `font-size`   | title font size, px                                                                     |
| `font-weight` | title weight, default `600`                                                             |
| `italic`      | italic title                                                                            |
| `style`       | `solid` `dashed` `dotted`                                                               |
| `meta`        | muted text at the top right                                                             |
| `caps`        | small-caps title                                                                        |
| `align`       | `side` lines up the members; `side? id` lines up the group with another node or group   |
| `merge`       | `in` `out` `both` `none` for every node inside                                          |
| `gap`         | space between the members, px; default the parent group's `gap`, else the `gap` setting |
| `padding`     | space inside the border, px, written like CSS: `18`, `8 24`, `8 24 16`, `8 24 16 32`    |
| `lane`        | on a top-level group: a [swimlane](../diagrams/swimlane) across the whole diagram       |

A group is as wide as its label and `meta` need. When other nodes leave too
little room beside the group, the label wraps onto more lines instead.

The defaults fit most diagrams. `gap` and `padding` change one group without
touching the rest. `gap` is the space between members side by side and,
where only the group's own edges cross, between its ranks too. An edge keeps
at least 20px for its arrow. `padding` takes one to four numbers in CSS
order: one value for every side, two for top and bottom then left and right,
three for top, left and right, bottom, and four for top, right, bottom, left.
The top padding is measured below the title. Nested groups take their
parent's `gap` unless they set their own.

```yuhwa
group renderers "Renderers" {
  align: left
  gap: 16
  padding: 28 24

  svg "SVG"
  png "PNG"
  pdf "PDF"
}
core "Core" -> svg, png, pdf
```

## Cards

A node with a `{ }` body is a card: a header, a divider and text lines. The
body opens with `{` at the end of the node line and closes with a line that
is only `}`. The body is only text. A card's props go in `[ ]` on the head
line, or in a class when there are many:

```yuhwa
.terminal
  frame: window your laptop
  body-size: 15
  body-color: #e2e8f0
  line-height: 1.6

checks "checks" [meta: 42s, caps] {
  ✓ typecheck || {chip, #10b981 | pass}
  ✓ tests     || {chip, #10b981 | 128}
  {muted | skipped: e2e}
  ---
  bars: 3, 5, 4, 6, 8, 7, 9
}

release "release" [meta: v0.1.0, caps] {
  | type  | bump  |
  |-------|-------|
  | feat  | minor |
  | fix   | patch |
  ---
  ~~manual tagging~~
}

laptop "~/shop" .terminal {
  $ lf deploy
  {#10b981 | ✓} live → https://shop.example.com
}
```

| row                              | result                                   |
| -------------------------------- | ---------------------------------------- |
| text                             | a line                                   |
| `left \|\| right`                | `right` pushed to the right edge         |
| `---`                            | a divider                                |
| empty line                       | a small gap                              |
| `bars: 3, 5, 8`                  | bar chart; `bars [#10b981]: …` colors it |
| `spark: 3, 5, 4, 8`              | sparkline with a soft area               |
| `progress: 72% tests`            | progress bar; `9/12 deploys` works too   |
| `stat: 99.9% uptime \| 42ms p95` | big numbers side by side                 |
| `\| a \| b \|`                   | table row; `\|---\|` makes a header      |

`bars`, `spark`, `progress`, `stat` and tables come from the built-in
[plugins](./plugins). [Spans and Markdown shortcuts](#text) work in every
line.

`meta` puts muted text at the top right, `caps` turns the header into small
caps. With `shape: plain` the card has no frame.

The header and the body are styled apart. `font-size`, `font-weight` and
`text-color` set the header label. `body-size`, `body-weight`, `body-color`
and `line-height` set the body lines; inline colors still win over
`body-color`.

## Themes

A theme is written like a class: a name, `extends` and props. Short themes
fit on one line:

```yuhwa
theme brand extends paper [accent: #8b5cf6]
theme: brand
a -> b
```

Longer ones put the keys on indented lines:

```yuhwa
theme brand extends paper
  accent: #8b5cf6
  background: #fffaf0
  node-fill: #f5f3ff
  node-stroke: #8b5cf6
  edge-color: #6d28d9
  font: Lora, Georgia, serif
  series: #8b5cf6, #14b8a6, #f59e0b

theme brand-night extends midnight
  accent: #c4b5fd

theme: brand, brand-night
a -> b
```

- Without `extends`, a theme starts from `paper`.
- `color NAME: VALUE` on a line of its own names a color of the theme: one
  color (`color brand: #f97316`), a name to copy (`color ink: slate`) or
  eleven shades. Use it like a built-in name: `[brand]`, `fill: brand-100`.
  `color brand-700: #9a3412` sets one shade of it, or of a built-in name.
  See [your own color names](./themes#your-own-color-names).
- A theme is dark when its background is. `mode: dark` forces it.
- `theme: light, dark` picks a pair: the first for light pages, the second
  for dark ones.

See [Themes and styling](./themes) for every theme key and the built-in
themes.

## Placement

A placement prop puts one node next to another. The value is the other
node's id.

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

- The directions are on screen. They do not turn with `direction`.
- A placement draws no edge. It replaces the old trick of an invisible edge
  (`a -> b: [opacity: 0]`).
- Placement works inside groups, and across them.
- A node takes one placement prop.
- An unknown id, a group id, the node's own id and a loop of placements each
  give a warning with the line.
- Edges win over placement. When an edge runs the other way, the placement is
  dropped with a warning.

To line a node up with another one, use [`align`](#aligning-nodes).

## Fitting a narrow column

The `max-width` setting keeps a wide diagram inside a column. When the
diagram is wider than the limit, its ranks wrap into rows, like words in a
paragraph. Each row starts at the left. Edges to the next row run through the
gap between the rows.

```yuhwa
max-width: 640
commit -> lint -> test -> build -> scan -> stage -> e2e -> prod
```

- A diagram that already fits does not change.
- A group is never split: all its ranks stay in one row.
- Only `direction: right` and `direction: left` wrap. A `down` or `up`
  diagram grows in height, so it is left as it is.
- A single rank or group wider than the limit stays wider.
- Pinned nodes (the `layout` block) turn wrapping off.

## The `layout` block

The visual editor writes positions here, at the end of the file. It can also
be written by hand. Every line starts with what it moves, then keywords with
their parts:

```yuhwa
a -> b: HTTPS
b -> c

layout {
  a at 40 40
  b at 260 40 size 160 64
  c at 40 200
  a -> b label 0 -14
  b -> c via 340 224 exit bottom enter right
  rank: a, c
}
```

| line                        | meaning                                                                                            |
| --------------------------- | -------------------------------------------------------------------------------------------------- |
| `id at X Y`                 | pin a node, group or [panel](./panels) at this top-left position                                   |
| `id ... size W H`           | fixed size (not for panels)                                                                        |
| `a -> b via X Y X Y`        | waypoints the edge passes through                                                                  |
| `a -> b ... exit S enter S` | the sides, the same words as the edge props; leave either out to let the router pick               |
| `a -> b ... label DX DY`    | move the label from its default place                                                              |
| `a -> b edge 2 ...`         | the second edge from `a` to `b`, when there are several                                            |
| `panel part by D`           | nudge one part of a panel along the axis it moves on ([git](../diagrams/git#adjusting-the-layout)) |
| `panel part by DX DY`       | nudge a part that moves freely in both directions                                                  |
| `rank: a, b, c`             | keep these nodes in the same rank (row or column)                                                  |
| `align side: a, b`          | line up nodes or groups: `center`, `left`, `right`, `top` or `bottom`                              |

Nodes without a position are still laid out automatically around the pinned
ones. Delete the block to return to full auto-layout.

`rank` lines are layout hints, not positions: the nodes still get placed
automatically, but share one rank. Nothing in a rank set is pinned.

### Aligning nodes

`align` lines are hints too. They line up nodes or whole groups on a shared
edge or centre line, and the rest of the layout follows. Across ranks
(stacked in a `down` diagram), `center`, `left` and `right` line up the boxes
and `top` or `bottom` puts them in one rank, aligned on that edge. In a
`right` diagram the roles swap. A group lines up by the box around its
members.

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
  align left: edge, app
}
```

The `align` prop does the same from a node or group:
`queue [align: left worker]` lines `queue` up with `worker`, `align: api`
centres it on `api`. Sets that share an id on the same side join into one.

#### Lining up a group's members

On a group, a side without an id lines up the group's own members inside its
box. The side is where they line up, in any direction:

- `left` and `right` put the members' left or right edges on one line.
- `top` and `bottom` do the same for the top or bottom edges.
- `center` centres them on one line.

Members joined by edges stay in their ranks. Members side by side line up as
one row, like a line of text, so `align: left` in a `down` diagram starts
every row at the left side of the group.

A group's `gap` and `align` also hold for members you dragged into place in
the editor (`a at x y` in the layout block). The members of each rank keep
the first one's place, restack with the group's gap and line up on the side.

```yuhwa
group renderers "Renderers" [align: left] {
  svg "SVG"
  png "PNG image"
  pdf "PDF document"
}
core "Core" -> svg, png, pdf
```

```yuhwa
direction: down
group steps "Steps" [align: left] {
  a "Parse" -> b "Lay out the graph" -> c "Draw"
}
```

## Panels

A panel is a block that draws another kind of diagram next to the graph.
Every panel works the same way:

```
kind id? "Title"? [props]? {
  props, one per line
  items, one per line, indented for nesting
}
```

- **Props first.** The panel's props come first, one per line, like a group.
  The first line that is not a panel prop starts the items.
- **Items.** `name [props]: value`. Props follow the name, as everywhere.
- **Nesting.** Indent a line to put it under the line above. A leading `- `
  is allowed and ignored, so pasted Markdown lists work.
- **Sections.** `--- Name ---` starts a section.
- **Positions** take `at`, **ranges** `..`, **lists** commas, **parts**
  spaces, as everywhere.
- **Text** after a keyword needs no quotes: `commit fix typo`.

See [Combining diagrams](./panels) for arranging panels, and the diagram
pages for every panel's props.

### Sequence

```yuhwa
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
  api --> web: 200 + cookie [#10b981]
  web -> web: store token
}
```

### Timeline

```yuhwa
timeline roadmap "Roadmap" {
  2025 Q1: Private beta
    40 design partners
  2025 Q2 [#10b981]: **Launch**
    public docs
    pricing
  2025 Q4 [#f59e0b]: EU region
}
```

### Chart

```yuhwa
chart latency "Latency p95" {
  unit: ms

  checkout: 120
  search [#10b981]: 48
  login: 80
}

chart revenue "Revenue" {
  type: column
  stack: true

  axes: Q1, Q2, Q3, Q4

  EU [#3b82f6]: 46, 52, 61, 70
  US [#f59e0b]: 38, 41, 45, 52
}
```

### Gantt

A task is how long, then when: `5d from DATE` or `4d after TASK, TASK`. A
milestone has no length.

```yuhwa
gantt plan "Q1 plan" {
  today: 2025-01-20

  --- Design ---
  research "User research": 5d from 2025-01-06
  wireframes [#3b82f6, done]: 4d after research
  review [milestone]: after wireframes
  --- Build ---
  api "Build API" [#10b981, active]: 2w from 2025-01-15
  ui [crit]: 10d after wireframes, api
  launch [milestone]: 2025-02-14
}
```

### Journey

```yuhwa
journey day "My working day" {
  --- Go to work ---
  Make tea: 5 by Me
  Go upstairs: 3 by Me
  Do work: 1 by Me, Cat
  --- Go home ---
  Go downstairs: 5 by Me
}
```

### Packet and calendar

```yuhwa
packet tcp "TCP header" {
  0..15: Source port
  16..31: Destination port
  32..63: Sequence number
  96..99 [#3b82f6]: Data offset
  104 [#f59e0b]: CWR
}

calendar team "Team" {
  2026-03-02: Sprint review
  2026-03-09..2026-03-13 [#10b981]: Offsite
  2026-03-20 [#f43f5e]
}
```

### Quadrant and Wardley

Both place things with `at`, like the layout block.

```yuhwa
quadrant prio "Priorities" {
  x-axis: Low effort, High effort
  y-axis: Low value, High value

  q1 [#10b981]: Quick wins
  q2: Big bets
  Search [#14b8a6] at 0.25 0.8
  Billing at 0.7 0.65
}

wardley tea "Tea shop" {
  anchor Business at 0.95 0.63
  component Cup of Tea at 0.79 0.61
  component Kettle at 0.43 0.35 [build]
  component Power at 0.1 0.7 [#f59e0b]
  pipeline Kettle 0.3..0.7
  Business -> Cup of Tea
  Cup of Tea -> Kettle
  Kettle -> Power
  evolve Kettle to 0.62
  note Standardising power at 0.3 0.49
}
```

### Kanban

```yuhwa
kanban sprint "Sprint 12" {
  Todo [#78716c]
    Write docs [owner: ana, priority: high]
    **Fix** login [#f43f5e]
  Doing [#3b82f6, limit: 2]
    API v2 [ticket: MER-12]
      needs the new auth flow
  Done [#10b981]
    Ship 1.0
}
```

### Story map

`release` rows, then `activity` columns with steps and stories indented below.

```yuhwa
storymap shop "Online shop" {
  release MVP [#10b981]

  activity Find a product [#3b82f6]
    Browse
      Browse by category [release: MVP, owner: ana]
      Save favorites
}
```

### Outlines: mindmap, treemap, ishikawa, canvas, cynefin

Indent to nest, `- ` optional.

```yuhwa
mindmap ideas "Launch plan" {
  sides: both

  **Launch**
    Marketing [#ec4899]
      Blog posts
    Product
      Beta [#16a34a]
}

treemap disk "Disk usage" {
  unit: " GB"

  Code
    src: 120
    tests: 40
  System [#64748b]
    Apps: 160
}

cynefin ops "Incident response" {
  complex
    Investigate root cause
  chaotic
    Page on-call
  chaotic -> complex: Stabilised
}

canvas bmc "Coffee subscription" {
  partners
    Roasters
  value [#f59e0b]
    Fresh coffee every week
}
```

### Git

```yuhwa
git flow "Release flow" {
  commit init [tag: v0.1.0]
  branch feature/login
  commit login form
  checkout main
  branch fix/cache [#f59e0b]
  commit cache headers
  checkout main
  merge fix/cache [tag: v0.1.1]
}
```

### Files

```yuhwa
files app "my-app" {
  sort: folders
  chevrons: true

  src/
    index.ts: entry point
    components/ [collapsed]
      Button.tsx
    "[id]/"
      page.tsx [added]
    util.ts [modified]
  README.md [highlight]
  diagram.yu: the source
}
```

A name with `[` or `:` in it takes quotes.

### Sankey, venn, timing

```yuhwa
sankey energy "Energy" {
  unit: " TWh"

  Coal -> Electricity: 40
  Electricity -> Homes: 30
}

venn skills "Data science" {
  Maths: Statistics
  Maths, Code: Machine learning
  Maths, Code, Domain [#f59e0b]: **Data science**
}

timing spi "SPI write" {
  clk: p.......
  cs [#f43f5e]: 10.....1
  mosi: x.==.=x. | A0, A1, CRC
  marker 3: start
}
```

`railroad` bodies are EBNF and keep EBNF's own symbols.

## Imports and exports

A diagram can be split over files. `{ }` holds contents only, so an import
list takes no braces:

```
import "./styles.yu"                       // everything the file exports
import api, .svc as .service from "./x.yu" // only some things, renamed
import service, $brand from "./kit.yu"     // components and variables
export api, data, .svc                     // what importers may take
export db "Orders DB" .store               // export in front of a declaration
export $brand: #8b5cf6                     // ... or a variable
export theme brand extends paper           // ... or a theme
export def service(id) { … }               // ... or a component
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
