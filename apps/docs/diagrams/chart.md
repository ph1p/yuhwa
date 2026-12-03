# Chart

Bar, column, line, pie, donut and radar charts from a list of numbers.

```yuhwa
chart latency "Latency p95" [unit: ms] {
  checkout: 120
  search [green]: 48
  login: 80
}
```

## Syntax

Each line is `label [color]: number`.

| prop   | values                                                               |
| ------ | -------------------------------------------------------------------- |
| `type` | `bar` (default), `column`, `line`, `pie`, `donut`, `radar`           |
| `unit` | appended to every value, e.g. `ms` or `%`; `$`, `€`, `£` go in front |

Bars, columns and lines use the theme accent unless a line sets a colour. Pie and
donut slices cycle through the palette. For small charts inside a node, use the
[card rows](../guide/syntax#cards) `bars`, `spark` and `progress` instead.

A chart has one handle, `size`, at its bottom-right corner. `stats:size 80 40`
makes the plot 80 wider and 40 taller.

## Every type

```yuhwa
panels: grid

chart bar "bar" [type: bar] {
  EU: 46
  US: 31
  APAC: 23
}
chart column "column" [type: column] {
  Mon: 4
  Tue: 7
  Wed: 3
  Thu: 9
  Fri: 2
}
chart line "line" [type: line] {
  Jan: 120
  Feb: 180
  Mar: 160
  Apr: 260
}
chart pie "pie" [type: pie, unit: %] {
  Chrome: 64
  Safari: 19
  Firefox: 9
  Other: 8
}
chart donut "donut" [type: donut, unit: %] {
  TypeScript: 64
  Rust: 21
  CSS: 15
}
```

## Radar

A radar chart compares several series over three or more axes. An `axes:`
line names the spokes, clockwise from the top. Each series line gives one
value per axis, `label [color]: 1, 2, 3`.

```yuhwa
chart skills "Team skills" [type: radar, max: 5] {
  axes: Design, Frontend, Backend, Ops, Data
  Alice [blue]: 5, 4, 2, 3, 2
  Bob: 2, 3, 5, 4, 4
  Chen: 3, 5, 3, 2, 5
}
```

| prop     | values                                                   |
| -------- | -------------------------------------------------------- |
| `min`    | the value at the centre (default 0, or the lowest value) |
| `max`    | the value at the rim (default: the data, rounded up)     |
| `ticks`  | how many grid rings (default 5)                          |
| `grid`   | `circle` (default) or `polygon` rings                    |
| `legend` | `right` (default), `bottom` or `none`                    |

These props only apply to radar charts; other types warn about them.
A series with fewer values than axes gets 0 for the rest, with a warning.
Series without a colour cycle through the palette.

```yuhwa
theme: dusk

chart stack "Framework fit" [type: radar, grid: polygon, ticks: 4, legend: bottom] {
  axes: Speed, "Ease of use", Ecosystem, Docs, Stability, Tooling
  Svelte [orange]: 90, 85, 60, 75, 70, 70
  React [cyan]: 70, 65, 95, 85, 85, 90
}
```

### From Mermaid

`yuhwa convert` turns a Mermaid `radar-beta` diagram into a radar chart:

- `axis a["A"], b` becomes the `axes:` line, with the labels;
- each `curve c["C"]{1, 2, 3}` becomes a series line. A curve written as
  `{a: 1, c: 3}` is put in axis order, with 0 for a missing axis;
- `max`, `min` and `ticks` carry over as props, `graticule polygon` becomes
  `grid: polygon` and `showLegend false` becomes `legend: none`.

Values that are not numbers and unknown axes are dropped, with a warning.

## Examples

### Colours per item

```yuhwa
chart budget "Cloud spend" [type: column, unit: k€] {
  compute: 42
  storage [teal]: 18
  network: 9
  "data transfer" [red]: 27
}
```

### Numbers next to the system

```yuhwa
title: Search
direction: right

web "Web" [blue] -> search "Search API" [blue] -> idx "Index" [cylinder, amber]

chart qps "Queries per second" [type: line] {
  Mon: 820
  Tue: 940
  Wed: 1100
  Thu: 1040
  Fri: 1310
}
```

### A dark dashboard

```yuhwa
theme: midnight
panels: row

chart uptime "Uptime" [type: donut, unit: %] {
  up [green]: 99.9
  down [red]: 0.1
}
chart errors "Errors by service" {
  api [red]: 14
  jobs [amber]: 6
  web: 2
}
```
