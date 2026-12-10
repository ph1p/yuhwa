# Treemap

A treemap shows a hierarchy of sizes as nested rectangles: each rectangle's
area is its share of the whole. Disk usage, budgets and bundle sizes read at a
glance.

```yuhwa
treemap disk "Disk usage" {
  unit: " GB"

  Code
    src: 120
    tests: 40
    docs: 18
  Media
    Photos: 300
    Video
      Raw: 380
      Edited: 140
    Music: 90
  System [#64748b]
    Apps: 160
    Caches: 45
    Logs: 12
  Other: 30
}
```

Indentation builds the tree. A leaf is `Name: value`; a branch is a name with
indented children, and its value is the sum of theirs. Each top-level branch
gets the next colour of the theme's [`series`](../guide/themes#series-colours) and passes it on to its children; `[color]` sets
a colour for a node and everything under it. Values show under the names
when there is room; labels never overflow their rectangle.

## Syntax

| line              | meaning                             |
| ----------------- | ----------------------------------- |
| `Media`           | a branch; its children are indented |
| `Photos: 300`     | a leaf and its value                |
| `System [slate]`  | a branch in a colour                |
| `Logs [red]: 12`  | a leaf in a colour                  |
| `"Q3: sales": 40` | quotes keep `:` `[` `]` in the name |

Values must be 0 or more. Lines starting with `//` are comments.

## Header props

| prop       | values                                     | default     |                                                    |
| ---------- | ------------------------------------------ | ----------- | -------------------------------------------------- |
| `values`   | `show`, `hide`                             | `show`      | the value under each name                          |
| `format`   | `plain`, `thousands`, `compact`, `percent` | `plain`     | `1,234,567`, `1.2M`, or the share of the whole     |
| `decimals` | number                                     | auto        | digits after the point                             |
| `unit`     | text                                       |             | added after the value; `$` `€` `£` `¥` go in front |
| `width`    | px                                         | from `size` | the width of the map                               |
| `height`   | px                                         | from `size` | the height of the map                              |
| `padding`  | px                                         | `3`         | space between a branch's edge and its tiles        |
| `gap`      | px                                         | `2`         | space between neighbouring tiles                   |
| `headers`  | `show`, `hide`                             | `show`      | a branch's name and total above its tiles          |
| `depth`    | number                                     | all         | levels drawn; the last level shows branch totals   |

More `padding` and `gap` give the levels room; `depth: 1` draws only the
top-level boxes, each with its total.

```yuhwa
treemap disk "Disk usage" {
  unit: " GB"
  padding: 8
  gap: 6

  Media
    Photos: 300
    Video
      Raw: 380
      Edited: 140
  Code [#3b82f6]
    src: 120
    tests: 40
}
```

In the editor the map has a corner handle; dragging it writes
`size DX DY` into the `layout { }` block.

## Editing

The visual editor lists every branch and leaf in the sidebar, indented as in
the source. A branch takes a name and a colour, a leaf also a value. Moving a
branch up or down takes everything under it along, as does removing it. `+`
on a branch adds a leaf at its end, and `+ item` adds one at the top level.

## Examples

### A budget

```yuhwa
theme: dusk

treemap budget "Budget" {
  unit: $
  format: compact

  Engineering
    Salaries: 700000
    Tools: 80000
  Marketing
    Ads: 250000
    Events: 90000
  Ops: 120000
}
```

### Shares

```yuhwa
treemap bundle "Bundle" {
  format: percent
  decimals: 0
  width: 420
  height: 220

  react-dom: 130
  app
    routes: 60
    components: 45
    state: 12
  lodash [#f59e0b]: 70
  date-fns: 25
}
```

## From Mermaid

`yuhwa convert` reads `treemap` and `treemap-beta` diagrams. Names, values and
the hierarchy carry over; a `:::class` becomes the class's `fill` colour.

```mermaid
treemap-beta
"Section 1"
    "Leaf 1.1": 12
    "Section 1.2":::hot
      "Leaf 1.2.1": 12
"Section 2"
    "Leaf 2.1": 20
    "Leaf 2.2": 25
classDef hot fill:red;
```

becomes

```yuhwa no-render
treemap treemap {
  Section 1
    Leaf 1.1: 12
    Section 1.2 [#f43f5e]
      Leaf 1.2.1: 12
  Section 2
    Leaf 2.1: 20
    Leaf 2.2: 25
}
```

Other class styles (stroke, text colour) are dropped with a warning. Mermaid's
`valueFormat` lives in the front matter config and is not read; set `format`,
`decimals` and `unit` on the header instead.
