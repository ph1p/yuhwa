# Quadrant

A quadrant chart places items on two axes and splits the plane into four
named fields: effort against value, risk against impact.

```yuhwa
quadrant prio "Priorities" {
  x-axis: Low effort, High effort
  y-axis: Low value, High value
  q1 [#10b981]: Quick wins
  q2: Big bets
  q3: Fill-ins
  q4 [#f43f5e]: Money pit
  Search [#14b8a6] at 0.25 0.8
  Billing at 0.7 0.65
  Exports at 0.3 0.3
}
```

`q1` is top right, `q2` top left, `q3` bottom left and `q4` bottom right, as
in Mermaid. A point is `Name [color] at x y` with values from 0 to 1, or 0 to
100 when any value is above 1. Labels move aside so they never overlap the
points or each other.

## Header props

| prop     | values         | default |
| -------- | -------------- | ------- |
| `labels` | `show`, `hide` | `show`  |

With `labels: hide` the point names are left out of the chart and show as a
tooltip when you hover a point.

## Editing

Every point has a handle: dragging it writes the new `x y` into its line, on
the scale the chart already uses.

The visual editor lists every part of the chart in the sidebar:

- the axes: the four axis ends, written as `x-axis: left, right` and
  `y-axis: bottom, top`. Clearing both ends of an axis removes its line;
- `q1` to `q4`: the label and colour. A quadrant without a line gets one;
- a point: its name, x and y (from 0 to 1) and colour. Points move up and down
  in the list and can be removed.

`+ point` under the list adds a point in the middle of the chart.

## Examples

### Tech radar

Values from 0 to 100 work too.

```yuhwa
theme: dusk

quadrant radar "Tech radar" {
  x-axis: Less mature, More mature
  y-axis: Low impact, High impact
  q1 [#10b981]: Adopt
  q2 [#3b82f6]: Trial
  q3: Hold
  q4 [#f59e0b]: Assess
  Postgres at 90 85
  Bun at 45 60
  Kubernetes at 80 35
  HTMX at 30 25
}
```

### Risks

```yuhwa
quadrant risks "Risks" {
  x-axis: Unlikely, Likely
  y-axis: Minor, Severe
  q1 [#f43f5e]: Act now
  q2 [#f59e0b]: Plan for it
  q3: Accept
  q4: Watch
  "Data loss" [#f43f5e] at 0.2 0.9
  "Vendor outage" at 0.6 0.7
  "Slow builds" at 0.85 0.2
}
```
