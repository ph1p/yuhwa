# Story map

Map the steps a user takes from left to right, then use release rows to plan which stories to ship together, and lanes for any other grouping.

```yuhwa
storymap shop "Online shop" {
  persona: Busy parent
  goal: Order groceries in two minutes
  release MVP [yellow]
    The essential end-to-end flow
  release Release 2 [green]
    Faster and smarter
  lane Tech debt [red]
    Keep it fast

  activity Find a product
    Browse
      Browse by category [release: MVP, owner: ana]
      Filter by price [release: Release 2]
      Cache the catalog [lane: Tech debt]
    Search
      Search by name [release: MVP]
      Save favorites

  activity Place an order
    Checkout
      Pay by card [release: MVP, ticket: SHOP-12]
        Support saved cards
      Pay with a digital wallet [release: Release 2]

  idea Voice search
  idea Subscriptions
}
```

The map reads top to bottom: the user journey arrow, the activities as the
backbone, their steps, then one row of stories per release or lane, a Backlog
row for stories without one, and a row of ideas.

- Start an activity with `activity Name`. Indent its steps one level and each step's stories another level. Indent details beneath a story.
- Declare each row with `release Name` or `lane Name` in the order you want it to appear. A release is a slice to ship; a lane is any other grouping, such as a team, a theme or tech debt. Both draw alike. Indented lines under a row describe it beside the row. Assign a story with `[release: Name]` or `[lane: Name]` using the exact name. Stories without either go into Backlog. An unknown name shows a warning and sends the story to Backlog. Row names must be unique across releases and lanes.
- `idea Name` adds a card to the ideas row for future opportunities. Ideas take the same props and details as stories.
- Stories take their row's color unless they set their own. Use colors on activities, steps, releases, lanes and stories. Story cards also support inline markup and the same metadata as [Kanban cards](./kanban).

## Options

Set these at the top of the panel:

| Option    | Values                      | Effect                                              |
| --------- | --------------------------- | --------------------------------------------------- |
| `persona` | text                        | who the map is for, printed atop it                 |
| `goal`    | text                        | what that user wants to achieve, printed atop it    |
| `cards`   | `full` (default), `compact` | `compact` shows story titles only                   |
| `journey` | `show` (default), `hide`    | the user journey arrow above the activities         |
| `labels`  | `show` (default), `hide`    | the Activities and Steps labels beside the backbone |
| `counts`  | `show` (default), `hide`    | the number of stories in each row                   |

## Editing

In the [visual editor](../guide/editor#styling), insert a **Story map** from the panel snippets. Then drag parts of the map to rewrite the source:

- Drag a story to another step or row: its line moves under that step and its `release` or `lane` changes (Backlog removes it).
- Drop a story on the ideas row to turn it into an idea, or an idea into a cell to turn it into a story.
- Drag a release or lane row up or down by its label to reorder the rows.
- Drag an activity sideways to reorder the backbone. Its steps and stories move with it.
- Drag a step sideways to reorder it, or into another activity.

Select the map and open the Parts list to add activities, steps and stories, assign a story to a release or lane, describe a row or edit ideas. Add rows with `release Name` or `lane Name` in the source. Renaming a row in the Parts list updates its stories, and removing it sends them to Backlog.
