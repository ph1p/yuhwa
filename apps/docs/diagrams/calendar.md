# Calendar

A `calendar` panel draws a value per day as a contribution heatmap, the grid
GitHub shows for commits. Weeks are columns and weekdays are rows. The more a
day holds, the stronger its cell.

```yuhwa
calendar commits "Commits" [from: 2026-01-01, to: 2026-06-30, unit: commits] {
  2026-01-05: 3
  2026-01-06: 5
  2026-01-08 [red]: 9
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

Each line is a day and its value. Month names sit above the column where each
month starts, and Mon, Wed and Fri label the rows. Empty days show as a faint
track. The row under the grid gives the total and a Less to More legend.

## Syntax

| line                        | means                                      |
| --------------------------- | ------------------------------------------ |
| `2026-01-03: 4`             | the day has a value of 4                   |
| `2026-01-04 [red]: 7`       | a day in its own colour                    |
| `2026-02-10..2026-02-14: 2` | every day from the 10th to the 14th gets 2 |

A day written more than once adds up: `2026-01-03: 4` and `2026-01-03: 2`
give 6, and a range adds to the days it covers. When two lines colour the
same day, the later one wins.

Values are shaded in five steps of the theme's accent, from faint to full.
The largest value in the range is full, unless `max` pins the top of the
scale. Every value at or above `max` is full then. The `color` header prop
shades the whole calendar in another colour, and `[color]` on a line shades
that day.

A line with a date that does not exist (`2026-02-30`), a value that is not a
number, or a range that ends before it starts is skipped with a warning.

## The range

`from` and `to` pin the days drawn. Each takes a day, a month or a quarter
(`to: 2026-06` means the last day of June). Without them the calendar runs
from the first to the last day written, out to whole weeks. A single day
alone shows its month.

A range longer than a year breaks into one row per calendar year, each with
the year above it. A calendar draws at most three years and warns when the
range is longer.

```yuhwa
calendar runs "Morning runs" [unit: km, color: green, week: sunday] {
  2025-01-04: 5
  2025-03-15..2025-03-21: 6
  2025-06-01: 21
  2025-09-10..2025-09-14: 8
  2026-01-11: 10
  2026-02-07..2026-02-09: 4
  2026-04-19: 12
}
```

## Examples

### A scale with a fixed top

```yuhwa
theme: dusk

calendar pages "On-call pages" [from: 2026-03, to: 2026-04, max: 5, legend: hide] {
  2026-03-02: 1
  2026-03-03: 2
  2026-03-11 [red]: 8
  2026-03-12: 4
  2026-03-20..2026-03-22: 1
  2026-04-06: 3
  2026-04-28: 5
}
```

### One day

```yuhwa
calendar launch "Launch" {
  2026-05-14: 1
}
```

## Header props

| prop     | values                             | default           |
| -------- | ---------------------------------- | ----------------- |
| `from`   | a day, month or quarter            | the first day     |
| `to`     | a day, month or quarter (its end)  | the last day      |
| `week`   | `monday`, `sunday`                 | `monday`          |
| `legend` | `show`, `hide`                     | `show`            |
| `unit`   | text, such as `commits`            | none              |
| `color`  | a colour                           | the accent        |
| `max`    | a number: the value of a full cell | the largest value |

## Editing

A calendar has one `size` handle at its bottom-right corner.
`commits:size 80 40` in the `layout` block makes the cells larger. Each line
is a part, so the editor lists its date, value and colour, moves it up or
down, removes it, and adds the day after the last one.
