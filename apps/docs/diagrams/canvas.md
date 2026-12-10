# Canvas

A `canvas` panel draws a one-page planning grid: a business model canvas, a
lean canvas or a SWOT analysis. Each block of the grid holds your items as
notes. A block you leave out is still drawn, empty, with its guiding question.

```yuhwa
canvas bmc "Coffee subscription" {
  partners
    - Roasters
    - Logistics provider
  activities
    - Sourcing beans
  resources
    - Barista network
  value [#f59e0b]
    - Fresh coffee every week
    - Curated by baristas
  relationships
    - Tasting notes newsletter
  channels
    - Web shop
  segments
    - Remote workers
    - Coffee enthusiasts
  costs
    - Beans and packaging
    - Shipping
  revenue
    - Monthly subscription
    - Gift boxes
}
```

`type` picks the blocks and the layout:

- `business` (the default) has the nine blocks of the business model canvas:
  five columns on top, costs and revenue below.
- `lean` has the nine blocks of the Lean Canvas.
- `swot` is a 2×2 of strengths, weaknesses, opportunities and threats, tinted
  green, red, blue and amber.

## Syntax

| line                                       | draws                                 |
| ------------------------------------------ | ------------------------------------- |
| `partners`, `Key Partners`, `key-partners` | opens a block, in any case            |
| `value [#f59e0b]`                          | colours a block                       |
| `value: What do we promise?`               | replaces the block's guiding question |
| `"Item"`, `Item` or `- Item`               | an item in the block above it         |
| `Item [red]`                               | a coloured item                       |

A quoted line or a `- ` bullet is always an item, even when it reads like a
block name. A block name that the canvas type does not have, such as `problem`
in a SWOT, gives a warning, and the items under it are dropped.

## Blocks

| type       | block                                                                | also written as                     |
| ---------- | -------------------------------------------------------------------- | ----------------------------------- |
| `business` | `key partners`                                                       | `partners`                          |
|            | `key activities`                                                     | `activities`                        |
|            | `key resources`                                                      | `resources`                         |
|            | `value propositions`                                                 | `value`                             |
|            | `customer relationships`                                             | `relationships`                     |
|            | `channels`                                                           | `channel`                           |
|            | `customer segments`                                                  | `segments`, `customers`             |
|            | `cost structure`                                                     | `costs`, `cost`                     |
|            | `revenue streams`                                                    | `revenue`, `revenues`               |
| `lean`     | `problem`                                                            | `problems`                          |
|            | `solution`                                                           | `solutions`                         |
|            | `key metrics`                                                        | `metrics`                           |
|            | `unique value proposition`                                           | `uvp`, `value proposition`, `value` |
|            | `unfair advantage`                                                   | `advantage`                         |
|            | `channels`, `customer segments`, `cost structure`, `revenue streams` | as above                            |
| `swot`     | `strengths`, `weaknesses`, `opportunities`, `threats`                | the singular                        |

A panel written as `bmc id {` or `swot id {` gives a warning that suggests
the `canvas` header to write instead.

## Hints

Each block shows a guiding question under its name, such as _Who are our key
partners and suppliers?_. By default (`hints: auto`) the hint shows on an
empty block, or on a block with its own text (`value: …`). `hints: show`
shows every hint, and `hints: hide` none.

## Editing

A canvas has a `size` handle at its bottom-right corner. `bmc size by 80 40`
makes it 80 wider and 40 taller.

Each note has a handle at its centre. Dropping a note moves its item to that
place in the block under it, in its own block or another one. Dropped on a
block not written in the body yet, the note adds that block's line too, unless
a line of the body has a trailing comment: then the drop stays in the `layout`
block.

Blocks and items are parts: the editor can recolour them, edit a block's hint,
add an item to a block, and edit, reorder, remove or move an item to another
block. A new item text that would read as a block line, a comment or a colour
is written in quotes.

## Examples

### Lean canvas

```yuhwa
canvas lean "Acme lean canvas" {
  type: lean

  problem
    - Slow onboarding
    - Pricing unclear [#f43f5e]
  solution
    "Guided setup"
    "Simple plans"
  metrics
    - Weekly active teams
  uvp [#8b5cf6]
    - Ship your first report in five minutes
  advantage
  channels
    - Content marketing
  customer segments: Small agencies
    - Freelancers
  costs
    - Hosting
  revenue
    - Per-seat pricing
}
```

### SWOT

```yuhwa
canvas product "Product SWOT" {
  type: swot
  hints: show

  strengths
    - Loyal users
    - Fast release cadence
  weaknesses
    - Small sales team
  opportunities
    - Enterprise plans
  threats
    - New competitors [#f43f5e]
}
```

## Header props

| prop    | values                     | default    |
| ------- | -------------------------- | ---------- |
| `type`  | `business`, `lean`, `swot` | `business` |
| `hints` | `auto`, `show`, `hide`     | `auto`     |
