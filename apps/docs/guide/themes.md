# Themes and styling

## Themes

Pick a theme with the `theme:` setting or `--theme` on the command line. The
command line wins. Both take a theme's name or the path of a
[theme file](#theme-files). Two names, `theme: sepia, ocean`, draw the first in
light mode and the second in [dark mode](#dark-mode).

A diagram with no theme is drawn in `paper`. Where yuhwa knows the page has
a light and a dark mode (the browser script, the Markdown and site
integrations, and `render()` with a `scheme` option), it draws
`paper, midnight` instead: `paper` in light mode, `midnight` in dark mode.

```sh
yuhwa render diagram.yu --theme 'sepia, ocean' -o diagram.svg
```

yuhwa ships twelve themes, shown below. You can also
[define your own](#your-own-theme).

A theme belongs to the file that sets it: importing a file does not take its
theme. For one theme across many files, put `theme: midnight` in a
[`yuhwa.kit.yu`](#one-kit-for-every-diagram) next to them, or
`export theme: midnight` in a shared file that each one imports. See
[settings across files](./panels#settings-across-files).

### paper

The default. Warm off-white with soft tones.

```yuhwa no-code
theme: paper
.svc [#3b82f6]
user "User" [circle, #8b5cf6] -> api "API" .svc -> db "Postgres" [cylinder, #f59e0b]
api -> queue "Events" [hexagon, #ec4899]: [flow]
```

### midnight

Dark, close to GitHub's dark mode.

```yuhwa no-code
theme: midnight
.svc [#3b82f6]
user "User" [circle, #8b5cf6] -> api "API" .svc -> db "Postgres" [cylinder, #f59e0b]
api -> queue "Events" [hexagon, #ec4899]: [flow]
```

### blueprint

White lines on blueprint blue, monospace text, a grid.

```yuhwa no-code
theme: blueprint
.svc [#3b82f6]
user "User" [circle, #8b5cf6] -> api "API" .svc -> db "Postgres" [cylinder, #f59e0b]
api -> queue "Events" [hexagon, #ec4899]: [flow]
```

### mono

Black and white. Good for print and for slides with their own colors.

```yuhwa no-code
theme: mono
.svc [#3b82f6]
user "User" [circle, #8b5cf6] -> api "API" .svc -> db "Postgres" [cylinder, #f59e0b]
api -> queue "Events" [hexagon, #ec4899]: [flow]
```

### pastel

Soft fills, borderless boxes, round corners.

```yuhwa no-code
theme: pastel
.svc [#3b82f6]
user "User" [circle, #8b5cf6] -> api "API" .svc -> db "Postgres" [cylinder, #f59e0b]
api -> queue "Events" [hexagon, #ec4899]: [flow]
```

### sepia

Warm paper and a serif face, like a printed book.

```yuhwa no-code
theme: sepia
.svc [#3b82f6]
user "User" [circle, #8b5cf6] -> api "API" .svc -> db "Postgres" [cylinder, #f59e0b]
api -> queue "Events" [hexagon, #ec4899]: [flow]
```

### frost

Cool blue-grey and flat boxes with no shadow.

```yuhwa no-code
theme: frost
.svc [#3b82f6]
user "User" [circle, #8b5cf6] -> api "API" .svc -> db "Postgres" [cylinder, #f59e0b]
api -> queue "Events" [hexagon, #ec4899]: [flow]
```

### contrast

Black on white with heavier lines. Easy to read on a projector or in print.

```yuhwa no-code
theme: contrast
.svc [#3b82f6]
user "User" [circle, #8b5cf6] -> api "API" .svc -> db "Postgres" [cylinder, #f59e0b]
api -> queue "Events" [hexagon, #ec4899]: [flow]
```

### ocean

Dark navy with cyan lines.

```yuhwa no-code
theme: ocean
.svc [#3b82f6]
user "User" [circle, #8b5cf6] -> api "API" .svc -> db "Postgres" [cylinder, #f59e0b]
api -> queue "Events" [hexagon, #ec4899]: [flow]
```

### ember

Warm charcoal with orange lines.

```yuhwa no-code
theme: ember
.svc [#3b82f6]
user "User" [circle, #8b5cf6] -> api "API" .svc -> db "Postgres" [cylinder, #f59e0b]
api -> queue "Events" [hexagon, #ec4899]: [flow]
```

### dusk

Deep violet with pink lines.

```yuhwa no-code
theme: dusk
.svc [#3b82f6]
user "User" [circle, #8b5cf6] -> api "API" .svc -> db "Postgres" [cylinder, #f59e0b]
api -> queue "Events" [hexagon, #ec4899]: [flow]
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
  {#10b981 | ✓} docker · ufw · fail2ban · traefik
  $ `lf server domain vps example.com`
  {#10b981 | ✓} new sites get *<site>.example.com*
  $ `lf deploy`
  *→ compose.yaml: web, db*
  {#10b981 | ✓} built web · health check passed
  {#10b981 | ✓} live → **https://shop.example.com**
}

group vps "vps" [caps] {
  meta: Ubuntu 24.04 · no agent installed
  traefik "Traefik" [meta: $ lf certs] {
    Let's Encrypt · HTTP/3 · :443
  }
  shop "shop.example.com" [meta: compose] {
    {chip | web :3000} {chip | db postgres} || `$ lf volume backup`
    backup **daily** → nas
  }
  blog "blog.example.com" [meta: static] {
    {chip | nginx:alpine} login in front || `$ lf auth`
  }
  api "api.example.com" [meta: Dockerfile] {
    {chip | app :8080} releases {#10b981 | ●●●●} || `$ lf rollback`
  }
  journal "journal" [meta: every change recorded, caps] {
    *#5 14:41* env shop STRIPE_KEY=… || {#10b981 | ↺}
    *#4 14:38* domains shop +www   || {#10b981 | ↺}
    *#3 14:30* deploy shop        || {#10b981 | ↺}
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
  bars: 2, 3, 2, 4, 6, 8, 9, 8, 7, 9, 10, 9, 8, 7, 6, 5
  cpu **12%** · mem **41%** · disk **38%**
}

stop "what you stop doing" [shape: plain, caps] {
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
theme, and with a [pair](#dark-mode).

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

The shortest way: write theme keys as settings. They change the theme you
picked, for this file, or, in a [kit](#one-kit-for-every-diagram), for every
diagram. With a pair, the diagram still follows light and dark mode:

```yuhwa
theme: paper, midnight
accent: #8b5cf6
edge-color: #8b5cf6
a "Build" -> b "Ship"
```

To give the theme a name of its own, define it with a `theme` line and its keys
on the indented lines below, then pick it like any other:

```yuhwa
theme brand extends paper
  background: #fffaf0
  node-fill: #f59e0b
  node-stroke: #f97316
  edge-color: #f97316
  title-color: #7c2d12
  radius: 4

theme: brand
title: Checkout
cart "Cart" -> pay "Payment" -> done "Done" [#10b981]
```

Short themes fit on one line:

```yuhwa
theme brand extends midnight [accent: #f97316, edge-color: #f97316]
theme: brand
a "Build" -> b "Ship"
```

A theme starts from the theme it `extends`, `paper` when it names none, and
changes only the keys you give. That can be a built-in theme or another theme
of your own. A theme named like a built-in one (`theme midnight [radius: 0]`) adjusts that
theme in place.

Colors take a color name (`orange`), which picks a shade that suits the
role, or any CSS color. A theme can also add
[color names of its own](#your-own-color-names). `yuhwa check` warns on unknown keys and colors.

The built-in themes are written with these same keys. `yuhwa themes midnight`
prints one as a `theme` with every key: copy it into your kit, rename it
or keep its name, and change what you like. In the [editor](./editor), pick
**Customize…** in the theme menu to do the same.

| key                                              | sets                                                                                                                       |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `mode`                                           | `light` or `dark`. Rarely needed: it follows the background, see [below](#dark-mode)                                       |
| `background`                                     | page color, or `none`                                                                                                      |
| `font`                                           | font family; `mono` and `sans` are shortcuts, a name with "mono" in it switches to monospace                               |
| `font-size`                                      | base text size in px                                                                                                       |
| `node-fill` `node-stroke` `node-text` `node-sub` | box fill, border, label and second line                                                                                    |
| `group-fill` `group-stroke` `group-text`         | group background (or `none`), border and label                                                                             |
| `group-border`                                   | group border style: `solid`, `dashed`, `dotted` or a dash pattern such as `4 4`                                            |
| `panel-fill` `panel-stroke`                      | the box behind every panel and its border; `none` (the default) leaves panels on the page                                  |
| `edge-color` `edge-text` `label-fill`            | lines, edge labels, the background behind edge labels                                                                      |
| `label-stroke`                                   | outline around edge labels, or `none`                                                                                      |
| `color NAME`                                     | a [color name of your own](#your-own-color-names): one color, a name to copy, or eleven shades; `color NAME-700` one shade |
| `node-tone` `group-tone` `edge-tone`             | how a [color name](#color-names) is drawn: shade levels, see [below](#how-a-theme-draws-a-color-name)                      |
| `title-color`                                    | title and panel headings                                                                                                   |
| `accent`                                         | code spans, chips and highlights                                                                                           |
| `series`                                         | the [series colors](#series-colors) of charts, git lanes, sankey, venn and the like                                        |
| `radius` `stroke-width` `edge-width`             | corner radius, box border and line width in px                                                                             |
| `shadow`                                         | box shadow color, or `none`                                                                                                |
| `grid`                                           | background grid color, or `none`                                                                                           |

A few keys also work as settings, for a quick tweak without a theme of your own:
`accent`, `background`, `font`, `font-size`, `radius`, `stroke-width`,
`edge-color`, `edge-width`, `shadow` and `grid`. They change the theme the
diagram picks, in light and dark mode. Every other key lives in a theme.

```yuhwa
theme: sepia, ocean
accent: #8b5cf6
a "Build" -> b "Ship"
```

### A complete theme

A light theme with every key, and a dark one to pair it with. `harbor-night`
builds on `harbor`, so it keeps the font, sizes and shapes and changes only
the colors. Its dark background makes it a dark theme. `theme: harbor, harbor-night` picks the pair. Switch this page to
dark mode to see it.

```yuhwa
theme harbor-night extends harbor
  background: #0b1320
  node-fill: #13233a
  node-stroke: #14b8a6
  node-text: #e6f1ff
  node-sub: #8aa4c2
  group-fill: #0f1c2e
  group-stroke: #2c4a6e
  group-text: #8aa4c2
  panel-fill: #0f1c2e
  panel-stroke: #2c4a6e
  edge-color: #14b8a6
  edge-text: #b8c9de
  label-fill: #0b1320
  title-color: #e6f1ff
  node-tone: 950/50 400 100
  group-tone: 900/50 700 300
  edge-tone: 400

theme harbor extends paper
  background: #f7fafc
  font: Inter
  font-size: 14
  node-fill: #ffffff
  node-stroke: #14b8a6
  node-text: #0f2a3d
  node-sub: #5b7083
  group-fill: #eef5f8
  group-stroke: #b6cfdb
  group-text: #3d5a6c
  group-border: dashed
  panel-fill: #ffffff
  panel-stroke: #d5e3ea
  edge-color: #3d7a8a
  edge-text: #3d5a6c
  label-fill: #f7fafc
  label-stroke: none
  title-color: #0f2a3d
  accent: #f59e0b
  series: teal amber violet rose
  radius: 6
  stroke-width: 1.5
  edge-width: 1.5
  shadow: none
  grid: none
  node-tone: 50 400 900
  group-tone: 50/70 200 700
  edge-tone: 500

theme: harbor, harbor-night
title: Orders

group shop "Shop" {
  web "Web" [sub: "Next.js"]
  api "API" [sub: "Node"]
}
db "Orders DB" [shape: cylinder]
queue "Events" [#f59e0b]

web -> api: REST
api -> db: writes
api -> queue: "order.created"

chart volume "Orders by channel" {
  type: pie

  web: 58
  app: 31
  phone: 11
}
```

Keep the font, sizes, `shadow`, `group-border` and the panel box the same on
both sides. Then one SVG holds both, and the browser only swaps the colors.
If they differ, `render()` and the CLI draw the light side only, with a
warning, while the site integrations still draw two images.

### Series colors

Charts, git lanes, journeys, packets, sankey, treemaps and venn diagrams give
each series the next color of the theme's `series`. Set it to your brand's
colors in your theme:

```yuhwa
theme brand extends paper
  series: violet, teal, amber
theme: brand
chart sales "Sales" {
  type: pie

  online: 42
  stores: 31
  partners: 17
}
```

A color written on a series (`online [red]: 42`) still wins.

### Dark mode

`theme:` takes one theme, or two: the one drawn when the reader's color
scheme is light, then the one drawn when it is dark.

```yuhwa
theme: sepia, ocean
a "Build" -> b "Ship"
```

One name draws that theme in both modes. With no theme, the page's dark mode
gets `paper, midnight`.

A pair draws one shape. The dark theme keeps the light theme's font, sizes
and corners, and only its colors change. A pair of your own is two themes;
build the dark one on the light one and set its colors:

```yuhwa
theme brand extends paper
  accent: #f97316
  edge-color: #f97316

theme brand-night extends brand
  background: #16161d
  node-fill: #22222c
  node-stroke: #f97316
  node-text: #f4f4f5
  label-fill: #16161d

theme: brand, brand-night
a "Build" -> b "Ship"
```

A theme is dark when its background is dark, else it is like the theme it
extends. `brand-night` sets a dark background, so keys it leaves out and
color names such as `[blue]` get shades that suit it. Write `mode: dark` only
for a background yuhwa cannot read, such as `none`. The settings
`accent: #8b5cf6` and the other
[quick tweaks](#your-own-theme) change both themes of the pair.

#### How dark mode is drawn

The CLI and `render()` write one SVG that holds both sides. The colors in the
drawing are the light side's, so viewers without CSS (Inkscape, office apps,
some image pipelines) show the light version. A
`@media (prefers-color-scheme: dark)` style block inside the SVG repaints it
in the dark side's colors. The rules are scoped to the SVG's own id, so
several diagrams on one page do not affect each other. If a diagram draws
differently in the two themes, not only in color, yuhwa keeps the light
version and reports a warning.

`--scheme light` or `--scheme dark` on the command line, and the `scheme`
option of `render()`, draw one side only.

The Markdown and site integrations write two images instead, one per side,
and the page shows the one that matches. The
[browser script](./embedding) redraws when the reader switches.

### Theme files

A theme in a file of its own is picked by its path:

```yuhwa no-render
// brand.yu
theme brand extends paper
  accent: #f97316
  edge-color: #f97316
```

```yuhwa no-render
theme: ./brand
a -> b
```

```sh
yuhwa render diagram.yu --theme ./brand
```

The `.yu` may be left out of a path that starts with `./`, `../` or `/`.

In the source, the path is relative to the diagram file. On the command line,
it is relative to the current folder. The file's `theme:` setting says which
of its themes it stands for, otherwise its last theme. Only the themes come
along, not the file's nodes, classes or variables. A file whose `theme:` names
a [pair](#dark-mode), `theme: brand, brand-night`, stands for the pair.

### One kit for every diagram

Put the things all your diagrams share in a file named `yuhwa.kit.yu`:

```yuhwa no-render
// yuhwa.kit.yu
$brand: #8b5cf6
theme: paper, midnight
accent: $brand

.service [$brand, rounded]
def svc(id) {
  $id .service
}
```

Every diagram in that folder and the folders below it then uses the kit's
themes, settings, classes, [variables](./syntax#variables) and
[components](./syntax#components), with no import:

```yuhwa no-render
svc(api)
api -> db
```

The CLI and the language server look for the kit from the diagram's folder
upward, and stop at the repository root (the folder with `.git`). The
diagram's own settings and definitions win over the kit's. `--kit file.yu`
picks a kit, and `--no-kit` renders without one. The
[editor](./editor#the-kit) opens the kit with **Kit**. From JavaScript, pass
`kit: '/path/to/kit.yu'` with a `resolve`. A kit only shares definitions, so
yuhwa warns about nodes, edges or panels in it and does not draw them.
Settings, themes, classes and variables can also live in
[`yuhwa.config.json`](./plugins#project-defaults).

### Sharing a theme by import

Themes also travel with imports, like classes. Keep your themes in a shared
file and import it wherever you need them:

```yuhwa no-render
// brand.yu
theme brand extends paper
  accent: #f97316
  edge-color: #f97316
export theme: brand
```

```yuhwa no-render
import "./brand.yu"
a -> b
```

`export theme: brand` also makes it the theme of every file that imports the
kit. Leave it out to only make `brand` available. Pick one theme with
`import brand from "./brand.yu"`.

A panel can use a custom theme too: `chart sales [theme: brand] { … }`.

### From JavaScript

`render()` and every [docs integration](./integrations#options) take a
`themes` option: theme keys by theme name, as in a `theme` block, with `base`
for the theme it extends. The diagrams then pick them with `theme:` like any
other theme:

```ts
render(source, {
  themes: {
    brand: {
      base: 'paper',
      accent: '#f97316',
      'edge-color': '#f97316',
    },
    'brand-night': {
      base: 'brand',
      background: '#0b1020',
    },
  },
  theme: 'brand, brand-night',
});
```

They work like themes from a [kit](#one-kit-for-every-diagram). A theme the
diagram defines itself wins. The `settings`, `classes` and `vars` options
cover the rest of a kit, see [Options](./integrations#options).

To make a theme known to every render in the process instead, register it
as a [plugin](./plugins#writing-a-plugin). `createTheme` builds a theme from
the same keys:

```ts
import { use, createTheme } from 'yuhwa';

use({
  name: 'brand-theme',
  themes: [
    createTheme('brand', {
      base: 'midnight',
      accent: '#f97316',
      'edge-color': '#f97316',
    }),
  ],
});
```

`theme: brand` then works in every diagram that script renders. The fourth
argument is the theme's [dark side](#dark-mode):

```ts
const night = createTheme('night', {
  base: 'midnight',
  accent: '#8b5cf6',
});
const brand = createTheme(
  'brand',
  {
    accent: 'violet',
  },
  undefined,
  night,
);
use({
  name: 'brand-theme',
  themes: [night, brand],
});
```

`render(source, { scheme: 'dark' })` draws the dark side only.

`render()` also takes a theme file and a kit, read through `resolve`:
`render(source, { resolve, file, theme: './brand.yu', kit: 'yuhwa.kit.yu' })`.

`--theme` on the command line also accepts a theme defined in the file:
`yuhwa render diagram.yu --theme brand`.

## Colors

There are two ways to color a node, edge or group: a **color name** such as
`red`, or a **CSS color** such as `#e11d48` or `tomato`. Both go in the
brackets, on their own or as `color: …`:

```yuhwa no-render
api [blue]
db [color: #e11d48]
```

### Color names

A color name is a whole palette, not one color. Each name has eleven shades,
from `50` (almost white) to `950` (almost black). `[blue]` takes three of them
at once: a light shade for the fill, a middle one for the border and a dark one
for the text. On an edge it takes one shade for the line; on a group, a fill,
border and title color.

```yuhwa
direction: right
web [blue] -> api [green] -> db [amber]
api -> queue [purple]
group backend [teal] {
  worker [red]
}
queue -> worker [pink]
```

The names: `slate`, `gray`, `red`, `orange`, `amber`, `lime`, `green`,
`teal`, `cyan`, `blue`, `indigo`, `purple` (also `violet`) and `pink`. A theme
can add [names of its own](#your-own-color-names).

```yuhwa no-code
direction: right
gap: 12
slate [slate], gray [gray], red [red], orange [orange], amber [amber]
lime [lime], green [green], teal [teal], cyan [cyan]
blue [blue], indigo [indigo], purple [purple], pink [pink]
```

### Why a name and not a hex code

The theme picks the shades, so a name fits every theme. The same diagram in
`paper` and in `midnight`: `[red]` has a light fill and dark text in the first,
a dark fill and light text in the second. Nothing in the source changed except
the `theme:` line.

```yuhwa
theme: paper
direction: right
web [blue] -> api [green] -> db [red]
```

```yuhwa
theme: midnight
direction: right
web [blue] -> api [green] -> db [red]
```

### CSS colors

A CSS color (`#e11d48`, `rgb(…)`, `hsl(…)`, `tomato`) gives the exact color
you wrote. It is used as the border, and yuhwa mixes the fill and text from it.
Use one for a brand color that must match. It stays the same color in every
theme, so check it against a dark theme too.

```yuhwa
direction: right
name [red] -> hex [#e11d48] -> css [tomato]
```

A name with a shade, `[red-600]`, keeps the theme's fill and text for `red`
and uses that shade as the border:

```yuhwa
direction: right
light [red-300] -> name [red] -> dark [red-800]
```

### One part only

`color` sets all three parts. To set one part, use `fill`, `stroke` or
`text-color`. They take a name with a shade, `blue-600`, or any CSS color, and
override that part of `color`:

```yuhwa
direction: right
a [fill: amber-200] -> b [stroke: red-600, stroke-width: 2]
b -> c [blue, fill: amber-100]
c -> d [text-color: pink-700]
```

A name without a shade picks one that suits the part: `fill: amber` is a
light amber, `stroke: amber` a stronger one.

A `fill` set without `text-color` keeps the text readable: when the theme's
text color is too close to the fill (a light fill under a dark theme), the text
switches to a dark or light shade of itself.

### How a theme draws a color name

Three theme keys decide which shades a name uses. `node-tone` and `group-tone`
take three levels, for fill, border and text; `edge-tone` takes one, for the
line:

```yuhwa no-render
theme soft
  node-tone: 100 400 900
  group-tone: 50/60 200 700
  edge-tone: 600
```

A level is one of `50` to `950`. `950/50` adds 50% opacity, `none` leaves the
part out, and a CSS color (`#0f3460`) is used as it is, whatever the name.
Light themes start from `50 300 900`, dark ones from `950 600 100`.

A theme with strong fills and white text:

```yuhwa
theme bold extends paper
  node-tone: 500 700 #ffffff
  edge-tone: 600
theme: bold
direction: right
web [blue] -> api [green] -> db [red]
```

### Your own color names

A theme can name colors of its own, one `color NAME: VALUE` line each. The
name then works everywhere a built-in one does: `[brand]`, `fill: brand-100`,
`accent: brand`, `series: brand teal`.

```yuhwa
theme acme extends paper
  color brand: #f97316
  color ink: #334155
  accent: brand
theme: acme
direction: right
web [brand] -> api [ink] -> db [brand]
api -> cache [fill: brand-100, stroke: brand-600]
```

The value can be:

- **one color**: `color brand: #f97316`. It becomes shade `500`, and yuhwa
  mixes the lighter and darker shades from it.
- **a color name to copy**: `color ink: slate`. `ink` gets every shade of
  `slate`, so you can rename a color for what it means.
- **eleven colors**, `50` to `950`, separated by spaces or commas, when you
  want every shade exact.

To change single shades, write `color NAME-LEVEL: VALUE`. The other shades stay
as they were, mixed from your color or copied from a built-in ramp:

```yuhwa
theme acme extends paper
  color brand: #f97316
  color brand-50: #fff8f1
  color brand-900: #431407
  node-tone: 50 500 900
theme: acme
direction: right
web [brand] -> api [brand]
```

An own color works wherever a built-in name does: in props (`[brand]`,
`fill: brand-100`), in theme keys and in spans (`{brand | text}`).

Define the name first (`color brand: …`), or use a built-in one:
`color red-50: #fff0f0` changes only the lightest red. The levels are `50`,
`100` to `900` in steps of 100, and `950`.

A built-in name can be replaced too: `color blue: #1d4ed8` makes every `[blue]`
in the diagram your blue.

```yuhwa
theme acme extends paper
  color ok: green
  color warn: amber
  color fail: red
  color blue: #1d4ed8
theme: acme
direction: right
build [ok] -> test [warn] -> deploy [fail]
deploy -> docs [blue]
```

Because the name stands for a whole ramp, it follows the theme's
[tones](#how-a-theme-draws-a-color-name) like any built-in name. So `[brand]`
in `paper` draws shades `50`, `300` and `900`, not `#f97316` itself; write
`stroke: brand-500`, or set `node-tone: 50 500 900`, to see the exact color. In a pair
(`theme: acme, midnight`) the dark theme knows the names of the light one and
draws them with its dark shades. A dark theme can define the name again to pick
a different color for it.

A name is lower case letters, digits and hyphens, starting with a letter. It
cannot end in a number (`brand-2`), which would read as a shade.

## Shapes

```yuhwa
direction: down
gap: 20
rounded [rounded], box [box], pill [pill], circle [circle]
ellipse [ellipse], diamond [diamond], hexagon [hexagon], cylinder [cylinder]
parallelogram [parallelogram], document [document], note [note], text [shape: plain]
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
k -> l: animated [flow, #3b82f6]
m -> n: heads
  head: diamond
  tail: dot
```

## Classes

Define a look once and apply it by name. Props on the element override the
class.

```yuhwa
.svc [#3b82f6]
  sub: service
.store [#f59e0b, cylinder]
.async [dashed, flow]

api "API" .svc
billing "Billing" .svc [#10b981]
db "Postgres" .store

api -> db
api -> billing: invoice .async
```

## Diagram settings

Settings at the top of the file change the whole diagram: `curve`, `gap`,
`rank-gap`, `padding`, `font`, `font-size`, `background`, `grid`,
`shadow`, `radius`, `stroke-width`, `shape`, `subtitle`, `accent` and every
other [theme key](#your-own-theme). The [settings table](./syntax#settings) has the details.

```yuhwa
curve: orthogonal
radius: 2
shadow: false
grid: true
font: JetBrains Mono

a "build" -> b "test" -> c "deploy"
b -> d "report": [dotted]
```
