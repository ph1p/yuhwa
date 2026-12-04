# Venn

A Venn diagram shows how sets overlap: skills a role needs, features two
products share, people in two teams.

```yuhwa
venn skills "Data science" {
  Maths: Statistics
  Code: Hacking
  Domain: Expertise
  Maths & Code: Machine learning
  Code & Domain: Danger zone
  Maths & Domain: Research
  Maths & Code & Domain [amber]: **Data science**
}
```

## Syntax

Each line names a region and the text to write in it:

- `Set: text` writes in the part of the set that overlaps no other.
- `A & B: text` writes where A and B overlap, and `A & B & C: text` where all
  three do.
- Each line adds one line of text, so write the line again for a second one.
- `Set` alone, with no colon, adds a set with nothing written in it.

Sets come in the order they are first named, and their names sit just outside
their circles. A name with `:`, `&` or brackets goes in double quotes.

| line prop | values                                                        |
| --------- | ------------------------------------------------------------- |
| `color`   | `[teal]` on a set colours the set; on an overlap, the overlap |
| `size`    | on a set, its area; on an overlap, how much the sets share    |

| prop      | values                                                                       |
| --------- | ---------------------------------------------------------------------------- |
| `opacity` | fill opacity of the sets, from 0 to 1 (default `0.22`, `0.3` in dark themes) |

One, two and three sets are circles. Four sets are four ellipses, which show
all fifteen regions. At most four sets fit; a fifth is skipped with a warning.

A venn has one handle, `size`, at its bottom-right corner. `skills:size 60 60`
makes the circles larger.

## Sizes

Without sizes the circles are equal and overlap evenly. With `size` on the
sets, each circle's area follows its size. With `size` on an overlap, the two
circles move until the overlap has that area: `0` pulls them apart, and the
size of the smaller set puts it inside the larger one. Sizes apply to one,
two and three sets; four sets keep their fixed shape.

```yuhwa
venn pets "Pet owners" {
  Cats [size: 100]: 100
  Dogs [size: 60]: 60
  Birds [size: 25]: 25
  Cats & Dogs [size: 20]: 20
  Dogs & Birds [size: 6]
  Cats & Birds [size: 0]
}
```

## Editing

The `size` handle at the bottom-right corner resizes the diagram.

The visual editor lists the sets, then the overlaps, in the sidebar:

- a set: its name (every overlap that names it follows), its texts, its size
  and colour. Removing a set also removes every overlap it is in;
- an overlap: its texts, size and colour, and removing it.

Texts are one field, separated by `;`, and each one gets a line of its own.
`+ set` under the list adds a set, up to four.

## Examples

### Two teams

```yuhwa
venn teams "Who owns what" {
  Frontend [blue]: Components
  Frontend: Design system
  Backend [purple]: Database
  Backend: Queues
  Frontend & Backend: API schema
}
```

### Four sets, dark

```yuhwa
theme: dusk

venn stack "Shared dependencies" [opacity: 0.3] {
  Web: React
  Mobile: Swift
  API: Postgres
  Jobs: Redis
  Web & Mobile: Design tokens
  API & Jobs: ORM
  Web & Mobile & API & Jobs [green]: Auth
}
```

## From Mermaid

`yuhwa convert` turns a Mermaid `venn-beta` diagram into a venn panel:

- `set A["Label"]:10` becomes a set named `Label` with `size: 10`.
- `union A,B["Label"]:3` becomes `Label` written in the overlap, with `size: 3`.
- An indented `text` item goes into the set or union above it.
- `style A fill:…` colours the set, `style A,B fill:…` the overlap, and
  `fill-opacity` becomes the `opacity` prop.

```text
venn-beta
  title "Teams"
  set A["Frontend"]:10
    text r["React"]
  set B["Backend"]:8
  union A,B["APIs"]:3
  style A,B fill:amber
```

```yuhwa no-render
venn teams "Teams" {
  Frontend [size: 10]
  Frontend: React
  Backend [size: 8]
  Frontend & Backend [amber, size: 3]: APIs
}
```

Other style keys (`color`, `stroke`, `stroke-width`) are skipped with a
warning. The `theme` and `look` options in the front matter are not read.
