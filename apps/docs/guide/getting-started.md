# Getting started

yuhwa turns a few lines of text into an SVG diagram. Writing diagrams with an
AI agent? Start at [AI agents](./ai).

## Try it in the browser

Open the [visual editor](/editor/){target="_blank" rel="noopener"}, type on the
left and the diagram updates on the right. Diagrams stay in local storage.
**Import** converts Mermaid or JSON, **Share** copies a link with the source in
the URL. Every diagram on this site has an **Open in editor** link.

## Install

yuhwa needs [Node.js](https://nodejs.org) 22 or later.

::: code-group

```sh [npm]
npm install -g yuhwa
yu --version   # `yuhwa` works too
```

```sh [pnpm]
pnpm add -g yuhwa
yu --version   # `yuhwa` works too
```

:::

Or skip the global install: use `npx yuhwa` (`pnpm dlx yuhwa`) in place of
`yuhwa`, or add it with `npm install -D yuhwa` (`pnpm add -D yuhwa`).

## Your first diagram

Create a file `hello.yu`:

```yuhwa
web "Web app" -> api "API" -> db "Postgres" [cylinder]
api -> cache "Redis": read-through [dashed]
```

Render it and open `hello.svg` in a browser:

```sh
yuhwa render hello.yu -o hello.svg
```

The two lines:

- Each line is one statement.
- `web "Web app"` declares a node: an id (`web`) and a label (`"Web app"`).
  A one-word node needs no label: `web -> api`.
- `->` draws an edge. `a -> b -> c` makes two.
- Props go in square brackets: `[cylinder]`. A bare value names its key, so
  `[cylinder]` means `[shape: cylinder]`.
- Edge labels and edge props go after a colon: `: read-through [dashed]`.

## Check for mistakes

`yuhwa check` reports diagnostics without writing an image. Misspell a color,
as in `db "Postgres" [cylinder, color: bleu]`:

```sh
$ yuhwa check hello.yu
hello.yu:1: warning: Unknown color "bleu" (did you mean "blue"?)
hello.yu: ok (yuhwa, 1 diagnostic(s))
```

Errors exit with status 1, so `check` fits CI and pre-commit hooks. Warnings do
not fail but point at real mistakes.

## Edit it visually

```sh
yuhwa edit hello.yu
```

Drag boxes, bend edges, move labels. <kbd>⌘S</kbd> (<kbd>Ctrl+S</kbd>) saves
to `hello.yu`; hand-placed positions go into a `layout { }` block at the end.
See [Visual editor](./editor).

## Grow the diagram

Add color, groups and a direction. A class (`.svc`) names a look once:

```yuhwa
title: Orders
direction: down

.svc [#3b82f6]

group app "Application" {
  api "API" .svc
  worker "Worker" .svc
    sub: jobs
}

api -> worker: enqueue
api, worker -> db "Postgres" [cylinder, #f59e0b]
```

- `title:` and `direction:` are settings, one per line.
- `group id "Label" { … }` draws a box around nodes.
- An indented line under a node adds a prop: `sub: jobs` is a second text line.
- `a, b -> c` draws an edge from each.

The [cheatsheet](./cheatsheet) is the language on one page,
[Syntax](./syntax) lists every statement and prop.

## More than boxes and arrows

Sequence diagrams, timelines, charts, git histories, mind maps, Gantt charts,
quadrants and kanban boards are **panels**. They share the file and sit next to
the graph:

```yuhwa
title: Release 1.1
web "Web" [#3b82f6] -> api "API" [#3b82f6]

git release "Branches" {
  commit 1.0 [tag: v1.0]
  branch feature/search
  commit search
  checkout main
  merge feature/search [tag: v1.1]
}
```

[Diagram types](../diagrams/) has a page per panel kind,
[Combining diagrams](./panels) covers arranging them and `import`, and the
[examples](./examples) show them in use.

## Set up your editor

Diagnostics, completion, hover and rename while you type:

- **VS Code, Cursor, VSCodium:** install the
  [yuhwa extension](https://marketplace.visualstudio.com/items?itemName=ph1p.yuhwa-vscode). It bundles the
  language server. See [VS Code](./lsp#vs-code).
- **Neovim, Helix, Sublime, Emacs, JetBrains, Vim, Kate:** install the
  language server and add a little config:

  ::: code-group

  ```sh [npm]
  npm install -g yuhwa
  ```

  ```sh [pnpm]
  pnpm add -g yuhwa
  ```

  :::

  Then follow the snippet for your editor in [Language server](./lsp).

## Put diagrams where you need them

| you want                                                                             | use                                                               |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| diagrams in a GitHub or GitLab README                                                | [`yuhwa md`](./markdown) writes SVGs next to the file             |
| diagrams in a docs site (VitePress, VuePress, Starlight, Docusaurus, Vocs, Nextra …) | a [build plugin](./integrations), one line of config              |
| diagrams on any web page                                                             | the [script tag or web component](./embedding)                    |
| `.yu` files in a React, Vue or Svelte app                                            | the [Vite plugin](./integrations#vite-apps)                       |
| diagrams in wikis, chat or issue trackers                                            | the [render service](./embedding#image-urls) and plain image URLs |
| SVG from JavaScript                                                                  | [`render()`](../api)                                              |
| an AI agent that writes diagrams                                                     | [`yuhwa guide` and `yuhwa check --json`](./ai)                    |
| to move off Mermaid                                                                  | [`yuhwa convert`](./mermaid)                                      |

The fastest of these, for a README:

````md
```yuhwa
client "Client" -> server "Server": HTTPS
```
````

```sh
yuhwa md README.md
```

The block becomes a hidden comment and an image link to
`diagrams/readme-1.svg`. Edit the comment and rerun `yuhwa md` to update.
