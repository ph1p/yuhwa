# Story map

Map the steps a user takes from left to right, then use release rows to plan which stories to ship together.

```yuhwa
storymap shop "Online shop" {
  persona: Busy parent
  goal: Order groceries in two minutes
  release MVP [yellow]
    The essential end-to-end flow
  release Release 2 [green]
    Faster and smarter

  activity Find a product
    Browse
      Browse by category [release: MVP, owner: ana]
      Filter by price [release: Release 2]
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
backbone, their steps, then one row of stories per release, a Backlog row for
stories without a release, and a row of ideas.

- Start an activity with `activity Name`. Indent its steps one level and each step's stories another level. Indent details beneath a story.
- Declare each row with `release Name` in the order you want it to appear. Indented lines under a release describe it beside the row. Assign a story with `[release: Name]` using the exact release name. Stories without a release go into Backlog. An unknown release shows a warning and sends the story to Backlog.
- `idea Name` adds a card to the ideas row for future opportunities. Ideas take the same props and details as stories.
- Stories take their release's color unless they set their own. Use colors on activities, steps, releases and stories. Story cards also support inline markup and the same metadata as [Kanban cards](./kanban).

## Options

Set these at the top of the panel:

| Option    | Values                      | Effect                                              |
| --------- | --------------------------- | --------------------------------------------------- |
| `persona` | text                        | who the map is for, printed atop it                 |
| `goal`    | text                        | what that user wants to achieve, printed atop it    |
| `cards`   | `full` (default), `compact` | `compact` shows story titles only                   |
| `journey` | `show` (default), `hide`    | the user journey arrow above the activities         |
| `labels`  | `show` (default), `hide`    | the Activities and Steps labels beside the backbone |
| `counts`  | `show` (default), `hide`    | the number of stories in each release row           |

## Editing

In the [visual editor](../guide/editor#styling), insert a **Story map** from the panel snippets. Drag a story to another step or release row: its line moves under that step and its `release` changes (Backlog removes it). Select the map and open the Parts list to add activities, steps and stories, assign a story to a release, describe a release or edit ideas. Add release rows with `release Name` in the source. Renaming a release in the Parts list updates its stories, and removing it sends them to Backlog.
