# Tree

A `tree` panel draws a hierarchy: a taxonomy, a decision breakdown, a site
map, a team. Write one item per line and indent the items that sit under it.
yuhwa lays the tree out top-down and joins each parent to its children with
straight connectors.

```yuhwa
tree animals "Animals" {
  Animals
    Mammals [sub: warm-blooded]
      Cats
      Dogs
      Whales
    Birds [sub: feathers, #f59e0b]
      Owls
      Penguins
    Reptiles [dashed]
}
```

## Org charts

`orgchart` is the same panel for people. The only difference is that every
card shows the person's initials in an avatar (`avatars: show` by default).

```yuhwa
orgchart eng "Engineering" {
  Ada Lovelace [sub: CEO]
    Grace Hopper [sub: CTO, #3b82f6]
      Linus [sub: Platform lead]
        Ken
        Dennis
      Margaret [sub: Apollo lead]
    Alan [sub: Chief of staff, aside]
    Barbara [sub: CFO]
}
```

Alan is an aside, so he sits beside Ada's stem instead of in the level below
her: the place for an assistant.

## Syntax

| line                            | draws                                                      |
| ------------------------------- | ---------------------------------------------------------- |
| `Name`                          | an item                                                    |
| an indented line                | a child of the closest line above that is indented less    |
| `Name [sub: CTO]`               | a muted second line under the name                         |
| `Name [#3b82f6]`                | a coloured card                                            |
| `Name [aside]`                  | an aside, beside the parent's stem (an assistant, a note)  |
| `Name [dashed]`                 | a dashed card: a vacancy, a contractor, anything tentative |
| `- Name`, `"Name [with] marks"` | a bullet and a quoted name both work                       |

Props combine: `Grace [sub: CTO, blue, dashed]`. Quote a `sub` that holds a
comma: `[sub: "Head of Sales, EMEA"]`.

Several items at the top level draw a forest, side by side. Indent with
spaces or tabs, but stay consistent: a line whose dedent lands between two
levels is still placed, under the closest line above it that is indented
less, and yuhwa warns about it. An aside needs a parent, and an aside with
children of its own is drawn as a regular child.

A parent whose children are all leaves, and who has more than `wrap` of them
(4 by default), stacks them in a column on a side rail. Wide levels stay
compact that way.

## Editing

Each item is a part, so the editor can rename, recolour, move, add and remove
items. A new item gets a fresh name (`New item`, `New item 2`, …), and a new
child takes the indentation of its siblings.

Every card is also a handle. Drag a card:

- onto another card, and that item becomes its parent. The card moves with
  everything under it, indented one level in from the new parent, after the
  parent's other children. A card can't go onto itself or onto anything under
  it.
- between its siblings in the same row (or the same stacked column), and it
  moves to that place, again with everything under it.

Asides move the same way, with one difference. Drop an aside onto another
aside of the same parent, and it takes that place in the list. Drop it onto
any other card, and it becomes that item's aside. It keeps `[aside]`.

While you drag, the chart shows where the card will land. A ghost of the card
follows the pointer. The new parent gets a ring, or a bar marks the slot among
the siblings.

The drop is written into the text, so no layout entry stays behind. A drop
anywhere else changes nothing and leaves the text as it was.

The panel also has a `size` handle at its bottom-right corner.
`eng size by 80 40` spreads the cards 80 wider and 40 taller.

## Examples

### Large teams stack

```yuhwa
orgchart support "Support" {
  wrap: 3

  Rosa [sub: Head of support, #14b8a6]
    Night shift [sub: Team lead]
      Ivo
      Mae
    Day shift [sub: Team lead]
      Ola
      Ben
      Tia
      Sam
      Open role [dashed]
}
```

The night shift has two children and keeps them side by side. The day shift
has five, more than `wrap: 3`, so they stack.

### Left to right

```yuhwa
theme: dusk

tree board "Board" {
  direction: right

  Chair [sub: Board, #8b5cf6]
    CEO [sub: Operations]
      CTO
      CFO
    Secretary [aside]
  Audit committee [sub: Independent, dashed]
    External auditor
}
```

Two top-level items make a forest. With `direction: right` the levels run left
to right and the children of a parent always run down a column.

### Other trees

Other trees have their own panels: a [mind map](./mindmap) grows outward from
one topic, and a [files panel](./files) draws files and folders. For a tree
whose nodes need shapes or extra edges, write plain nodes and edges and let
the [flowchart](./flowchart) layout place them.

## Header props

| prop        | values          | default                                |
| ----------- | --------------- | -------------------------------------- |
| `wrap`      | a number        | `4`                                    |
| `direction` | `down`, `right` | `down`                                 |
| `avatars`   | `show`, `hide`  | `hide` in `tree`, `show` in `orgchart` |
