# Kanban

A kanban board: columns, cards with owners and tickets, and WIP limits.

```yuhwa
kanban sprint "Sprint 12" {
  Todo [gray]
    - Write docs [owner: ana, priority: high]
    - **Fix** login [red]
  Doing [blue, limit: 2]
    - API v2 [ticket: MER-12]
      needs the new auth flow
  Done [green]
    - Ship 1.0
}
```

A line at the outer indent starts a column, `- text` adds a card and deeper
lines are the card's details. Card props: a colour, `owner`, `ticket`,
`priority: low | medium | high`; any other `key: value` shows as a chip.
`limit: n` on a column is its WIP limit: the count turns red above it.

In the [visual editor](../guide/editor#styling), select the board to edit it: open a
column or a card in the Parts list to set its colour, text, WIP limit, owner,
ticket or priority, move a card to another column, reorder with ↑ ↓, remove
it with ✕, or add cards and columns.

## Examples

### Bug triage

```yuhwa
theme: pastel

kanban bugs "Bug triage" {
  New [gray]
    - Login loops on Safari [priority: high]
    - Typo in footer [priority: low]
  Investigating [amber, limit: 2]
    - Slow search [owner: kai, ticket: BUG-88]
      p95 up 40% since Monday
  Fixed [green]
    - CSV export encoding [owner: ana]
}
```

### Next to the plan

```yuhwa
title: Launch
panels: row

kanban board "This week" {
  Doing [blue]
    - Pricing page [owner: ana]
  Done [green]
    - Docs
}
timeline plan "Plan" {
  Mon: Freeze
  Wed [blue]: Launch
  Fri [green]: Retro
}
```
