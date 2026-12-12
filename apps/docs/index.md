---
layout: home

hero:
  name: yuhwa
  text: Beautiful diagrams from just a few lines of text.
  tagline: Written by you or your AI agent. Style them with themes, colors, shapes and icons. Drag anything and it stays put.
  actions:
    - theme: brand
      text: Try it now
      target: _blank
      link: /editor/
    - theme: alt
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: Use with your agent
      link: /guide/ai
    - theme: alt
      text: GitHub
      link: https://github.com/ph1p/yuhwa

features:
  - icon: ✨
    title: Beautiful by default
    details: Clean auto-layout, balanced spacing and twelve built-in themes. No styling needed.
    link: /guide/themes
    linkText: Explore themes

  - icon: 🤖
    title: Built for you and your agent
    details: Claude, Codex, Cursor or any coding agent learns the language and checks its diagrams before you see them.
    link: /guide/ai
    linkText: Set up your agent

  - icon: ✋
    title: Your layout. Your rules.
    details: Drag nodes, bend edges and move labels. The editor writes your changes back into the source.
    link: /guide/editor
    linkText: Explore the editor

  - icon: 🎨
    title: Make it yours
    details: Colors, shapes, icons, line styles, arrowheads and animations. Classes keep the source short.
    link: /guide/syntax
    linkText: Explore the syntax

  - icon: 🧩
    title: Fits right in
    details: Websites, docs, Markdown and GitHub, by script tag, web component, ES module, image URL or static SVG.
    link: /guide/embedding
    linkText: Embedding options

  - icon: 🔁
    title: Already using Mermaid?
    details: Render Mermaid diagrams as they are, or convert them to yuhwa source.
    link: /guide/mermaid
    linkText: Try Mermaid compatibility
---

## A few lines. A beautiful diagram.

Describe what connects to what. No drawing tool, no styling.

```yuhwa
user "Customer" [#8b5cf6, icon: 👤]
api "API" [#3b82f6]
db "Database" [cylinder, #f59e0b]

user -> api: request
api -> db: query
```

Pick a theme, change a color or drag things around: the diagram stays plain
text. Hover over it and choose **Open in editor** to try.

[Open the editor](/editor/) ·
[Explore examples](/guide/examples) ·
[Syntax cheatsheet](/guide/cheatsheet)

## 24 diagram types in one language

A flowchart, a swimlane or one of 22 panel kinds, alone or combined in one
file.

<div class="home-gallery">
<div class="home-gallery-card">

```yuhwa no-code
sequence login {
  numbered: true

  actor user "Customer" [#8b5cf6]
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
chart langs {
  type: donut
  unit: %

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
  commit init [tag: v0.1.0]
  branch feature/login
  commit login form
  checkout main
  commit fix typo
  merge feature/login [tag: v0.2.0]
}
```

[Git](/diagrams/git)

</div>
<div class="home-gallery-card">

```yuhwa no-code
mindmap ideas {
  sides: both

  **Launch**
    Marketing [#ec4899]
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
  research "Research": 5d from 2025-01-06
  design [#3b82f6, done]: 4d after research
  build [#10b981, active]: 2w after design
  launch [milestone]: after build
}
```

[Gantt](/diagrams/gantt)

</div>
<div class="home-gallery-card">

```yuhwa no-code
timeline roadmap {
  2025 Q1: Private beta
  2025 Q2 [#10b981]: **Launch**
  2025 Q4 [#f59e0b]: EU region
}
```

[Timeline](/diagrams/timeline)

</div>
</div>

Also [file trees](/diagrams/files), [quadrants](/diagrams/quadrant),
[kanban boards](/diagrams/kanban) and [more](/diagrams/).

## Your AI agent can draw too

Ask Claude, Codex, Cursor or any coding agent to draw it. One command teaches
it the language:

```sh
npx yuhwa guide
```

Then it checks, previews and renders its own diagrams:

```sh
npx yuhwa check login.yu --json
npx yuhwa render login.yu --text
npx yuhwa render login.yu -o login.svg
```

> _"Draw how a login works, from the browser to the database."_

```yuhwa
sequence login {
  numbered: true

  actor user "User" [#8b5cf6]
  participant web "Web", api "API", db "Database"
  user -> web: sign in
  web -> api: POST /login
  api -> db: find user
  db --> api: user row
  api --> web: session token
  web --> user: welcome
}
```

You get readable source back, not an image you can't edit.
[Set up your AI agent](/guide/ai).

## Simple text. Serious diagrams.

Start with a few lines and add detail when you need it: groups, classes,
icons, labelled edges. Where auto-layout isn't what you want, drag things;
the positions land in the source, ready to commit and review.

```yuhwa
title: Checkout flow

.svc [#3b82f6]
.store [cylinder, #f59e0b]

user "Customer" [circle, #8b5cf6, icon: 👤]

group edge "Edge" [#64748b] {
  cdn "CDN"
  gw "API Gateway"
    sub: auth + rate limit
}

group core "Core services" [#3b82f6] {
  cart "Cart" .svc
  orders "Orders" .svc
  pay "Payments" .svc [#10b981]
}

db "Postgres" .store
queue "Events" [hexagon, #ec4899]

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
  orders -> db via 768 240  804 168  852 144 exit top enter left
}
```

It follows this site's light or dark mode. Choose **Open in editor** to drag
it around.

[Explore the editor](/guide/editor) ·
[Browse themes](/guide/themes) ·
[Learn the syntax](/guide/syntax)

## Your first diagram in seconds

Try the [browser editor](/editor/), or install the CLI:

::: code-group

```sh [npm]
npm install -g yuhwa
echo 'web -> api -> db [cylinder]' > hello.yu
yuhwa render hello.yu -o hello.svg
```

```sh [pnpm]
pnpm add -g yuhwa
echo 'web -> api -> db [cylinder]' > hello.yu
yuhwa render hello.yu -o hello.svg
```

:::

To drag things around:

```sh
yuhwa edit hello.yu
```

Then read [getting started](/guide/getting-started). Documentation version
<code>v{{ version }}</code>.

## Built for the tools you already use

- **Editors:** completion, hover, diagnostics and formatting through the
  [language server](/guide/lsp), in VS Code, Zed and any LSP client.

- **Docs:** rendered at build time by plugins for
  [VitePress, Astro, VuePress, markdown-it, remark and Vite](/guide/integrations).

- **Markdown and GitHub:** [`yuhwa md`](/guide/markdown) turns fenced blocks
  into SVGs that GitHub shows as images.

- **AI agents:** `yuhwa guide` teaches your agent the language;
  [llms.txt](/llms.txt){target="_self"} serves the same reference to other
  tools. [More](/guide/ai).

## Write it. Drag it. Make it yours.

The simplicity of text, the freedom of a canvas.

[Create your first diagram](/editor/) ·
[Get started](/guide/getting-started) ·
[Star on GitHub](https://github.com/ph1p/yuhwa)

<script setup>
const version = __YUHWA_VERSION__
</script>
