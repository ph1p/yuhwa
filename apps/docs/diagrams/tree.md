# Tree

A `tree` panel draws a hierarchy: a taxonomy, a site map, a team. Write one
item per line and indent children under their parent.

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

`orgchart` is the same panel for people, with the initials in an avatar on
every card (`avatars: show` by default).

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

Alan is an aside: he sits beside Ada's stem, not in the level below.

## Syntax

| line                            | draws                                                      |
| ------------------------------- | ---------------------------------------------------------- |
| `Name`                          | an item                                                    |
| an indented line                | a child of the closest line above that is indented less    |
| `Name [sub: CTO]`               | a muted second line under the name                         |
| `Name [#3b82f6]`                | a colored card                                             |
| `Name [aside]`                  | an aside, beside the parent's stem (an assistant, a note)  |
| `Name [dashed]`                 | a dashed card: a vacancy, a contractor, anything tentative |
| `- Name`, `"Name [with] marks"` | a bullet and a quoted name both work                       |

Props combine: `Grace [sub: CTO, blue, dashed]`. Quote a `sub` that holds a
comma: `[sub: "Head of Sales, EMEA"]`.

Several top-level items draw a forest, side by side. Indent with spaces or
tabs, consistently. A line whose dedent lands between two levels goes under
the closest line above it that is indented less, with a warning. An aside
needs a parent; an aside with children of its own is drawn as a regular child.

A parent whose children are all leaves, and has more than `wrap` of them (4 by
default), stacks them in a column on a side rail.

## Editing

Each item is a part: the editor can rename, recolor, move, add and remove
items. New items are named `New item`, `New item 2`, …, and a new child takes
its siblings' indentation.

Every card is also a handle. Drag a card:

- onto another card to make that item its parent. The card moves with
  everything under it, after the parent's other children. A card can't go onto
  itself or anything under it.
- between its siblings in the same row (or stacked column) to move it there,
  again with everything under it.

An aside dropped onto another aside of the same parent takes that place in the
list; dropped onto any other card, it becomes that item's aside (it keeps
`[aside]`).

A ghost follows the pointer, and a ring or a bar marks the target. The drop is
written into the text, with no layout entry. A drop anywhere else changes
nothing.

The `size` handle at the bottom-right corner: `eng size by 80 40` spreads the
cards 80 wider and 40 taller.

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

The night shift keeps its two children side by side. The day shift has five,
more than `wrap: 3`, so they stack.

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
to right and a parent's children run down a column.

### Other trees

Use a [mind map](./mindmap) to grow outward from one topic, a
[files panel](./files) for files and folders, and plain nodes and edges in a
[flowchart](./flowchart) when nodes need shapes or extra edges.

## Header props

| prop        | values          | default                                |
| ----------- | --------------- | -------------------------------------- |
| `wrap`      | a number        | `4`                                    |
| `direction` | `down`, `right` | `down`                                 |
| `avatars`   | `show`, `hide`  | `hide` in `tree`, `show` in `orgchart` |
