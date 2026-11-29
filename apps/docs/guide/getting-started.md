# Getting started

yuhwa turns a few lines of text into an SVG diagram. This page covers the
first diagram, then the ways to put it into your docs.

## Your first diagram

```yuhwa
web "Web app" -> api "API" -> db "Postgres" [cylinder]
api -> cache "Redis": read-through [dashed]
```

- Each line is one statement.
- `web "Web app"` declares a node with an id and a label.
- `->` draws an edge. Chains like `a -> b -> c` make two edges.
- Props go in square brackets. Edge labels and edge props go after a colon.

Add colour with `color` (or just `[blue]`), group related nodes and pick a direction:

```yuhwa
direction: down

.svc [blue]

group app "Application" {
  api "API" .svc
  worker "Worker" .svc
    sub: jobs
}

api -> worker: enqueue
api, worker -> db "Postgres" [cylinder, amber]
```

The [syntax page](./syntax) lists every statement and prop.

## More than boxes and arrows

Sequence diagrams, timelines, charts and git histories are panels. They go in
the same file and line up next to the graph:

```yuhwa
title: Release 1.1
web "Web" [blue] -> api "API" [blue]

git release "Branches" {
  commit "1.0" [tag: v1.0]
  branch feature/search
  commit "search"
  checkout main
  merge feature/search [tag: v1.1]
}
```

[Combining diagrams](./panels) covers every panel kind and `import`, which
splits a diagram over several files. The [examples](./examples) show them in
use.

## Try it without installing

Open the [visual editor](/editor/){target="_self"}. It runs in the browser and
keeps your diagrams in local storage, as file tabs. **Import** converts
Mermaid or JSON. **Share** puts the source into the URL.

## Install

```sh
npm install yuhwa        # library + CLI
npx yuhwa --help
```

Or load the browser build from a CDN:

```html
<script src="https://cdn.jsdelivr.net/npm/yuhwa/dist/yuhwa.iife.js"></script>
```

## Pick an integration

| you want | use |
| --- | --- |
| diagrams on GitHub, GitLab or any Markdown host | [`yuhwa md`](./markdown) writes SVGs next to the file |
| diagrams on your own site | the [script tag or web component](./embedding) |
| diagrams in a docs site (VitePress, VuePress, Starlight, Docusaurus, Vocs, Nextra ...) | a [build plugin](./integrations), one line of config |
| `.yuhwa` files in a React, Vue or Svelte app | the [Vite plugin](./integrations#vite-apps) |
| diagrams in wikis, chat or issue trackers | the [render service](./embedding#image-urls) and plain image URLs |
| an AI agent writing diagrams | [`yuhwa guide` and `yuhwa check --json`](./ai) |
