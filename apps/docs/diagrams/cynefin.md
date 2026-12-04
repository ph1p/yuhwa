# Cynefin

The Cynefin framework sorts problems by how cause and effect relate. Each of
its five domains asks for a different way of acting. A `cynefin` panel draws
the four outer domains with their curved boundaries, puts Confusion in the
centre and places your items in their domains.

```yuhwa
cynefin ops "Incident response" {
  complex
    "Investigate root cause"
    "Try a feature flag"
  complicated
    "Analyze performance data"
  clear
    "Restart service"
    "Rotate logs"
  chaotic
    "Page on-call"
  confusion
    "Unknown failure mode"
  chaotic --> complex : "Stabilised"
  complex --> complicated : "Pattern identified"
}
```

The body follows the Mermaid `cynefin-beta` syntax. A domain line opens a
domain, and the lines under it are its items. Complex sits top left,
Complicated top right, Chaotic bottom left and Clear bottom right. The cliff
on the boundary between Clear and Chaotic marks how fast an over-confident
clear domain can fall into chaos.

## Syntax

| line                                                      | draws                                                    |
| --------------------------------------------------------- | -------------------------------------------------------- |
| `complex`, `complicated`, `clear`, `chaotic`, `confusion` | opens a domain                                           |
| `obvious`, `simple`                                       | aliases for `clear`                                      |
| `chaos`, `disorder`, `confused`                           | aliases for `chaotic` and `confusion`                    |
| `complex [amber]`                                         | colours a domain                                         |
| `complex: Run safe-to-fail probes`                        | replaces the domain's description                        |
| `"Item"`, `Item` or `- Item`                              | an item in the domain above it                           |
| `Item [red]`                                              | a coloured item                                          |
| `A --> B : label`                                         | a transition between two domains or items (`->` as well) |
| `A -.-> B`                                                | a dashed transition                                      |
| `A --> B : label [teal]`                                  | a coloured transition                                    |

An arrow end is a domain word, an item's text or an item's id. A quoted line
or a `- ` bullet is always an item, even when it reads like a domain or an
arrow. Confusion has room for three items. The rest fold into a `+N more`
chip.

Each domain shows its approach under its name, such as Probe – Sense –
Respond. Hide these with `descriptions: hide`.

A Cynefin panel has one `size` handle at its bottom-right corner.
`ops:size 80 40` makes it 80 wider and 40 taller. Domains and items are parts,
so the editor can recolour them.

## Examples

### Straight boundaries, own descriptions

```yuhwa
theme: dusk

cynefin team "Team work" [boundary: straight] {
  complex [violet]: Experiment
    - New product bet
    - Org redesign
  complicated: Ask an expert
    - Database migration
  clear: Follow the checklist
    - Onboarding [green]
  chaotic: Act first
    - Outage
  disorder
  Database migration -.-> Onboarding : "scripted"
  New product bet --> complicated : "proven"
}
```

### Items only

```yuhwa
cynefin backlog "Backlog triage" [descriptions: hide] {
  complex
    Pricing model
  complicated
    Search ranking
    Caching layer
  clear
    Copy fixes
  chaotic
    Security incident
  confusion
    Vendor request
    Legal question
    Old ticket
    Unclear bug
    Feature idea
}
```

## Header props

| prop           | values             | default |
| -------------- | ------------------ | ------- |
| `descriptions` | `show`, `hide`     | `show`  |
| `boundary`     | `wavy`, `straight` | `wavy`  |

## Editing

The `size` handle at the bottom-right corner resizes the diagram.

The visual editor lists the five domains, then the items, in the sidebar:

- a domain: its description and colour. `+ item` adds an item under it,
  written like the items already there;
- an item: its name (arrows to it follow a rename), its domain and colour.
  Items move up and down within their domain, and removing one also removes
  its arrows.

## From Mermaid

`yuhwa convert` turns a Mermaid `cynefin-beta` diagram into this panel. The
title, the domain blocks with their quoted items and the `a --> b : "label"`
transitions carry over as written. These change:

- an item before any domain is dropped, with a warning;
- a self-loop such as `clear --> clear` is dropped, with a warning;
- front matter config (`width`, `height`, `padding`, `showDomainDescriptions`,
  `boundaryAmplitude`, `seed`) is not read. Use `descriptions: hide` and the
  `size` handle instead.
