# Markdown and GitHub

GitHub, GitLab and most Markdown hosts run no diagram plugins. `yuhwa md`
renders diagrams ahead of time into SVG files next to your Markdown.

## Workflow

Write a fenced block:

````md
```yuhwa
a "Client" -> b "Server": HTTPS
```
````

` ```yu ` works too.

Run:

::: code-group

```sh [npm]
npx yuhwa md README.md docs/*.md
```

```sh [pnpm]
pnpm dlx yuhwa md README.md docs/*.md
```

:::

The block becomes an HTML comment, invisible in most renderers, followed by a
`<picture>` of the light and dark image that matches the reader's color scheme:

```md
<!--yuhwa readme-1
a "Client" -> b "Server": HTTPS
-->

<picture><source media="(prefers-color-scheme: dark)" srcset="diagrams/readme-1.dark.svg"><img alt="readme-1" src="diagrams/readme-1.svg"></picture>
```

With `--no-dark` it is a plain image, `![readme-1](diagrams/readme-1.svg)`.

To change the diagram, edit the comment and rerun `yuhwa md`. Only the SVG and
the image line change.

## Options

| option          | effect                                                                                                                                                                                                          |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--no-dark`     | writes one image per block; by default each block also gets `name.dark.svg` (a [theme pair](./themes#dark-mode)'s dark side, or `midnight` with no theme) and a `<picture>` that follows `prefers-color-scheme` |
| `--keep-fences` | keeps the fenced block visible and adds the image below it                                                                                                                                                      |
| `--out-dir dir` | where the SVGs go, relative to the Markdown file (default `diagrams`)                                                                                                                                           |
| `--view`        | links each image to a [pan and zoom viewer](./embedding#on-github) of the diagram                                                                                                                               |

Name a block with `<!--yuhwa my-name` (or `<!--yu my-name`) for a stable file name.

A block can `import "./shared.yu"` (relative to the Markdown file) to share
classes and nodes. See [Imports](./panels#imports).

A fence with `file=` draws a diagram file instead of its own text. It stays a
fence, and the image goes below it:

````md
```yuhwa arch file="diagrams/arch.yu"

```
````

The path is relative to the Markdown file and must end in `.yu` or `.yuhwa`.
The same fence works in the [docs plugins](./integrations#diagrams-from-files).

## Keep it in sync

`yuhwa md` is idempotent, so it fits a pre-commit hook or CI:

::: code-group

```sh [npm]
npx yuhwa md README.md docs/*.md
git diff --exit-code   # fails when someone forgot to re-render
```

```sh [pnpm]
pnpm exec yuhwa md README.md docs/*.md
git diff --exit-code   # fails when someone forgot to re-render
```

:::

## Edit visually

`yuhwa edit README.md --block 0` opens the first diagram in the
[editor](./editor). Saving writes the source back into the comment.

## Sites that run plugins

Static site generators can render fences at build time, with no files to
commit. See [Docs sites and frameworks](./integrations).
