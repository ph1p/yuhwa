# Themes and styling

## Themes

Pick a theme with the `theme:` setting or `--theme` on the command line. The
command line wins.

### auto

`theme: auto` follows the reader's colour scheme: `paper` in light mode,
`midnight` in dark mode. In the browser script, no theme at all does the same.
`yuhwa themes` lists `auto` after the themes.

Everywhere else (the CLI, `render()`, Markdown and site integrations),
`theme: auto` writes one SVG that holds both. The colours in the drawing are
`paper`'s, so viewers without CSS (Inkscape, office apps, some image
pipelines) show the light version. A `@media (prefers-color-scheme: dark)`
style block inside the SVG repaints it in `midnight`'s colours. The rules are
scoped to the SVG's own id, so several diagrams on one page do not affect each
other. If a diagram draws differently in the two themes, not only in colour,
yuhwa keeps the light version and reports a warning.

```sh
yuhwa render diagram.yw --theme auto -o diagram.svg
```

yuhwa ships twelve themes, shown below. You can also
[define your own](#your-own-theme).

A theme belongs to the file that sets it: importing a file does not take its
theme. For one theme across many files, put `export theme: midnight` in a
shared kit file and import that. See
[settings across files](./panels#settings-across-files).

### paper

The default. Warm off-white with soft tones.

```yuhwa no-code
theme: paper
.svc [blue]
user "User" [circle, purple] -> api "API" .svc -> db "Postgres" [cylinder, amber]
api -> queue "Events" [hexagon, pink]: [flow]
```

### midnight

Dark, close to GitHub's dark mode.

```yuhwa no-code
theme: midnight
.svc [blue]
user "User" [circle, purple] -> api "API" .svc -> db "Postgres" [cylinder, amber]
api -> queue "Events" [hexagon, pink]: [flow]
```

### blueprint

White lines on blueprint blue, monospace text, a grid.

```yuhwa no-code
theme: blueprint
.svc [blue]
user "User" [circle, purple] -> api "API" .svc -> db "Postgres" [cylinder, amber]
api -> queue "Events" [hexagon, pink]: [flow]
```

### mono

Black and white. Good for print and for slides with their own colours.

```yuhwa no-code
theme: mono
.svc [blue]
user "User" [circle, purple] -> api "API" .svc -> db "Postgres" [cylinder, amber]
api -> queue "Events" [hexagon, pink]: [flow]
```

### pastel

Soft fills, borderless boxes, round corners.

```yuhwa no-code
theme: pastel
.svc [blue]
user "User" [circle, purple] -> api "API" .svc -> db "Postgres" [cylinder, amber]
api -> queue "Events" [hexagon, pink]: [flow]
```

### sepia

Warm paper and a serif face, like a printed book.

```yuhwa no-code
theme: sepia
.svc [blue]
user "User" [circle, purple] -> api "API" .svc -> db "Postgres" [cylinder, amber]
api -> queue "Events" [hexagon, pink]: [flow]
```

### frost

Cool blue-grey and flat boxes with no shadow.

```yuhwa no-code
theme: frost
.svc [blue]
user "User" [circle, purple] -> api "API" .svc -> db "Postgres" [cylinder, amber]
api -> queue "Events" [hexagon, pink]: [flow]
```

### contrast

Black on white with heavier lines. Easy to read on a projector or in print.

```yuhwa no-code
theme: contrast
.svc [blue]
user "User" [circle, purple] -> api "API" .svc -> db "Postgres" [cylinder, amber]
api -> queue "Events" [hexagon, pink]: [flow]
```

### ocean

Dark navy with cyan lines.

```yuhwa no-code
theme: ocean
.svc [blue]
user "User" [circle, purple] -> api "API" .svc -> db "Postgres" [cylinder, amber]
api -> queue "Events" [hexagon, pink]: [flow]
```

### ember

Warm charcoal with orange lines.

```yuhwa no-code
theme: ember
.svc [blue]
user "User" [circle, purple] -> api "API" .svc -> db "Postgres" [cylinder, amber]
api -> queue "Events" [hexagon, pink]: [flow]
```

### dusk

Deep violet with pink lines.

```yuhwa no-code
theme: dusk
.svc [blue]
user "User" [circle, purple] -> api "API" .svc -> db "Postgres" [cylinder, amber]
api -> queue "Events" [hexagon, pink]: [flow]
```

### terminal

Monospace on near-black with violet edges. Made for [cards](./syntax#cards)
and infographics.

```yuhwa
title: >landfall
subtitle: bare server to HTTPS in two commands
theme: terminal
direction: right
rank-gap: 120

laptop "~/shop" [meta: your laptop] {
  $ `lf setup vps --host <server-ip>`
  {green: ✓} docker · ufw · fail2ban · traefik
  $ `lf server domain vps example.com`
  {green: ✓} new sites get *<site>.example.com*
  $ `lf deploy`
  *→ compose.yaml: web, db*
  {green: ✓} built web · health check passed
  {green: ✓} live → **https://shop.example.com**
}

group vps "vps" [caps] {
  meta: Ubuntu 24.04 · no agent installed
  traefik "Traefik" [meta: $ lf certs] {
    Let's Encrypt · HTTP/3 · :443
  }
  shop "shop.example.com" [meta: compose] {
    [[web :3000]] [[db postgres]] || `$ lf volume backup`
    backup **daily** → nas
  }
  blog "blog.example.com" [meta: static] {
    [[nginx:alpine]] login in front || `$ lf auth`
  }
  api "api.example.com" [meta: Dockerfile] {
    [[app :8080]] releases {green: ●●●●} || `$ lf rollback`
  }
  journal "journal" [meta: every change recorded, caps] {
    *#5 14:41* env shop STRIPE_KEY=… || {green: ↺}
    *#4 14:38* domains shop +www   || {green: ↺}
    *#3 14:30* deploy shop        || {green: ↺}
    ---
    `$ lf history · lf undo`
  }
}

group net "the internet" [caps] {
  d1 "🔒 shop.example.com"
    sub: your shop, live
  d2 "🔒 blog.example.com"
    sub: static files, nginx
  d3 "🔒 api.example.com/health"
    sub: {ok: true}
}

dns "dns at your registrar" [caps, dashed] {
  A  example.com   → <server-ip>
  A  *.example.com → <server-ip>
  ---
  `$ lf domains · lf check`
}

traffic "last 24h" [meta: $ lf traffic, caps] {
  | site | requests | 5xx | p95   |
  |------|----------|-----|-------|
  | shop | 12.4k    | 0   | 84 ms |
  | blog | 3.1k     | 0   | 12 ms |
  | api  | 48.0k    | 2   | 41 ms |
  bars: 2 3 2 4 6 8 9 8 7 9 10 9 8 7 6 5
  cpu **12%** · mem **41%** · disk **38%**
}

stop "what you stop doing" [shape: text, caps] {
  ~~hand-writing nginx configs and certbot cron jobs~~
  ~~paying a PaaS for a side project~~
  ~~running a daemon you can't read~~
}

laptop -> traefik: ssh
  caption: one bash script per command
laptop -> journal: [dotted, head: dot]
traefik -> shop, blog, api
shop -> d1: HTTPS
blog -> d2
api -> d3
d3 -> dns: [dotted, head: none]
d1 -> traffic: [dotted, head: none]
```

## Hand-drawn look

`look: sketch` draws every line and shape as if by hand: borders, edges, group
frames and panels wobble a little, while text stays crisp. It works with any
theme, including `auto`.

```yuhwa
look: sketch
title: Checkout
User [circle]
DB "Postgres" [cylinder]
User -> API
API -> DB
API -> Events: publish
```

The wobble is an SVG filter, so it shows in browsers and in PNG export.
Viewers that ignore SVG filters show the clean drawing.

## Your own theme

Define a theme in the file with a `theme` block, then pick it like any other:

```yuhwa
theme brand {
  base: paper
  background: #fffaf0
  node-fill: amber
  node-stroke: orange
  edge-color: orange
  title-color: #7c2d12
  radius: 4
}

theme: brand
title: Checkout
cart "Cart" -> pay "Payment" -> done "Done" [green]
```

Short themes fit on one line:

```yuhwa
theme brand [base: midnight, accent: orange, edge-color: orange]
theme: brand
a "Build" -> b "Ship"
```

A theme starts from its `base`, `paper` unless set, and changes only the keys
you give. The base can be a built-in theme or another theme of your own. A
theme named like a built-in one (`theme midnight [radius: 0]`) adjusts that
theme in place.

Colours take a palette name (`orange`), which picks a shade that suits the
role, or any CSS colour. `yuhwa check` warns on unknown keys and colours.

| key                                              | sets                                                                                         |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `base`                                           | the theme to start from (default `paper`)                                                    |
| `dark`                                           | `true` for a dark theme: palette colours pick dark shades                                    |
| `background`                                     | page colour, or `none`                                                                       |
| `font`                                           | font family; `mono` and `sans` are shortcuts, a name with "mono" in it switches to monospace |
| `font-size`                                      | base text size in px                                                                         |
| `node-fill` `node-stroke` `node-text` `node-sub` | box fill, border, label and second line                                                      |
| `group-fill` `group-stroke` `group-text`         | group background (or `none`), border and label                                               |
| `group-border`                                   | group border style: `solid`, `dashed` or `dotted`                                            |
| `edge-color` `edge-text` `label-bg`              | lines, edge labels, the background behind edge labels                                        |
| `title-color`                                    | title and panel headings                                                                     |
| `accent`                                         | code spans, chips and highlights                                                             |
| `radius` `stroke-width` `edge-width`             | corner radius, box border and line width in px                                               |
| `shadow`                                         | box shadow colour, or `none`                                                                 |
| `grid`                                           | background grid colour, or `none`                                                            |

### Sharing a theme

Themes travel with imports, like classes. Keep your themes in a kit file and
import it wherever you need them:

```yuhwa no-render
// brand.yu
theme brand [base: paper, accent: orange, edge-color: orange]
export theme: brand
```

```yuhwa no-render
import "./brand.yu"
a -> b
```

`export theme: brand` also makes it the theme of every file that imports the
kit. Leave it out to only make `brand` available. Pick one theme with
`import { brand } from "./brand.yu"`.

A panel can use a custom theme too: `chart sales [theme: brand] { … }`.

### From JavaScript

To use a theme in every diagram without defining it in each file, register it
as a [plugin](./plugins#writing-a-plugin). `createTheme` builds a theme from
the same keys:

```ts
import { use, createTheme } from 'yuhwa';

use({
  name: 'brand-theme',
  themes: [createTheme('brand', { base: 'midnight', accent: 'orange', 'edge-color': 'orange' })],
});
```

`theme: brand` then works in every diagram that script renders.
`--theme` on the command line also accepts a theme defined in the file:
`yuhwa render diagram.yu --theme brand`.

## Tones

`color` sets fill, border and text colour in one prop. Each theme picks the
shades, so a palette colour looks right in light and dark themes.

```yuhwa
direction: right
gap: 16
slate [slate], red [red], orange [orange], amber [amber]
lime [lime], green [green], teal [teal], cyan [cyan]
blue [blue], indigo [indigo], purple [purple], pink [pink]
slate -> red -> orange -> amber
lime -> green -> teal -> cyan
blue -> indigo -> purple -> pink
```

## Shapes

```yuhwa
direction: down
gap: 20
rounded [rounded], box [box], pill [pill], circle [circle]
ellipse [ellipse], diamond [diamond], hexagon [hexagon], cylinder [cylinder]
parallelogram [parallelogram], document [document], note [note], text [shape: text]
person [person], actor [actor]
rounded -> ellipse -> parallelogram
box -> diamond -> document
pill -> hexagon -> note
circle -> cylinder -> text
```

## Edges

```yuhwa
a -> b: solid
c --> d: dashed
e ..> f: dotted
g => h: thick
i <-> j: both ends
k -> l: animated [flow, blue]
m -> n: heads
  head: diamond
  tail: dot
```

## Classes

Define a look once and apply it by name. Props on the element override the
class.

```yuhwa
.svc [blue]
  sub: service
.store [amber, cylinder]
.async [dashed, flow]

api "API" .svc
billing "Billing" .svc [green]
db "Postgres" .store

api -> db
api -> billing: invoice .async
```

## Diagram settings

Settings at the top of the file change the whole diagram: `curve`, `gap`,
`rank-gap`, `padding`, `font`, `font-size`, `background`, `grid`,
`shadow`, `radius`, `stroke-width`, `shape`, `subtitle` and `accent`. The
[settings table](./syntax#settings) has the details.

```yuhwa
curve: orthogonal
radius: 2
shadow: false
grid: true
font: JetBrains Mono

a "build" -> b "test" -> c "deploy"
b -> d "report": [dotted]
```
