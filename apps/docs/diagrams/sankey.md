# Sankey

A sankey diagram shows how much flows from one thing to the next: energy
from sources to uses, money from income to spending, visitors from page to
page. Each link is as wide as its value.

```yuhwa
sankey energy "Energy" {
  unit: " TWh"

  Coal -> Electricity: 40
  Gas -> Electricity: 25
  Gas -> Heat: 18
  Solar -> Electricity: 12
  Electricity -> Homes: 30
  Electricity -> Industry: 32
  Electricity -> Losses: 15
  Heat -> Homes: 18
}
```

## Syntax

A flow is `Source -> Target: value`. Nodes come from the flows: a node with
no incoming flow starts on the left, and each node sits one column right of
the furthest node that flows into it. Nodes in a column stack from top to
bottom, ordered so that links cross as little as possible. Each node shows its
name and its total, the larger of what flows in and what flows out.

Rows as in Mermaid, `Source,Target,value`, work too. A field in double quotes
can hold commas, and `""` is a quote inside it.

```yuhwa no-code
sankey budget "Budget" {
  links: gradient

  Salary,Budget,4200
  "Rent, shares",Budget,600
  Budget,Housing,1500
  Budget,Food,700
  Budget,Savings,1200
  Budget,Other,1400
  Savings [#10b981]
}
```

- `Name [color]` on a line of its own colours a node. Nodes cycle through the
  theme's [`series`](../guide/themes#series-colours) otherwise.
- `A -> B: 5 [red]` colours just that link.
- The same flow written twice adds up.
- A flow that would make a loop is skipped with a warning.

| prop         | values                                                            |
| ------------ | ----------------------------------------------------------------- |
| `links`      | `source` (default), `target`, `gradient`                          |
| `link-color` | one colour for every link, instead of `links`                     |
| `align`      | `justify` (default), `left`, `right`, `center`                    |
| `values`     | `show` (default), `hide` the totals                               |
| `unit`       | appended to every total, e.g. `" TWh"`; `$`, `€`, `£` go in front |
| `node-width` | width of the node bars                                            |
| `gap`        | space between nodes in a column                                   |

`justify` puts nodes with no outgoing flow in the last column. `left` keeps
every node as far left as it can go, `right` as far right, and `center` moves
a node with no incoming flow to the column just before its nearest target.

## Editing

A sankey has one handle, `size`, at its bottom-right corner. `energy size by 80
40` makes the diagram 80 wider and 40 taller.

The visual editor lists the nodes and then the links in the sidebar:

- a node: its name (every flow follows a rename) and its colour. Removing a
  node removes its flows too; `+ link` adds a flow from it to a new node;
- a link, named `Source -> Target`: its source, target, value and colour, and
  up and down to change the order of the flows. A flow written on several
  lines is one link: setting its value keeps the first line only. A change
  that would close a loop is refused.

`+ link` under the list adds a flow from the last target to a new node.

## Examples

### Website visits

```yuhwa
theme: dusk

sankey visits "Visits" {
  links: target
  align: left

  Search -> Landing: 520
  Social -> Landing: 230
  Ads -> Pricing: 180
  Landing -> Pricing: 310
  Landing -> Docs: 260
  Landing -> Exit: 180
  Pricing -> Signup: 140 [#10b981]
  Pricing -> Exit: 350
  Docs -> Signup: 90
  Signup [#10b981]
  Exit [#64748b]
}
```

### One colour for every link

```yuhwa
sankey team "Where the week goes" {
  link-color: #64748b
  unit: h
  gap: 14

  Week -> Meetings: 9
  Week -> Building: 22
  Week -> Support: 6
  Building -> Features: 15
  Building -> Fixes: 7
}
```

## From Mermaid

`yuhwa convert` turns a Mermaid `sankey` (or `sankey-beta`) diagram into a
sankey panel. Each CSV row becomes a flow, the front matter title becomes the
panel title, and links use `gradient`, Mermaid's default.

```text
---
title: Energy
---
sankey-beta
Coal,Electricity,40
Gas,Electricity,25
Electricity,Homes,65
```

```yuhwa no-render
sankey energy "Energy" {
  links: gradient

  Coal -> Electricity: 40
  Gas -> Electricity: 25
  Electricity -> Homes: 65
}
```

The `sankey` options in the front matter config (`showValues`, `linkColor`,
`nodeAlignment`, `nodeColors`, …) are not read: set `values`, `links`,
`align` and the node colours in yuhwa instead.
