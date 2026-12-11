# Story map

Map the steps a user takes from left to right, then use release rows to plan which stories to ship together.

```yuhwa
storymap shop "Online shop" {
  release MVP [#10b981]
  release Next [#3b82f6]

  activity Find a product [#3b82f6]
    Browse
      Browse by category [release: MVP, owner: ana]
      Save favorites
    Compare
      View product details [release: MVP]

  activity Place an order [#8b5cf6]
    Checkout
      Pay by card [release: MVP, ticket: SHOP-12]
        Support saved cards
      Pay with a digital wallet [release: Next]
}
```

- Start an activity with `activity Name`. Indent its steps one level and each step's stories another level. Indent details beneath a story.
- Declare each row with `release Name` in the order you want it to appear. Assign a story with `[release: Name]` using the exact release name. Stories without a release go into Backlog. An unknown release shows a warning and sends the story to Backlog.
- Use colors on activities, steps, releases and stories. Story cards also support inline markup and the same metadata as [Kanban cards](./kanban). Set `cards: compact` at the top of the panel to show just the story titles.

In the [visual editor](../guide/editor#styling), insert a **Story map** from the panel snippets. Select it and open the Parts list to add activities, steps and stories or to assign a story to a release. Add release rows with `release Name` in the source. Renaming a release in the Parts list updates its stories, and removing it sends them to Backlog.
