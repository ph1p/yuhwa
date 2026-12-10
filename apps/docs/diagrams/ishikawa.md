# Ishikawa

An Ishikawa (fishbone) diagram sorts the possible causes of a problem. The
effect is the fish's head; each category is a bone that slants into the spine,
and its causes sit along the bone.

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
the effect. Lines one level in are categories: the first goes above the spine,
the next below, and so on, from the tail to the head. Deeper lines are causes
along the bone, and causes of a cause hang under it. A line no deeper than the
effect is one more category. `- ` and `* ` bullets are optional, so a Markdown
outline pastes as is.

A trailing colour tints a category or a cause and everything under it:
`Equipment [amber]`. Categories without one take the next series colour.
Quote a line that should keep a leading `- ` or a `//`.

| header prop        | result                                                    |
| ------------------ | --------------------------------------------------------- |
| `direction: right` | head on the right, tail on the left (default)             |
| `direction: left`  | head on the left                                          |
| `colors: mono`     | no automatic category colours                             |
| `font-size: 16`    | text size ([panel style](../guide/panels.md#panel-style)) |

## Editing

Each category has a drag handle on its label that adds room before its bone
along the spine, pushing the bones after it toward the head:
`layout { why equipment by 40 }`. A part is named by the slug of its text when
that is unique, else `n<k>` in reading order; the effect is `effect`.

The visual editor lists the effect, the categories and their causes in the
sidebar with their text and colour. Up and down swap a category or cause with
its neighbour and remove drops it, each with everything under it; `+ cause`
and `+ sub-cause` add a last child. `+ category` under the list adds a
category.

## Examples

### The six Ms

The classic manufacturing categories, with the head on the left.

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

`colors: mono` drops the series colours; a colour on one cause still shows.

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
line becomes the effect and the indented causes keep their tree. A front
matter title becomes the panel title.

```text
ishikawa-beta
    Blurry Photo
    Process
        Out of focus
    Equipment
        LENS
            Dirty lens
```
