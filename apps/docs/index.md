---
layout: home

hero:
  name: yuhwa
  text: Beautiful diagrams from just a few lines of text.
  tagline: Written by you or your AI agent. Beautiful by default. Make them yours with themes, colours, shapes and icons. Drag anything, and it stays exactly where you put it.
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
    details: Clean auto-layout, balanced spacing, soft colours and twelve built-in themes. No styling needed for a beautiful first result.
    link: /guide/themes
    linkText: Explore themes

  - icon: 🤖
    title: Built for you and your agent
    details: Claude, Codex, Cursor or your favourite coding agent. They learn the language, fix their mistakes and check their diagrams before you see them.
    link: /guide/ai
    linkText: Set up your agent

  - icon: ✋
    title: Your layout. Your rules.
    details: Drag nodes, bend edges and move labels. The editor saves placement overrides in a layout block in your source.
    link: /guide/editor
    linkText: Explore the editor

  - icon: 🎨
    title: Make it yours
    details: Colours, shapes, borders, icons, line styles, arrowheads and animations. Reusable classes keep your diagrams expressive and your source short.
    link: /guide/syntax
    linkText: Explore the syntax

  - icon: 🧩
    title: Fits right in
    details: Embed diagrams in websites, documentation, Markdown and GitHub. Use a script tag, a web component, an ES module, an image URL or static SVGs.
    link: /guide/embedding
    linkText: Embedding options

  - icon: 🔁
    title: Already using Mermaid?
    details: Render supported Mermaid diagrams directly or convert them to yuhwa source to edit and restyle them.
    link: /guide/mermaid
    linkText: Try Mermaid compatibility
---

## A few lines. A beautiful diagram.

No drawing tools to learn. No endless styling.
Just describe what connects to what.

```yuhwa
user "Customer" [#8b5cf6, icon: 👤]
api "API" [#3b82f6]
db "Database" [cylinder, #f59e0b]

user -> api: request
api -> db: query
```

That's it. Pick a theme, change a colour or drag things around.
Your diagram is always readable, editable plain text.

Hover over the diagram and choose **Open in editor** to make it yours.

[Open the editor](/editor/) ·
[Explore examples](/guide/examples) ·
[Syntax cheatsheet](/guide/cheatsheet)

## 24 diagram types in one language

Use a flowchart, a swimlane or one of 22 built-in panel kinds. You can also
combine a graph and several panels in one file.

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

Also available: [tree views](/diagrams/treeview),
[quadrants](/diagrams/quadrant) and
[kanban boards](/diagrams/kanban).

[Explore all diagram types](/diagrams/).

## Your AI agent can draw too

Why describe a diagram twice?

Ask Claude, Codex, Cursor or your favourite coding agent
to draw it for you. yuhwa gives agents everything they need:
a language reference, actionable diagnostics and a preview
they can actually read.

One command teaches your agent the language.

```sh
npx yuhwa guide
```

Your agent can then validate, preview and render its own diagrams.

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

What comes back is readable source code, not a wall of markup
or an image you can't edit.

Review it, change a word, pick another theme or drag things
around yourself. You're always in control.

[Set up your AI agent](/guide/ai).

## Simple text. Serious diagrams.

Start with a few lines. Add detail when you need it.

Groups, reusable styles, icons, labelled connections and custom
layouts all live in the same readable source file.

And when auto-layout isn't quite what you want, just move things
around. Your changes become part of the source, ready to commit,
share and review.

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

The diagram automatically follows this site's light or dark mode.

Hover over it and choose **Open in editor** to drag nodes,
bend connections and make the layout your own.

[Explore the editor](/guide/editor) ·
[Browse themes](/guide/themes) ·
[Learn the syntax](/guide/syntax)

## Your first diagram in seconds

Try yuhwa without installing anything in the
[browser editor](/editor/), or start directly from your terminal.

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

Want to move things around?

```sh
yuhwa edit hello.yu
```

Documentation version <code>v{{ version }}</code>.

The [getting started guide](/guide/getting-started)
walks you through everything else.

## Built for the tools you already use

Your diagrams belong alongside your code, not locked away
in another tool.

- **Editors:** Completion, hover, diagnostics and formatting
  through the [language server](/guide/lsp), in VS Code, Zed
  and any LSP client.

- **Documentation:** Render diagrams at build time with plugins
  for [VitePress, Astro, VuePress, markdown-it, remark and Vite](/guide/integrations).

- **Markdown and GitHub:** [`yuhwa md`](/guide/markdown)
  turns fenced code blocks into committed SVGs that GitHub
  displays as images.

- **AI agents:** `yuhwa guide` teaches the language to your agent.
  [llms.txt](/llms.txt){target="_self"} makes the reference
  available to other tools.
  [Learn more about AI integration](/guide/ai).

## Write it. Drag it. Make it yours.

The simplicity of text. The freedom of a canvas.

Beautiful by default, editable by hand and ready for your AI agent.

[Create your first diagram](/editor/) ·
[Get started](/guide/getting-started) ·
[Star on GitHub](https://github.com/ph1p/yuhwa)

<script setup>
const version = __YUHWA_VERSION__
</script>
