# Org chart

An `orgchart` panel draws who reports to whom. Write one person per line and
indent the people who report to them. yuhwa lays the tree out top-down, joins
each manager to their reports with straight connectors and gives every card
the person's initials.

```yuhwa
orgchart eng "Engineering" {
  Ada Lovelace [role: CEO]
    Grace Hopper [role: CTO, #3b82f6]
      Linus [role: Platform lead]
        Ken
        Dennis
      Margaret [role: Apollo lead]
    Alan [role: Assistant, assistant]
    Barbara [role: CFO]
}
```

Alan is an assistant, so he sits beside Ada's stem instead of in the level
below her.

## Syntax

| line                            | draws                                                    |
| ------------------------------- | -------------------------------------------------------- |
| `Name`                          | a person                                                 |
| an indented line                | a report of the closest line above that is indented less |
| `Name [role: CTO]`              | a muted second line under the name                       |
| `Name [#3b82f6]`                | a coloured card                                          |
| `Name [assistant]`              | an assistant, beside the manager's stem                  |
| `Name [dashed]`                 | a dashed card: a vacancy or a contractor                 |
| `- Name`, `"Name [with] marks"` | a bullet and a quoted name both work                     |

Props combine: `Grace [role: CTO, blue, dashed]`. Quote a role that holds a
comma: `[role: "Head of Sales, EMEA"]`.

Several people at the top level draw a forest, side by side. Indent with
spaces or tabs, but stay consistent: a line whose dedent lands between two
levels is still placed, under the closest line above it that is indented
less, and yuhwa warns about it. An assistant needs a manager, and an
assistant with reports of their own is drawn as a regular report.

A manager whose reports are all leaves, and who has more than `wrap` of them
(4 by default), stacks them in a column on a side rail. Wide teams stay
compact that way.

## Editing

Each person is a part, so the editor can rename, recolour, move, add and
remove people. A new person gets a fresh name (`New person`, `New person 2`,
…), and a new report takes the indentation of its siblings.

Every card is also a handle. Drag a card:

- onto another card, and that person becomes its manager. The card moves with
  everyone under it, indented one level in from the new manager, after the
  manager's other reports. A card can't go onto itself or onto anyone who
  reports to it.
- between its siblings in the same row (or the same stacked column), and it
  moves to that place, again with everyone under it.

Assistants move the same way, with one difference. Drop an assistant onto
another assistant of the same manager, and it takes that place in the list.
Drop it onto any other card, and it becomes that person's assistant. It
keeps `[assistant]`.

While you drag, the chart shows where the card will land. A ghost of the
card follows the pointer. The new manager gets a ring, or a bar marks the
slot among the siblings.

The drop is written into the text, so no layout entry stays behind. A drop
anywhere else changes nothing and leaves the text as it was.

The panel also has a `size` handle at its bottom-right corner.
`eng size by 80 40` spreads the cards 80 wider and 40 taller.

## Examples

### Large teams stack

```yuhwa
orgchart support "Support" {
  wrap: 3

  Rosa [role: Head of support, #14b8a6]
    Night shift [role: Team lead]
      Ivo
      Mae
    Day shift [role: Team lead]
      Ola
      Ben
      Tia
      Sam
      Open role [dashed]
}
```

The night shift has two reports and keeps them side by side. The day shift
has five, more than `wrap: 3`, so they stack.

### Left to right, without avatars

```yuhwa
theme: dusk

orgchart board "Board" {
  direction: right
  avatars: hide

  Chair [role: Board, #8b5cf6]
    CEO [role: Operations]
      CTO
      CFO
    Secretary [assistant]
  Audit committee [role: Independent, dashed]
    External auditor
}
```

Two top-level people make a forest. With `direction: right` the levels run
left to right and the reports of a manager always run down a column.

## Header props

| prop        | values          | default |
| ----------- | --------------- | ------- |
| `wrap`      | a number        | `4`     |
| `direction` | `down`, `right` | `down`  |
| `avatars`   | `show`, `hide`  | `show`  |
