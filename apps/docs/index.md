---
layout: home

hero:
  name: yuhwa
  text: Diagrams that look good and stay where you put them
  tagline: A text diagram language for docs and Markdown. Friendlier than Mermaid, readable by people and AI agents, hand-tunable in a visual editor.
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: Open the editor
      link: /editor/
      target: _self
    - theme: alt
      text: Examples
      link: /guide/examples

features:
  - icon: ✨
    title: Readable by default
    details: Clean auto-layout, calm spacing, soft colours and twelve themes, or your own. No styling needed for a good first result.
  - icon: 🎨
    title: Styleable everywhere
    details: Tones, shapes, borders, icons, line styles, arrow heads, animation. Reusable classes keep the source short.
  - icon: ✋
    title: Hand-tunable
    details: Drag boxes, bend edges and move labels in the editor. Positions go back into the source as a small layout block.
  - icon: 🤖
    title: Made for AI agents
    details: One CLI command prints the language reference, another returns JSON diagnostics that name the fix.
  - icon: 🧩
    title: Embeds anywhere
    details: A script tag, a web component, an ES module, an image URL service or static SVGs committed next to your Markdown.
  - icon: 🔁
    title: Speaks Mermaid
    details: Mermaid flowcharts render as they are. Convert them to yuhwa when you want more control.
---

## One file, plain text

```yuhwa
title: Checkout flow

.svc [blue]
.store [cylinder, amber]

user "Customer" [circle, purple, icon: 👤]

group edge "Edge" [slate] {
  cdn "CDN"
  gw "API Gateway"
    sub: auth + rate limit
}

group core "Core services" [blue] {
  cart "Cart" .svc
  orders "Orders" .svc
  pay "Payments" .svc [green]
}

db "Postgres" .store
queue "Events" [hexagon, pink]

user -> cdn -> gw
gw -> cart: add item
gw -> orders: checkout
orders -> pay: [flow]
cart, orders -> db
pay --> queue: paid
queue ..> orders: notify
```

The diagram follows the site's light or dark mode. Hover it and choose
**Open in editor** to drag it around.

## Start in a minute

```sh
npm install -g yuhwa
echo 'web -> api -> db [cylinder]' > hello.yuhwa
yuhwa render hello.yuhwa -o hello.svg   # or: yuhwa edit hello.yuhwa
```

Then [set up your editor](/guide/lsp) for completion and diagnostics, or
[add yuhwa to your docs site](/guide/integrations). The
[getting started guide](/guide/getting-started) walks through it all.
