# Timeline

A timeline puts events on a line: quarters on a roadmap, versions in a
release history, the hours of an incident.

```yuhwa
theme: midnight
panels: column

timeline roadmap "Roadmap" {
  2025 Q1: Private beta
    - 40 design partners
  2025 Q2 [#10b981]: **Launch**
    - public docs
    - pricing
  2025 Q4 [#f59e0b]: EU region
}
timeline day "Release day" {
  direction: down

  09:00: freeze
  12:30 [#f43f5e]: deploy
    - canary 5%
  15:00 [#10b981]: done
}
```

Each event is `when [color]: title`, with `- detail` lines below. The colon
needs a space after it, so times like `12:30` work. `direction: down` runs
top to bottom.

Nudge an event to add space before it: `roadmap:Q2 40` names the event by its
`when` when that is one unique word, else by position (`e3` is the third).

## Editing

In the [visual editor](../guide/editor#styling), select the timeline and open an
event in the Parts list to change its `when`, its title or its colour, move it
(with its details) with ↑ ↓, or remove it with ✕. `+ event` adds one at the
end, the year after the last one when that is a year.

## Examples

### Release history

```yuhwa
timeline history "Releases" {
  0.1: First render
    - nodes, edges, themes
  0.5 [#3b82f6]: Panels
    - sequence, timeline, chart
  0.9 [#14b8a6]: Visual editor
  1.0 [#10b981]: **Stable**
    - language server
    - VS Code extension
}
```

### Incident

A vertical timeline reads like a log.

```yuhwa
theme: terminal

timeline outage "Checkout outage" {
  direction: down

  14:02 [#f43f5e]: alerts fire
    - error rate 12%
  14:09: on-call joins
  14:21 [#f59e0b]: bad deploy found
    - rollback started
  14:30 [#10b981]: recovered
  16:00: postmortem scheduled
}
```

### Two timelines

`panels: column` stacks them.

```yuhwa
title: Search launch
panels: column

timeline q "2026" {
  Q1: Discovery
  Q2 [#3b82f6]: Beta
  Q3 [#10b981]: **GA**
  Q4 [#f59e0b]: Personalisation
}
timeline day "Launch day" {
  08:00: freeze
  10:00 [#3b82f6]: deploy
    - canary 5%
  12:00 [#10b981]: 100%
  16:00: retro
}
```
