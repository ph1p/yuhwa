# User journey

A user journey maps how someone feels at each step of a task. A `journey`
panel runs the tasks left to right under coloured section bands. Each task
gets a score from 1 (unhappy) to 5 (happy), drawn as a face on a 1–5 scale,
and a line joins the faces. The people taking part are dots under each task,
with a legend.

```yuhwa
journey day "My working day" {
  --- Go to work ---
  Make tea: 5 by Me
  Go upstairs: 3 by Me
  Do work: 1 by Me, Cat
  --- Go home ---
  Go downstairs: 5 by Me
  Sit down: 5 by Me
}
```

A `--- Name ---` line opens a section, and the task lines under it belong
to it. Each task is its label, a colon, the score, then `by` and the actors.

## Syntax

| line                          | draws                                 |
| ----------------------------- | ------------------------------------- |
| `--- Go to work ---`          | opens a section                       |
| `--- Go home [#10b981] ---`   | a section with its own band colour    |
| `Make tea: 5`                 | a task with a score from 1 to 5       |
| `Make tea: 5 by Me, Cat`      | a task with its actors                |
| `Make tea [#f43f5e]: 5 by Me` | a task with its own face colour       |
| `"Pay: card": 2`              | a quoted label, for text with a colon |

A score outside 1 to 5 gives a warning and is clamped. A task without a score
gives a warning and is skipped. Sections without a colour cycle through the
theme's [`series`](../guide/themes#series-colours). Each actor gets a colour in order of first appearance.

A journey panel has a `size` handle at its bottom-right corner.
`day size by 80 40` makes it 80 wider and 40 taller. Each task (`t1`, `t2`, …)
has a handle on its face: drag it up or down in the editor to set the score.
Sections and tasks are parts, so the editor can rename, recolour, rescore,
move, add and remove them.

## Examples

### Legend on the right, plain dots

```yuhwa
theme: dusk

journey checkout "Checkout" {
  legend: right
  faces: hide

  --- Browse [#14b8a6] ---
  Search: 4 by Shopper
  Compare prices: 3 by Shopper
  --- Buy ---
  Enter address: 2 by Shopper
  Pay: 2 by Shopper, Support
  Confirmation: 5 by Shopper
}
```

### No sections, no legend

```yuhwa
journey onboarding "First day" {
  legend: none

  Sign up: 4 by New user
  Verify email: 2 by New user
  Invite team [#f59e0b]: 3 by New user, Admin
  First project: 5 by New user
}
```

## Header props

| prop     | values                    | default  |
| -------- | ------------------------- | -------- |
| `legend` | `bottom`, `right`, `none` | `bottom` |
| `faces`  | `show`, `hide`            | `show`   |

## From Mermaid

`yuhwa convert` turns a Mermaid `journey` diagram into this panel. The title,
the sections become `--- Name ---` lines and `task: score: actors` becomes
`task: score by actors`. A score outside 1 to 5 is clamped, with a warning.
