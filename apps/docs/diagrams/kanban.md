# Kanban

A kanban board: columns, cards with owners and tickets, and WIP limits.

```yuhwa
kanban sprint "Sprint 12" {
  Todo [#78716c]
    Write docs [owner: ana, priority: high]
    **Fix** login [#f43f5e]
  Doing [#3b82f6, limit: 2]
    API v2 [ticket: MER-12]
      needs the new auth flow
  Done [#10b981]
    Ship 1.0
}
```

A line at the outer indent starts a column, an indented line adds a card and
deeper lines are the card's details. Card props: a color, `owner`, `ticket`,
`priority: low | medium | high`; any other `key: value` shows as a chip.
`limit: n` on a column is its WIP limit: the count turns red above it.

| header prop      | result                                                        |
| ---------------- | ------------------------------------------------------------- |
| `cards: compact` | card titles only: no chips or details (`full` is the default) |
| `counts: hide`   | no count badges; a column over its WIP limit still turns red  |

```yuhwa
kanban glance "At a glance" {
  cards: compact
  counts: hide

  Todo [#78716c]
    Write docs [owner: ana]
  Doing [#3b82f6, limit: 1]
    API v2 [ticket: MER-12]
      needs the new auth flow
    Cache
  Done [#10b981]
}
```

In the [visual editor](../guide/editor#styling), select the board to edit it: open a
column or a card in the Parts list to set its color, text, WIP limit, owner,
ticket or priority, move a card to another column, reorder with ↑ ↓, remove
it with ✕, or add cards and columns. Drag a card on the board to move it: drop
it into another column or between two cards, and its line (with its details)
moves in the source. A bar shows where it lands.

## Examples

### Bug triage

```yuhwa
theme: pastel

kanban bugs "Bug triage" {
  New [#78716c]
    Login loops on Safari [priority: high]
    Typo in footer [priority: low]
  Investigating [#f59e0b, limit: 2]
    Slow search [owner: kai, ticket: BUG-88]
      p95 up 40% since Monday
  Fixed [#10b981]
    CSV export encoding [owner: ana]
}
```

### Next to the plan

```yuhwa
title: Launch
panels: row

kanban board "This week" {
  Doing [#3b82f6]
    Pricing page [owner: ana]
  Done [#10b981]
    Docs
}
timeline plan "Plan" {
  Mon: Freeze
  Wed [#3b82f6]: Launch
  Fri [#10b981]: Retro
}
```
