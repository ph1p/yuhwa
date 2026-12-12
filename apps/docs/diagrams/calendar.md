# Calendar

A `calendar` panel draws days. By default it is a month calendar: one grid per
month, with each event as a chip across the days it covers. With
`type: heatmap` it becomes a contribution heatmap, the grid GitHub shows for
commits.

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

Each line is a day or a range of days, then a colon and the event's text. A bare day with no text is marked.
Weekends are tinted. Events that overlap stack in lanes. A day holds up to
four lanes, and the rest show as `+N`.

## Syntax

| line                              | means                                    |
| --------------------------------- | ---------------------------------------- |
| `2026-03-02: Sprint review`       | an event on one day                      |
| `2026-03-09..2026-03-13: Offsite` | an event across every day of the range   |
| `2026-03-09 [#10b981]: Offsite`   | an event in its own color                |
| `2026-03-20 [red]`                | a marked day: its square takes the color |

A line with a date that does not exist (`2026-02-30`) or a range that ends
before it starts is skipped with a warning.

## The range

The month view draws whole months, from the first event's month to the last
one's. `from` and `to` pin the range. Each takes a day, a month or a quarter
(`to: 2026-06` means the end of June). A month view draws at most 12 months
and warns when the range is longer.

`columns` sets the months per row. Without it, up to three months sit in one
row, four months make two rows of two, and more make rows of three.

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

`type: heatmap` reads the text after the colon as a number and draws a
value per day. Weeks are columns and weekdays are rows. The more a day holds,
the stronger its cell.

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

Month names sit above the column where each month starts, and Mon, Wed and
Fri label the rows. Empty days show as a faint track. The row under the grid
gives the total and a Less to More legend.

A day written more than once adds up: `2026-01-03: 4` and `2026-01-03: 2`
give 6, and a range adds to the days it covers. When two lines color the
same day, the later one wins. A value that is not a number, or is below 0, is
skipped with a warning.

Values are shaded in five steps of the theme's accent, from faint to full.
The largest value in the range is full, unless `max` pins the top of the
scale. Every value at or above `max` is full then. The `color` header prop
shades the whole calendar in another color, and `[color]` on a line shades
that day.

Without `from` and `to` a heatmap runs from the first to the last day
written, out to whole weeks. A single day alone shows its month. A range
longer than a year breaks into one row per calendar year, each with the year
above it. A heatmap draws at most three years and warns when the range is
longer.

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

### A scale with a fixed top

```yuhwa
theme: dusk

calendar pages "On-call pages" {
  type: heatmap
  from: 2026-03
  to: 2026-04
  max: 5
  legend: hide

  2026-03-02: 1
  2026-03-03: 2
  2026-03-11 [#f43f5e]: 8
  2026-03-12: 4
  2026-03-20..2026-03-22: 1
  2026-04-06: 3
  2026-04-28: 5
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

A heatmap prop on a month view, or `columns` on a heatmap, has no effect, and
yuhwa warns about it.

## Editing

Each line is a part, so the editor lists its date, text (or value) and
color, moves it up or down, removes it, and adds the day after the last one.
Clearing an event's text turns it into a marked day.

Every entry also has two handles:

- `move-N` sits on the Nth entry's first day. Drop it on another day and the
  entry moves there, keeping its length.
- `end-N` sits on its last day. Drop it on another day and the range ends
  there; it never ends before it starts.

Grab an entry anywhere on its days, or on its chip in the month view, and drag
it: the date in its line changes. A drop on the day it already has changes
nothing, and no `layout` block is written. A calendar that is alone in the
diagram stays put when dragged by its background.

Both rewrite the date in the source. The `size` handle at the bottom-right
corner grows the days: `team size by 80 40` in the `layout` block.
