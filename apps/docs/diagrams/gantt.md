# Gantt

A Gantt chart lays a plan out over time: tasks with dates or dependencies,
sections, milestones and a line for today.

```yuhwa
gantt plan "Q1 plan" {
  today: 2025-01-20

  --- Design ---
  research "User research": 5d from 2025-01-06
  wireframes [#3b82f6, done]: 4d after research
  review [milestone]: after wireframes
  --- Build ---
  api "Build API" [#10b981, active]: 2w from 2025-01-15
  ui [crit]: 10d after wireframes, api
  launch [milestone]: 2025-02-14
}
```

A task is `id "Label" [props]: start, length`, or with the props at the end,
`id "Label": start, length [props]`. The start is a date
(`2025-01-06`, `2025-01-06 14:00`), a month (`2025-03`), a quarter (`2025-Q2`)
or `after a b`, the latest end of those tasks. Leave it out and the task starts
where the one above ends. The length is `3h`, `5d`, `2w`, `3mo`, `2q`, `1y` or
an end date; months, quarters and years follow the calendar. Dependency arrows
are drawn for you, and a cycle or an unknown task gets a warning instead of a
wrong chart.

| task prop                  | result                      |
| -------------------------- | --------------------------- |
| a colour, like `[#10b981]` | bar colour                  |
| `done`                     | muted bar and a ✓           |
| `active`                   | the open work is striped    |
| `crit`                     | red outline                 |
| `milestone`                | a diamond, no length        |
| `progress: 60%`            | fills that share of the bar |
| `owner: ana`               | a note after the bar        |
| `arrows: hide`             | no `after` arrows into it   |

Not every task depends on another. Give it a date and it stands alone. To
draw an arrow without changing any dates, write a link line: `api -> mobile`,
or `editor mobile -> ga` for several at once.

In the visual editor, select the chart to edit it in the sidebar. Tasks are
listed under their sections. A task's start and end have date pickers. You can
also set the tasks it waits for (`after`), its length, the flags, progress,
owner and arrows. The arrow buttons move a task up or down, past a section
line too. A section can be renamed, recoloured or removed, and "+ task" adds a
task to it or to the end of the chart. The header's `today` option has a date
picker with a "now" toggle. Edits keep the comments in the body.

`--- Section ---` (or `section Name`) starts a group of rows, with a summary
bar over its tasks when it has two or more. `--- Build [teal] ---` colours the section and every task
in it that has no colour of its own.

| header prop | values                                                        |
| ----------- | ------------------------------------------------------------- |
| `today`     | a date or `now`: a marker line with a tag                     |
| `scale`     | `day`, `week`, `month`, `quarter` or `year` (default: fits)   |
| `bars`      | `soft` (default), `solid`, `outline` or `thin`                |
| `labels`    | `left` (a label column, default) or `bar` (names on the bars) |
| `notes`     | `length` (default), `dates` or `none`: what a bar says        |
| `density`   | `compact`, `normal` or `loose` row height                     |
| `arrows`    | `elbow` (default), `curved` or `hide` (links still draw)      |
| `rows`      | `striped` (default) or `plain`                                |
| `grid`      | `show` (default) or `none`: the tick lines                    |
| `summary`   | `auto` (default: 2+ tasks), `show` or `hide`: section bars    |
| `weekends`  | `show` shades Saturdays and Sundays                           |

Elbow arrows run along the gap between rows, so they never cross a label.
A label that does not fit on its bar goes after it.

```yuhwa
gantt release "Release 2.0" {
  today: 2025-01-20
  bars: solid
  labels: bar
  notes: dates
  density: compact

  --- Design [#8b5cf6] ---
  research "User research" [progress: 100%]: 5d from 2025-01-06
  wireframes [done]: 4d after research
  --- Build [#14b8a6] ---
  api "Build API" [active, progress: 60%, owner: ana]: 2w from 2025-01-15
  ui "UI" [crit]: 10d after wireframes, api
  launch [milestone]: after ui
}
```

## Examples

### A sprint by day

```yuhwa
gantt sprint "Sprint 12" {
  scale: day
  weekends: show
  today: 2025-03-12

  --- Backend [#3b82f6] ---
  schema "Schema": 2d from 2025-03-10
  api "Endpoints": 3d after schema
  --- Frontend [#ec4899] ---
  ui "Screens": 4d from 2025-03-11
  e2e "E2E tests" [crit]: 2d after api, ui
  demo [milestone]: after e2e
}
```

### A roadmap by quarter

Quarters as dates and lengths, a link from the API to the mobile app, and SDK
work that follows the API without an arrow.

```yuhwa
gantt roadmap "Product roadmap 2026" {
  scale: quarter
  today: 2026-05-15
  labels: bar
  bars: solid

  --- Platform [#3b82f6] ---
  auth "SSO and roles": 1q from 2026-Q1
  api "Public API v2": 2q after auth
  sdk "SDKs" [arrows: hide]: 3mo after api
  --- Product [#8b5cf6] ---
  editor "New editor": 5mo from 2026-02
  mobile "Mobile app": 2q from 2026-Q3
  ga [milestone]: 2026-12-01
  --- Growth [#14b8a6] ---
  pricing "Usage pricing": 1q from 2026-Q2
  partners "Partner program": 1q from 2026-Q4
  api -> mobile
  editor mobile -> ga
}
```

### A quarter by month

```yuhwa
theme: midnight

gantt q2 "Q2" {
  scale: month
  bars: outline
  arrows: curved

  research "Research" [done]: 3w from 2025-04-01
  design "Design": 4w after research
  build "Build" [active, progress: 30%]: 6w after design
  launch [milestone]: after build
}
```
