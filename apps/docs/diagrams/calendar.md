# Calendar

A `calendar` panel is a month calendar by default: one grid per month, each
event a chip across the days it covers. `type: heatmap` makes it a
contribution heatmap, like GitHub's.

```yuhwa
calendar team "Team" {
  2026-03-02: Sprint review
  2026-03-09..2026-03-13 [#10b981]: Offsite
  2026-03-11: Board call
  2026-03-20 [#f43f5e]:
  2026-03-26: Release
  2026-04-06..2026-04-10 [#3b82f6]: Hack week
  2026-04-23: Retro
}
```

Weekends are tinted. Overlapping events stack in lanes; a day holds four, and
the rest show as `+N`.

## Syntax

| line                              | means                                    |
| --------------------------------- | ---------------------------------------- |
| `2026-03-02: Sprint review`       | an event on one day                      |
| `2026-03-09..2026-03-13: Offsite` | an event across every day of the range   |
| `2026-03-09 [#10b981]: Offsite`   | an event in its own color                |
| `2026-03-20 [red]`                | a marked day: its square takes the color |

A date that does not exist (`2026-02-30`) or a range that ends before it
starts is skipped with a warning.

## The range

The month view draws whole months, from the first event's month to the last
one's. `from` and `to` pin the range; each takes a day, a month or a quarter
(`to: 2026-06` means the end of June). At most 12 months draw; a longer range
warns.

`columns` sets months per row. Default: up to three in one row, four make two
rows of two, more make rows of three.

```yuhwa
calendar q2 "Q2" {
  from: 2026-04
  to: 2026-06
  columns: 3
  week: sunday

  2026-04-15: Taxes
  2026-05-01..2026-05-03 [#f97316]: Conference
  2026-06-19 [#8b5cf6]:
}
```

## Heatmap

`type: heatmap` reads the text after the colon as a number. Weeks are columns,
weekdays are rows, and a higher value makes a stronger cell.

```yuhwa
calendar commits "Commits" {
  type: heatmap
  from: 2026-01-01
  to: 2026-06-30
  unit: commits

  2026-01-05: 3
  2026-01-06: 5
  2026-01-08 [#f43f5e]: 9
  2026-01-12..2026-01-16: 2
  2026-02-03: 4
  2026-02-17: 7
  2026-03-02..2026-03-06: 1
  2026-03-24: 6
  2026-04-14: 8
  2026-05-05: 2
  2026-05-06: 3
  2026-06-22: 5
}
```

A day written more than once adds up (`2026-01-03: 4` and `2026-01-03: 2`
give 6), and a range adds to each day it covers. When two lines color the same
day, the later wins. A value that is not a number, or is below 0, is skipped
with a warning.

Values use five steps of the theme's accent, from faint to full. The largest
value is full, unless `max` pins the top: every value at or above `max` is
full. The `color` header prop shades the whole calendar in another color, and
`[color]` on a line shades that day.

Without `from` and `to` a heatmap runs from the first to the last day written,
out to whole weeks. A single day shows its month. A range longer than a year
breaks into one row per calendar year. At most three years draw; a longer
range warns. A row under the grid gives the total and a Less to More legend.

```yuhwa
calendar runs "Morning runs" {
  type: heatmap
  unit: km
  color: #10b981
  week: sunday

  2025-01-04: 5
  2025-03-15..2025-03-21: 6
  2025-06-01: 21
  2025-09-10..2025-09-14: 8
  2026-01-11: 10
  2026-02-07..2026-02-09: 4
  2026-04-19: 12
}
```

## Header props

| prop      | values                             | default           |
| --------- | ---------------------------------- | ----------------- |
| `type`    | `month`, `heatmap`                 | `month`           |
| `from`    | a day, month or quarter            | the first day     |
| `to`      | a day, month or quarter (its end)  | the last day      |
| `week`    | `monday`, `sunday`                 | `monday`          |
| `color`   | a color                            | the accent        |
| `columns` | months per row (month view)        | up to 3           |
| `legend`  | `show`, `hide` (heatmap)           | `show`            |
| `unit`    | text, such as `commits` (heatmap)  | none              |
| `max`     | the value of a full cell (heatmap) | the largest value |

A heatmap prop on a month view, or `columns` on a heatmap, has no effect and
warns.

## Editing

Each line is a part: the editor lists its date, text (or value) and color,
moves it, removes it, and adds the day after the last one. Clearing an event's
text turns it into a marked day.

Every entry has two handles:

- `move-N` on the Nth entry's first day: drop it on another day to move the
  entry there, keeping its length.
- `end-N` on its last day: drop it on another day to end the range there; it
  never ends before it starts.

Dragging an entry by its days, or its chip in the month view, changes the date
in its line. A drop on the same day changes nothing, and no `layout` block is
written. A calendar alone in the diagram stays put when dragged by its
background.

The `size` handle at the bottom-right corner grows the days: `team size by 80
40` in the `layout` block.
