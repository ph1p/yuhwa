# Mind map

A mind map grows an outline into branches: ideas, meeting notes, a team's structure.

```yuhwa
mindmap ideas "Launch plan" {
  sides: both

  **Launch**
    Marketing [#ec4899]
      Blog posts
      Newsletter
    Product
      Beta [#16a34a]
      - Pricing page
    Sales [shape: pill]
}
```

Indentation is the tree: the first line is the root, each deeper line a child
of the last shallower one. `- ` and `* ` bullets are optional, so a Markdown
outline pastes as is. A trailing color tints a node and its subtree; branches
without one take the next series color. `[shape: box | pill | plain | circle]`
sets one node's shape.

| node prop     | result                               |
| ------------- | ------------------------------------ |
| `text`        | text color of this node              |
| `font-size`   | font size of this node, px           |
| `font-weight` | font weight of this node, e.g. `300` |

Props combine in one bracket: `Beta [green, text-color: white, font-size: 18]`.
A bracket with any other key, or a value that does not fit, stays part of the
text.

| option                  | result                                                                                    |
| ----------------------- | ----------------------------------------------------------------------------------------- |
| `sides: both`           | branches left and right of the root (default)                                             |
| `sides: vertical`       | first branches above the root, the rest below                                             |
| `sides: right` / `left` | all branches on one side                                                                  |
| `sides: down` / `up`    | an org-chart style tree, growing down or up                                               |
| `sides: radial`         | the root in the middle, each level on a ring around it                                    |
| `colors: mono`          | no automatic branch colors                                                                |
| `font-size: 16`         | first-level size; root 1.2×, deeper 0.92× ([panel style](../guide/panels.md#panel-style)) |

## Editing

Each node but the first of its siblings has a drag handle that adds room
before it: `layout { ideas:Blog 30 }`. A node is named by its text when that
is one word and unique, else `n<k>` in reading order.

The visual editor lists every node in the sidebar, indented by depth, with its
text, shape, text color, font size, font weight and color. Up and down swap a
node with its neighbour; remove drops it. Both take the subtree along.
`+ node` adds a last child; `+ branch` adds a branch to the root.

## Examples

### Org chart

```yuhwa
mindmap org "Engineering" {
  sides: down

  CTO
    Platform [#3b82f6]
      Infra
      Tooling
    Product [#10b981]
      Web
      Mobile
    Data [#f59e0b]
      Analytics
}
```

### Above and below

```yuhwa
mindmap trip "Trip" {
  sides: vertical

  **Japan trip**
    Before
      Visa
      Rail pass
    Tokyo
      Shibuya
      Asakusa
    Kyoto
      Temples
    After
      Photos
}
```

### Radial

Slices go clockwise from the top, sized by leaf count. Radial maps have no drag handles.

```yuhwa
mindmap launch "Launch plan" {
  sides: radial

  **Launch**
    Marketing
      Blog posts
      Newsletter
      Social
    Product
      Beta [#10b981]
      Pricing page
    Sales
      Partners
      Demos
    Support
      Docs
      FAQ
}
```

### A pasted outline

```yuhwa
mindmap retro "Retro" {
  sides: right
  colors: mono

  - Sprint 12
    - Went well
      - faster deploys
      - pairing on the API
    - To improve
      - flaky tests
      - on-call handover
    - Actions
      - quarantine flaky tests [#f43f5e]
}
```

### Text

```yuhwa
mindmap talk "Talk" {
  sides: right
  font-size: 16

  **Keynote** [font-size: 26]
    Opening [text-color: #7c3aed, font-weight: 700]
      a story
    Demo
      *live coding* [font-size: 12]
    Q&A [font-weight: 300]
}
```

### Shapes

```yuhwa
theme: dusk

mindmap stack "Stack" {
  **App** [shape: circle]
    Frontend [shape: pill]
      Vue
      Vite
    Backend [shape: pill]
      Node
      Postgres
    Ops [shape: plain]
      Docker
      Fly.io
}
```
