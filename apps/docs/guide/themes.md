# Themes and styling

## Themes

Pick a theme with the `theme:` setting or `--theme` on the command line. The
command line wins. In the browser, `theme: auto` (or no theme) follows the
reader's colour scheme: `paper` in light mode, `midnight` in dark mode.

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
