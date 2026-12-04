# User journey

A user journey maps how someone feels at each step of a task. A `journey`
panel runs the tasks left to right under coloured section bands. Each task
gets a score from 1 (unhappy) to 5 (happy), drawn as a face on a 1–5 scale,
and a line joins the faces. The people taking part are dots under each task,
with a legend.

```yuhwa
journey day "My working day" {
  section Go to work
    Make tea: 5: Me
    Go upstairs: 3: Me
    Do work: 1: Me, Cat
  section Go home
    Go downstairs: 5: Me
    Sit down: 5: Me
}
```

The body follows the Mermaid `journey` syntax. A `section` line opens a
section, and the task lines under it belong to it. The indentation is only
for reading.

## Syntax

| line                      | draws                                 |
| ------------------------- | ------------------------------------- |
| `section Go to work`      | opens a section                       |
| `section Go home [green]` | a section with its own band colour    |
| `Make tea: 5`             | a task with a score from 1 to 5       |
| `Make tea: 5: Me, Cat`    | a task with its actors                |
| `Make tea [red]: 5: Me`   | a task with its own face colour       |
| `"Pay: card": 2`          | a quoted label, for text with a colon |

A score outside 1 to 5 gives a warning and is clamped. A task without a score
gives a warning and is skipped. Sections without a colour cycle through the
series colours. Each actor gets a colour in order of first appearance.

A journey panel has a `size` handle at its bottom-right corner.
`day:size 80 40` makes it 80 wider and 40 taller. Each task (`t1`, `t2`, …)
has a handle on its face: drag it up or down in the editor to set the score.
Sections and tasks are parts, so the editor can rename, recolour, rescore,
move, add and remove them.

## Examples

### Legend on the right, plain dots

```yuhwa
theme: dusk

journey checkout "Checkout" [legend: right, faces: hide] {
  section Browse [teal]
    Search: 4: Shopper
    Compare prices: 3: Shopper
  section Buy
    Enter address: 2: Shopper
    Pay: 2: Shopper, Support
    Confirmation: 5: Shopper
}
```

### No sections, no legend

```yuhwa
journey onboarding "First day" [legend: none] {
  Sign up: 4: New user
  Verify email: 2: New user
  Invite team [amber]: 3: New user, Admin
  First project: 5: New user
}
```

## Header props

| prop     | values                    | default  |
| -------- | ------------------------- | -------- |
| `legend` | `bottom`, `right`, `none` | `bottom` |
| `faces`  | `show`, `hide`            | `show`   |

## From Mermaid

`yuhwa convert` turns a Mermaid `journey` diagram into this panel. The title,
the sections and the `task: score: actors` lines carry over as written. A
score outside 1 to 5 is clamped, with a warning.
