# Sankey

A sankey diagram shows how much flows from one thing to the next. Each link
is as wide as its value.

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
the furthest node that flows into it. Each node shows its name and its total,
the larger of what flows in and what flows out.

Mermaid rows, `Source,Target,value`, work too. Double-quote a field that
holds commas; `""` is a quote inside it.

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

- `Name [color]` on its own line colors a node. Otherwise nodes cycle through
  the theme's [`series`](../guide/themes#series-colors).
- `A -> B: 5 [red]` colors just that link.
- The same flow written twice adds up.
- A flow that would make a loop is skipped with a warning.

| prop         | values                                                            |
| ------------ | ----------------------------------------------------------------- |
| `links`      | `source` (default), `target`, `gradient`                          |
| `link-color` | one color for every link, instead of `links`                      |
| `align`      | `justify` (default), `left`, `right`, `center`                    |
| `values`     | `show` (default), `hide` the totals                               |
| `unit`       | appended to every total, e.g. `" TWh"`; `$`, `€`, `£` go in front |
| `node-width` | width of the node bars                                            |
| `gap`        | space between nodes in a column                                   |

`justify` puts nodes with no outgoing flow in the last column. `left` and
`right` keep every node as far left or right as it can go. `center` moves a
node with no incoming flow next to its nearest target.

## Editing

The `size` handle at the bottom-right corner: `energy size by 80 40` makes the
diagram 80 wider and 40 taller.

The visual editor lists nodes, then links:

- a node: name (flows follow a rename) and color. Removing it removes its
  flows; `+ link` adds a flow from it to a new node.
- a link: source, target, value, color, and up and down to reorder. A flow
  written on several lines is one link, and setting its value keeps the first
  line only. A change that would close a loop is refused.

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

## From Mermaid

`yuhwa convert` turns a Mermaid `sankey` or `sankey-beta` diagram into a
panel. Each CSV row becomes a flow, the front matter title the panel title,
and links use Mermaid's default, `gradient`.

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

The front matter `sankey` options (`showValues`, `linkColor`,
`nodeAlignment`, `nodeColors`, …) are not read. Set `values`, `links`, `align`
and node colors in yuhwa.
