# Wardley map

A Wardley map lays out the value chain behind a user need. Height shows how
visible a component is to the user. The left-to-right position shows how far
it has evolved, from genesis to commodity.

```yuhwa
wardley tea "Tea shop" {
  anchor Business [0.95, 0.63]
  anchor Public [0.95, 0.78]
  component Cup of Tea [0.79, 0.61]
  component Cup [0.73, 0.78]
  component Tea [0.63, 0.81]
  component Hot Water [0.52, 0.80]
  component Water [0.38, 0.82]
  component Kettle [0.43, 0.35] (build)
  component Power [0.1, 0.7] [amber]
  Business -> Cup of Tea
  Public -> Cup of Tea
  Cup of Tea -> Cup
  Cup of Tea -> Tea
  Cup of Tea -> Hot Water
  Hot Water -> Water
  Hot Water -> Kettle
  Kettle -> Power
  evolve Kettle 0.62
  evolve Power 0.89
  note Standardising power allows kettles to evolve faster [0.3, 0.49]
}
```

The body follows the [Online Wardley Maps](https://onlinewardleymaps.com) and
Mermaid `wardley-beta` syntax. Every place is `[visibility, evolution]`, with
both values from 0 to 1. A visibility of 1 is at the top, where the user
sees it. An evolution of 1 is on the right, at commodity.

## Syntax

| line                          | draws                                                                   |
| ----------------------------- | ----------------------------------------------------------------------- |
| `anchor Name [v, e]`          | a user or need, in bold without a circle                                |
| `component Name [v, e]`       | a component                                                             |
| `market Name [v, e]`          | a market, a circle with three dots                                      |
| `A -> B`                      | a value-chain link: A depends on B                                      |
| `A -.-> B`                    | a dashed link                                                           |
| `A +> B`, `A +< B`, `A +<> B` | a flow, with an arrow at B, at A or at both                             |
| `A +'label'> B`               | a labelled flow                                                         |
| `A -> B; label`               | a link with a label                                                     |
| `evolve Name 0.8`             | a red arrow to where the component is heading                           |
| `pipeline Name`               | a box under Name. Indented `component X [e]` lines fill it              |
| `pipeline Name [lo, hi]`      | an empty box from evolution `lo` to `hi`                                |
| `note text [v, e]`            | a note                                                                  |
| `accelerator text [v, e]`     | a force pushing towards commodity                                       |
| `deaccelerator text [v, e]`   | a force holding evolution back                                          |
| `annotation 1,[v, e] text`    | a numbered marker. Write several places as `1,[[v, e], [v, e]]`         |
| `annotations [v, e]`          | where the annotation list goes. Without it, the list goes under the map |
| `evolution A -> B -> C -> D`  | renames the stages. `B@0.4` sets where a stage ends                     |

Names may contain spaces. Quote a name that holds `[`, `]` or `"`. After the
coordinates, a component takes the following, in any order:

- decorators: `(build)` triangle, `(buy)` diamond, `(outsource)` square,
  `(market)`, and `(inertia)`, a bar on the side it would evolve towards;
- `label [dx, dy]`, which moves its label by that many pixels;
- a trailing `[color]`.

The default stages are Genesis, Custom built, Product (+rental) and Commodity
(+utility). They end at 0.174, 0.4, 0.7 and 1, as on Simon Wardley's maps.

## Options

Header props change how the map looks:

| prop         | values           | does                                             |
| ------------ | ---------------- | ------------------------------------------------ |
| `grid`       | `show`, `none`   | the dashed lines between the stages              |
| `components` | `ring`, `filled` | components as rings (default) or filled dots     |
| `x-label`    | text, `none`     | the evolution axis title (default Evolution)     |
| `y-label`    | text, `none`     | the value chain axis title (default Value chain) |

```yuhwa
wardley ops "Platform" [grid: none, components: filled, x-label: Maturity, y-label: none] {
  anchor Developer [0.95, 0.5]
  component Deploys [0.7, 0.55]
  component Cluster [0.35, 0.72]
  Developer -> Deploys
  Deploys -> Cluster
  evolve Deploys 0.75
}
```

## Editing

A map has one handle per component and one `size` handle at its bottom-right
corner. Dragging a component writes its new coordinates into the body, and so
does dragging a note, an accelerator or deaccelerator, or the ghost an `evolve`
points at. `tea:size 80 40` makes the map 80 wider and 40 taller.

The visual editor lists every part of the map in the sidebar:

- a component or anchor: its name (links, evolves and pipelines follow a
  rename), anchor or component, visibility, evolution, where it evolves to,
  the decorators, a pipeline under it and its colour. Removing one also
  removes its links and evolves; `+ component` adds one to its pipeline;
- a link: its style (line, dashed or a flow) and its label;
- a note or force: its text, place and direction; an annotation: its text;
- the stages, written as an `evolution` line.

`+ component` under the list adds a component in the middle of the map.

## Examples

### Build, buy or outsource

```yuhwa
wardley shop "Online shop" {
  anchor Customer [0.96, 0.55]
  component Storefront [0.82, 0.5] (build) [teal]
  component Payments [0.6, 0.78] (buy)
  component Search [0.55, 0.42] (build)
  component Fulfilment [0.35, 0.62] (outsource)
  component Hosting [0.12, 0.9]
  Customer -> Storefront
  Storefront -> Payments
  Storefront -> Search
  Storefront -> Fulfilment
  Search -> Hosting
  Payments -> Hosting
  evolve Search 0.6
  accelerator Open source search [0.3, 0.3]
}
```

### Pipelines, flows and annotations

```yuhwa
theme: dusk

wardley media "Video platform" {
  evolution Concept -> Emerging@0.35 -> Good -> Best@1
  anchor Viewer [0.95, 0.7]
  component Player [0.78, 0.68]
  component Encoding [0.5, 0.45] (inertia)
  component Storage [0.2, 0.85]
  market CDN [0.32, 0.8]
  Viewer -> Player
  Player -> Encoding; per title
  Player +'streams'> CDN
  Encoding -> Storage
  pipeline Encoding
    component Software [0.35]
    component Hardware [0.6]
  annotation 1,[0.55, 0.3] Hardware encoders are a cost sink
  annotation 2,[[0.3, 0.88], [0.2, 0.93]] Commodity
}
```

## Header props

A Wardley map takes no header props: write everything in the body. Use the
panel title for the map title and the `size` handle for its size.

## From Mermaid

`yuhwa convert` turns a Mermaid `wardley-beta` diagram into this panel.
Statements carry over as written, except for these:

- `pipeline X { … }` becomes `pipeline X` with indented components, because
  a `}` line closes a yuhwa panel.
- `size [w, h]` and `style` are dropped, with a warning.
- trend lines (`A -.- (x, y)`) are dropped, with a warning.
