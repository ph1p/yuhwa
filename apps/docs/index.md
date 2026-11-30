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
      target: _blank
      rel: noopener
    - theme: alt
      text: Examples
      link: /guide/examples
    - theme: alt
      text: Cheatsheet
      link: /guide/cheatsheet
    - theme: alt
      text: GitHub
      link: https://github.com/ph1p/yuhwa

features:
  - icon: ✨
    title: Readable by default
    details: Clean auto-layout, calm spacing, soft colours and twelve themes, or your own. No styling needed for a good first result.
    link: /guide/themes
    linkText: Browse themes
  - icon: 🎨
    title: Styleable everywhere
    details: Tones, shapes, borders, icons, line styles, arrow heads, animation. Reusable classes keep the source short.
    link: /guide/syntax
    linkText: See the syntax
  - icon: ✋
    title: Hand-tunable
    details: Drag boxes, bend edges and move labels in the editor. Positions go back into the source as a small layout block.
    link: /guide/editor
    linkText: Try the editor
  - icon: 🤖
    title: Made for AI agents
    details: One CLI command prints the language reference, another returns JSON diagnostics that name the fix.
    link: /guide/ai
    linkText: AI agent setup
  - icon: 🧩
    title: Embeds anywhere
    details: A script tag, a web component, an ES module, an image URL service or static SVGs committed next to your Markdown.
    link: /guide/embedding
    linkText: Embedding options
  - icon: 🔁
    title: Speaks Mermaid
    details: Mermaid flowcharts render as they are. Convert them to yuhwa when you want more control.
    link: /guide/mermaid
    linkText: Convert Mermaid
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

layout {
  user at 24 194
  cdn at 186 218
  gw at 378 211
  cart at 645 178
  orders at 645 262
  pay at 837 200
  db at 1016 123
  queue at 1043 238
  orders->db via 768 240  804 168  852 144 ports top left
}
```

The diagram follows the site's light or dark mode. Hover it and choose
**Open in editor** to drag it around.

## More than flowcharts

Ten diagram types share one file format. Put several side by side in one
diagram, or use each on its own.

<div class="home-gallery">
<div class="home-gallery-card">

```yuhwa no-code
sequence login [numbered] {
  actor user "Customer" [purple]
  participant web, api
  user -> web: open /login
  web -> api: POST /login
  api --> web: 200 + cookie
}
```

[Sequence](/diagrams/sequence)

</div>
<div class="home-gallery-card">

```yuhwa no-code
chart langs [type: donut, unit: %] {
  TypeScript: 64
  Rust: 21
  CSS: 15
}
```

[Chart](/diagrams/chart)

</div>
<div class="home-gallery-card">

```yuhwa no-code
git flow {
  commit "init" [tag: v0.1.0]
  branch feature/login
  commit "login form"
  checkout main
  commit "fix typo"
  merge feature/login [tag: v0.2.0]
}
```

[Git](/diagrams/git)

</div>
<div class="home-gallery-card">

```yuhwa no-code
mindmap ideas [layout: both] {
  **Launch**
    Marketing [pink]
      Blog posts
    Product
      Beta
    Sales
}
```

[Mind map](/diagrams/mindmap)

</div>
<div class="home-gallery-card">

```yuhwa no-code
gantt plan {
  research "Research": 2025-01-06, 5d
  design [blue, done]: after research, 4d
  build [green, active]: after design, 2w
  launch [milestone]: after build
}
```

[Gantt](/diagrams/gantt)

</div>
<div class="home-gallery-card">

```yuhwa no-code
timeline roadmap {
  2025 Q1: Private beta
  2025 Q2 [green]: **Launch**
  2025 Q4 [amber]: EU region
}
```

[Timeline](/diagrams/timeline)

</div>
</div>

Also [tree views](/diagrams/treeview), [quadrants](/diagrams/quadrant) and
[kanban boards](/diagrams/kanban). See [all diagram types](/diagrams/).

## Start in a minute

::: code-group

```sh [npm]
npm install -g yuhwa
echo 'web -> api -> db [cylinder]' > hello.yu
yuhwa render hello.yu -o hello.svg   # or: yuhwa edit hello.yu
```

```sh [pnpm]
pnpm add -g yuhwa
echo 'web -> api -> db [cylinder]' > hello.yu
yuhwa render hello.yu -o hello.svg   # or: yuhwa edit hello.yu
```

:::

This installs the latest release, <code>v{{ version }}</code>. Then [set up your editor](/guide/lsp) for completion and diagnostics, or
[add yuhwa to your docs site](/guide/integrations). The
[getting started guide](/guide/getting-started) walks through it all.

## Fits your workflow

- **Editors**: completion, hover, diagnostics and formatting through the
  [language server](/guide/lsp), in VS Code, Zed and any LSP client.
- **Docs sites**: plugins for [VitePress, Astro, VuePress, markdown-it,
  remark and Vite](/guide/integrations), rendered at build time.
- **Markdown and GitHub**: [`yuhwa md`](/guide/markdown) turns fenced blocks
  into committed SVGs that GitHub shows as images.
- **AI agents**: `yuhwa guide` prints the language reference, and
  [llms.txt](/llms.txt){target="_self"} serves it to tools. See
  [AI agents](/guide/ai).

<script setup>
const version = __YUHWA_VERSION__
</script>
