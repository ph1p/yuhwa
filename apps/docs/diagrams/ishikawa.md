# Ishikawa

An Ishikawa (fishbone) diagram sorts the possible causes of a problem. The
effect is the head; each category is a bone slanting into the spine, with its
causes along it.

```yuhwa
ishikawa why "Blurry photo" {
  Blurry photo
    Process
      Out of focus
      Shutter speed too slow
      Protective film left on
    User
      Shaky hands
    Equipment
      Lens
        Dirty lens
        Damaged lens
      Sensor
        Dirty sensor
    Environment
      Subject moved too quickly
      Too dark
}
```

Indentation is the tree, as in a [mind map](./mindmap.md). The first line is
the effect. Lines one level in are categories, placed alternately above and
below the spine from tail to head. Deeper lines are causes along the bone;
causes of a cause hang under it. A line no deeper than the effect is one more
category. `- ` and `* ` bullets are optional, so a Markdown outline pastes as
is. Quote a line that should keep a leading `- ` or a `//`.

A trailing color tints a category or cause and everything under it:
`Equipment [amber]`. Categories without one take the next series color.

| header prop        | result                                                    |
| ------------------ | --------------------------------------------------------- |
| `direction: right` | head on the right, tail on the left (default)             |
| `direction: left`  | head on the left                                          |
| `colors: mono`     | no automatic category colors                              |
| `font-size: 16`    | text size ([panel style](../guide/panels.md#panel-style)) |

## Editing

A category's drag handle adds room before its bone along the spine, pushing
later bones toward the head: `layout { why equipment by 40 }`. A part is named
by the slug of its text when unique, else `n<k>` in reading order; the effect
is `effect`.

The visual editor lists the effect, categories and causes in the sidebar with
their text and color. Up and down swap a category or cause with its neighbour;
remove drops it. Both take everything under it along. `+ cause` and
`+ sub-cause` add a last child; `+ category` adds a category.

## Examples

### The six Ms

```yuhwa
ishikawa defects "Paint defects" {
  direction: left

  Paint defects
    Machine
      Nozzle clogs
      Pressure drifts
    Method
      Too few coats
    Material
      Thinner batch varies [#f43f5e]
    Man
      New shift untrained
    Measurement
      Gauge not calibrated
    Mother nature
      Humidity
      Dust
}
```

### A quiet outline

```yuhwa
ishikawa churn "Churn" {
  colors: mono

  - Customers leave
    - Product
      - slow search
      - missing exports [#f43f5e]
    - Price
      - no monthly plan
    - Support
      - long reply times
}
```

## From Mermaid

`yuhwa convert` reads Mermaid's `ishikawa-beta` (and `ishikawa`): the event
line becomes the effect, the causes keep their tree and a front matter title
becomes the panel title.

```text
ishikawa-beta
    Blurry Photo
    Process
        Out of focus
    Equipment
        LENS
            Dirty lens
```
