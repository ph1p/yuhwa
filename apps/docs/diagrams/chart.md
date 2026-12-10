# Chart

Bar, column, line, area, pie, donut, funnel, pyramid, waterfall, radar,
heatmap, scatter, gauge, bullet, histogram and box plot charts from a list of
numbers.

```yuhwa
chart latency "Latency p95" {
  unit: ms

  checkout: 120
  search [#10b981]: 48
  login: 80
}
```

## Syntax

Each line is `label [color]: number`. Bar, column, line and area charts can
also plot [several series](#several-series), and radar, heatmap and scatter
charts always take a list of values per line. Gauges and bullets take a value
and an optional target, and histograms and box plots a list of samples.

| prop     | values                                                                                                                                                                |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `type`   | `bar` (default), `column`, `line`, `area`, `pie`, `donut`, `funnel`, `pyramid`, `waterfall`, `radar`, `heatmap`, `scatter`, `gauge`, `bullet`, `histogram`, `boxplot` |
| `unit`   | appended to every value, e.g. `ms` or `%`; `$`, `€`, `£` go in front                                                                                                  |
| `min`    | the low end of the scale: series, radar, heatmap, gauge, bullet, histogram and box plot                                                                               |
| `max`    | the high end of the scale: series, radar, heatmap, gauge, bullet, histogram and box plot                                                                              |
| `ticks`  | about how many axis steps (default 5): series, radar, scatter, bullet, histogram, box plot                                                                            |
| `legend` | `right`, `bottom` (default for series) or `none`: series, radar and histogram charts                                                                                  |
| `stack`  | piles the series instead of grouping them: multi-series bar, column and area charts                                                                                   |
| `grid`   | `circle` (default) or `polygon`: radar only                                                                                                                           |
| `bins`   | about how many bars (default: the square root of the sample count): histogram only                                                                                    |

A prop on a type it does nothing for gets a warning.

Bars, columns, lines and areas use the theme accent unless a line sets a colour.
Pie, donut, funnel and pyramid slices, and series without a colour, cycle through the
theme's [`series`](../guide/themes#series-colours). For small charts inside a node, use the
[card rows](../guide/syntax#cards) `bars`, `spark` and `progress` instead.

The `size` handle sits at a chart's bottom-right corner. `stats size by 80 40`
makes the plot 80 wider and 40 taller.

Every value has a handle too, except in pie, donut, heatmap and histogram
charts:

- a bar's end, a column's top, or a point of a line or area;
- a funnel stage's right edge, or a pyramid level's bottom edge;
- a waterfall bar's end (totals follow from the changes before them);
- a radar dot, which moves along its spoke;
- a scatter point, which moves in both directions;
- a gauge's or bullet's value and target;
- a box plot's median, which moves the whole box: dropping it shifts every
  sample of that line by the same amount.

Dragging one previews the new value, and dropping it writes the number into
the item's line. Only that number changes: the label, colour and comments
stay. The handle of item 2 is `i2`, and the handle of the third value of
series 2 is `i2v3`.

A histogram has a `bins` handle on the right edge of its first bar. Dragging
it right widens the bins, so there are fewer bars; dragging it left narrows
them. The drop writes the `bins` setting into the chart's header.

## Editing

The visual editor lists every item in the sidebar, with its label, value and
colour. Items move up and down, and `+ item` adds one at the end. In a
series, radar, heatmap or scatter chart the first entry is the `axes:` line,
and each series has one number per axis; a scatter point has `x`, `y` and an
optional `size`, and a gauge or bullet a `value` and an optional `target`. A
histogram or box plot line edits its samples as one list, `values`. Renaming, reordering or adding axes there keeps each series' values with
their axis, and a new axis starts at 0.

## Every type

```yuhwa
panels: grid

chart bar "bar" {
  type: bar

  EU: 46
  US: 31
  APAC: 23
}
chart column "column" {
  type: column

  Mon: 4
  Tue: 7
  Wed: 3
  Thu: 9
  Fri: 2
}
chart line "line" {
  type: line

  Jan: 120
  Feb: 180
  Mar: 160
  Apr: 260
}
chart area "area" {
  type: area

  Jan: 120
  Feb: 180
  Mar: 160
  Apr: 260
}
chart pie "pie" {
  type: pie
  unit: %

  Chrome: 64
  Safari: 19
  Firefox: 9
  Other: 8
}
chart donut "donut" {
  type: donut
  unit: %

  TypeScript: 64
  Rust: 21
  CSS: 15
}
```

## Several series

Bar, column, line and area charts plot several series when an `axes:` line
names the categories. Each series line then gives one value per category,
`label [color]: 1, 2, 3`, and a legend names the series. Series sit side by
side; `stack` piles them up instead.

```yuhwa
panels: row

chart sales "Sales by region" {
  type: column
  unit: k

  axes: Q1, Q2, Q3, Q4
  North [#3b82f6]: 12, 15, 18, 21
  South: 8, 9, 14, 11
  West: 4, -3, 6, 9
}
chart stacked "Stacked" {
  type: column
  unit: k
  stack: true

  axes: Q1, Q2, Q3, Q4
  North [#3b82f6]: 12, 15, 18, 21
  South: 8, 9, 14, 11
  West: 4, 6, 6, 9
}
```

```yuhwa
panels: row

chart visits "Visits" {
  type: line
  legend: right

  axes: Mon, Tue, Wed, Thu, Fri
  web: 120, 180, 160, 240, 210
  app: 80, 95, 140, 130, 190
}
chart traffic "Traffic" {
  type: area
  stack: true

  axes: Mon, Tue, Wed, Thu, Fri
  web: 120, 180, 160, 240, 210
  app: 80, 95, 140, 130, 190
}
```

A series with fewer values than categories gets 0 for the rest, with a
warning. Values with commas and no `axes:` line warn too.

## Funnel

A funnel narrows from stage to stage. Each stage shows its value and its share
of the first stage.

```yuhwa
chart pipeline "Pipeline" {
  type: funnel

  Visits: 1000
  Signups: 400
  Trials: 180
  Paid: 50
}
```

## Waterfall

A waterfall adds each value to a running total: gains are green, losses red.
A line with `=` instead of a number draws the total so far.

```yuhwa
chart cash "Cash" {
  type: waterfall
  unit: k

  Start: 100
  Sales: 30
  Costs: -45
  Tax: -10
  End: =
}
```

## Pyramid

A pyramid stacks levels from the apex down. Each level is as tall as its share
of the largest, and its label and value sit to the right.

```yuhwa
chart levels "Testing" {
  type: pyramid

  "End to end": 10
  Integration: 25
  Unit: 60
}
```

## Gauge and bullet

A gauge draws a half dial for each line, and a bullet a bar over shaded bands.
Each line is `label: value` or `label: value, target`; the target is a mark
across the dial or bar. All lines share one scale, from `min` (default 0) to
`max` (default: the data, rounded up). Neither takes an `axes:` line.

```yuhwa
panels: row

chart usage "Usage" {
  type: gauge
  max: 100
  unit: %

  CPU: 72, 90
  Memory [#10b981]: 41
}
chart goals "Goals" {
  type: bullet
  max: 300
  unit: k

  Revenue: 220, 250
  Profit [#10b981]: 120, 100
  Orders: 280
}
```

## Histogram and box plot

Both take a list of samples per line, `label: 12, 15, 9, 31`, of any length.
An optional `axes:` line titles the value axis.

A histogram counts the samples into round bins; `bins` asks for about that
many. Several lines overlay each other, with a legend. A box plot draws a row
per line: the box spans the middle half of the samples, the bar across it is
the median, the whiskers reach the furthest samples within 1.5 box lengths,
and samples past them are dots.

```yuhwa
panels: row

chart spread "Latency" {
  type: histogram
  unit: ms

  axes: Latency
  web: 12, 15, 9, 31, 22, 18, 17, 25, 14, 16, 20, 19, 13
  app: 22, 25, 29, 41, 32, 28, 27, 35, 24, 26
}
chart boxes "Latency" {
  type: boxplot
  unit: ms

  axes: Latency
  web: 12, 15, 9, 31, 22, 18, 17, 25, 14, 16, 20, 19, 13, 70
  app [#10b981]: 22, 25, 29, 41, 32, 28, 27, 35, 24, 26
}
```

## Heatmap

A heatmap is a grid of cells. The `axes:` line names the columns and each row
line gives a value per column. Cells shade from faint to full in the accent,
or in the row's colour; `min` and `max` pin the ends of the scale.

```yuhwa
chart load "Load" {
  type: heatmap

  axes: Mon, Tue, Wed, Thu, Fri
  Morning: 1, 5, 9, 3, 2
  Noon: 4, 7, 8, 6, 5
  Evening [#10b981]: 2, 0, 4, 10, 1
}
```

## Scatter

A scatter chart places one point per line, `label [color]: x, y`. A third
value, `x, y, size`, makes it a bubble. An optional `axes: X title, Y title`
line names the axes.

```yuhwa
chart options "Options" {
  type: scatter

  axes: Cost, Value
  A: 1, 5, 4
  B: 3, 2, 10
  C [#f43f5e]: 4, 4, 3
  D: 2.5, 3, 1
}
```

## Radar

A radar chart compares several series over three or more axes. An `axes:`
line names the spokes, clockwise from the top. Each series line gives one
value per axis, `label [color]: 1, 2, 3`.

```yuhwa
chart skills "Team skills" {
  type: radar
  max: 5

  axes: Design, Frontend, Backend, Ops, Data
  Alice [#3b82f6]: 5, 4, 2, 3, 2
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

`grid` only applies to radar charts; `min`, `max`, `ticks` and `legend` also
work for [several series](#several-series). A series with fewer values than axes gets 0 for the rest, with a warning.
Series without a colour cycle through the theme's [`series`](../guide/themes#series-colours).

```yuhwa
theme: dusk

chart stack "Framework fit" {
  type: radar
  grid: polygon
  ticks: 4
  legend: bottom

  axes: Speed, "Ease of use", Ecosystem, Docs, Stability, Tooling
  Svelte [#f97316]: 90, 85, 60, 75, 70, 70
  React [#06b6d4]: 70, 65, 95, 85, 85, 90
}
```

## From Mermaid

`yuhwa convert` turns a Mermaid `xychart-beta` into a chart. Series of one kind
share a chart under an `axes:` line; bars and lines together become one chart
each.

It also turns a Mermaid `radar-beta` diagram into a radar chart:

- `axis a["A"], b` becomes the `axes:` line, with the labels;
- each `curve c["C"]{1, 2, 3}` becomes a series line. A curve written as
  `{a: 1, c: 3}` is put in axis order, with 0 for a missing axis;
- `max`, `min` and `ticks` carry over as props, `graticule polygon` becomes
  `grid: polygon` and `showLegend false` becomes `legend: none`.

Values that are not numbers and unknown axes are dropped, with a warning.

## Examples

### Colours per item

```yuhwa
chart budget "Cloud spend" {
  type: column
  unit: k€

  compute: 42
  storage [#14b8a6]: 18
  network: 9
  "data transfer" [#f43f5e]: 27
}
```

### Numbers next to the system

```yuhwa
title: Search
direction: right

web "Web" [#3b82f6] -> search "Search API" [#3b82f6] -> idx "Index" [cylinder, #f59e0b]

chart qps "Queries per second" {
  type: line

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

chart uptime "Uptime" {
  type: donut
  unit: %

  up [#10b981]: 99.9
  down [#f43f5e]: 0.1
}
chart errors "Errors by service" {
  api [#f43f5e]: 14
  jobs [#f59e0b]: 6
  web: 2
}
```
