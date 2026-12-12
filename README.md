<div align="center">

<img src=".github/assets/logo.svg" width="72" alt="" />

# yuhwa

**Beautiful text diagrams, styled your way, that stay where you put them.**

A few lines of text become a clean SVG that looks great out of the box. Make
it your own with themes, colors, shapes and icons, and drag things into place
in a visual editor that writes your tweaks back into the source. Like Mermaid,
only friendlier.

Write a diagram yourself or ask your AI agent to draft one. The CLI gives it
a syntax reference and diagnostics it can use to check and revise the draft.

[![npm](https://img.shields.io/npm/v/yuhwa?color=2563eb)](https://www.npmjs.com/package/yuhwa)
[![license](https://img.shields.io/npm/l/yuhwa?color=9333ea)](LICENSE)
![dependencies](https://img.shields.io/badge/runtime%20deps-0-16a34a)

[**Try it in the browser**](https://ph1p.github.io/yuhwa/editor/) ·
[Docs](https://ph1p.github.io/yuhwa/) ·
[Syntax](https://ph1p.github.io/yuhwa/guide/syntax) ·
[Examples](https://ph1p.github.io/yuhwa/guide/examples)

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/hero-dark.svg" />
  <img src=".github/assets/hero-light.svg" alt="How yuhwa works: write text in a window, render it in the terminal, ship the SVG to the browser, tweak it in the visual editor; below it sequence, chart, mindmap, story map and timeline panels from the same file" width="820" />
</picture>

</div>

<details>
<summary><b>The source of this picture</b>: one <code>.yu</code> file</summary>

The render times in the illustration are sample values.

```yuhwa
title: How **yuhwa** works
subtitle: one text file: graphs, windows, charts, sequences and more
direction: right
panels: wrap
legend: .tool yuhwa | .you You | --> live | ..> writes back
footer: `npx yuhwa render` | 0 runtime deps | light + dark | {#10b981 | 0 diagnostics}

.tool [#3b82f6]
.you [#8b5cf6]

src "1. Write text" .you [frame: window diagram.yu] {
  web -> api -> db
  db [cylinder, #f59e0b]
  api -> cache: read [dashed]
}

group yuhwa "yuhwa" {
  color: #3b82f6
  dashed: true

  cli "2. Render" .tool [frame: terminal ~/docs, meta: 1ms] {
    $$ yuhwa render diagram.yu
    ✓ parse || {chip, #10b981 | ok}
    ✓ layout || {chip, #10b981 | ok}
    ✓ route || {chip, #10b981 | ok}
  }
  lsp "Language server" .tool [hexagon, sub: "check, hover, format"]
}

site "3. Ship the SVG" [frame: browser docs.example.com, #10b981] {
  stat: 0 deps | 12 themes | 100% text
  ---
  spark [#10b981]: 3, 5, 4, 6, 8, 7, 9, 12
}

edit "Tweak visually" [frame: window yuhwa edit, #f59e0b] {
  drag boxes || {chip, #10b981 | on}
  bend edges || {chip, #10b981 | on}
  recolor || {chip, #10b981 | on}
}

src -> cli
src -> lsp: as you type
cli -> site: SVG [flow]
cli --> edit: live preview
edit ..> src: "writes layout { }"

sequence save "Saving a drag" {
  numbered: true

  actor you "You" [#8b5cf6]
  you -> editor: drag a box
  editor -> file: write layout { }
  file --> editor: re-render
}

chart speed "Render time" {
  type: column
  unit: ms

  checkout [#3b82f6]: 0.6
  this picture [#8b5cf6]: 1.0
  showcase [#10b981]: 2.7
}

mindmap kinds "One language" {
  yuhwa
    graphs
    panels
      sequence
      gantt
      storymap
    cards
}

storymap plan "Docs to draw" {
  cards: compact
  release Now [#10b981]
  release Next [#3b82f6]

  activity Explain [#8b5cf6]
    Flows
      auth flow [release: Now]
      deploy pipeline [release: Next]
  activity Show [#f59e0b]
    Pages
      README hero [release: Now]
      architecture [release: Next]
}

timeline ship "Ship it" {
  direction: right

  write [#8b5cf6]: source
  check [#3b82f6]: 0 errors
  tweak [#f59e0b]: drag
  render [#10b981]: SVG
}
```

</details>

## Get started

**1. Try it without installing.** Open the
[visual editor](https://ph1p.github.io/yuhwa/editor/), paste the source of the picture
above and change something. Drag a box and watch the source update.

**2. Render your first diagram.** No install needed: `npx` or `pnpm dlx`
fetch the CLI (Node.js 22+):

```bash
echo 'web "Web app" -> api "API" -> db "Postgres" [cylinder]' > hello.yu

npx yuhwa render hello.yu -o hello.svg       # npm
pnpm dlx yuhwa render hello.yu -o hello.svg  # pnpm
```

**3. Edit it visually and check it:**

```bash
npx yuhwa edit hello.yu    # visual editor, saves back to the file
npx yuhwa check hello.yu   # diagnostics, exit 1 on errors
# pnpm: pnpm dlx yuhwa edit hello.yu, pnpm dlx yuhwa check hello.yu
```

**4. Keep it around.** Install globally to drop the `npx` or `pnpm dlx`, or add it to a
project:

```bash
npm install -g yuhwa     # adds the `yu` and `yuhwa` commands
pnpm add -D yuhwa        # or: npm install -D yuhwa
```

### The syntax in 30 seconds

```yuhwa
direction: right                  // a setting
theme brand extends paper         // a theme of your own
  color brand: #0ea5e9            // a color name with shades 50-950
theme: brand
.svc [brand]                      // a class
.core extends .svc [bold]         // a class built on another
api "Orders API" .core            // a node: id, label, class
db [cylinder, brand-700]          // props in brackets
api -> db: SQL [dashed]           // an edge with a label and props
group core "Core" { api }         // a group
```

Arrows: `->` solid, `-->` dashed, `..>` dotted, `=>` thick, `<->` both ways.
Full reference: [syntax](https://ph1p.github.io/yuhwa/guide/syntax) ·
[cheatsheet](https://ph1p.github.io/yuhwa/guide/cheatsheet).

## Why yuhwa

- **Your agent can draw too.** Claude, Codex and Cursor can use `yuhwa guide`
  for syntax, `yuhwa check` for diagnostics and `yuhwa render --text` for a
  terminal preview. [Set it up](https://ph1p.github.io/yuhwa/guide/ai).
- **Looks good with zero styling.** Clean auto-layout, curved routing, soft
  colors. Twelve built-in themes, a pair such as `theme: sepia, ocean` for
  dark mode, or your own with `theme brand extends paper`. Name your own
  colors (`color brand: #0ea5e9`) and use any shade, from `brand-50` to
  `brand-950`. Text on a fill stays readable.
- **Layout you control.** Drag boxes and bend edges in the visual editor.
  Positions land in the source as a small `layout { }` block, so the diagram
  stays put on every re-render and in every diff.
- **Combine diagram types.** Put a flowchart or swimlane alongside sequence
  diagrams, timelines, charts, story maps, trees and other panels in one file.
  [Browse the 25 diagram types](https://ph1p.github.io/yuhwa/diagrams/).
- **Built for docs.** Plugins for VitePress, Astro, Docusaurus, VuePress, Slidev, MDX
  and more. Light and dark variants, and a broken diagram fails the build.
- **Speaks Mermaid.** Render supported Mermaid diagrams directly or convert
  them to yuhwa source. [See which types convert](https://ph1p.github.io/yuhwa/guide/mermaid#what-converts).
- **Draws what you already have.** `yuhwa from git`, `sql`, `deps`, `class`
  and `data` turn a repository, a schema, a workspace or a CSV export into a
  diagram. [From real data](https://ph1p.github.io/yuhwa/guide/real-data).
- **Small and deterministic.** TypeScript, no runtime dependencies, same
  input gives the same SVG.

<details>
<summary><b>See everything in one file</b> (the editor's <i>Everything</i> template)</summary>
<br />
<img src=".github/assets/showcase.svg" alt="yuhwa showcase: a service graph with cards, plus sequence, chart, quadrant, gantt, timeline, kanban, git and mindmap panels" />
</details>

## Use it anywhere

**In the browser**

```html
<script src="https://cdn.jsdelivr.net/npm/yuhwa/dist/yuhwa.iife.js"></script>
<yuhwa-diagram>web -> api -> db [shape: cylinder]</yuhwa-diagram>
```

**From JavaScript**

```js
import { render } from 'yuhwa';

const { svg, diagnostics } = render('a -> b -> c', { theme: 'midnight' });
```

`render()` never throws. Problems come back as `diagnostics` with line, message and severity.

Share settings, classes and themes across diagrams without a kit file. The
same options object works for `render()`, the docs plugins, Vite, Slidev,
`yuhwa md` and `<yuhwa-diagram>`. The diagram's own lines win:

```js
render(source, {
  settings: { direction: 'right' },
  classes: { service: { fill: 'blue' } },
  themes: { brand: { base: 'midnight', accent: '#f97316' } },
  theme: 'brand',
});
```

**In Markdown on GitHub or GitLab**: `npx yuhwa md README.md` (or `pnpm dlx yuhwa md README.md`) renders every
` ```yuhwa ` (or ` ```yu `) block to an SVG file and links it in ([details](https://ph1p.github.io/yuhwa/guide/markdown)).

**In docs sites**: `pnpm add -D yuhwa`, write ` ```yuhwa ` blocks, get SVG
figures at build time.

| site generator                                                                                                                                                                                                                                                                                                                                              | plugin              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| [VitePress](https://ph1p.github.io/yuhwa/guide/integrations#vitepress), [Eleventy](https://ph1p.github.io/yuhwa/guide/integrations#eleventy), any markdown-it                                                                                                                                                                                               | `yuhwa/markdown-it` |
| [VuePress 2](https://ph1p.github.io/yuhwa/guide/integrations#vuepress)                                                                                                                                                                                                                                                                                      | `yuhwa/vuepress`    |
| [Slidev](https://ph1p.github.io/yuhwa/guide/integrations#slidev)                                                                                                                                                                                                                                                                                            | `yuhwa/slidev`      |
| [Astro, Starlight](https://ph1p.github.io/yuhwa/guide/integrations#astro-and-starlight)                                                                                                                                                                                                                                                                     | `yuhwa/astro`       |
| [Docusaurus](https://ph1p.github.io/yuhwa/guide/integrations#docusaurus), [Vocs](https://ph1p.github.io/yuhwa/guide/integrations#vocs), [Nextra](https://ph1p.github.io/yuhwa/guide/integrations#nextra), [Fumadocs](https://ph1p.github.io/yuhwa/guide/integrations#fumadocs), [Rspress](https://ph1p.github.io/yuhwa/guide/integrations#rspress), any MDX | `yuhwa/remark`      |
| [ironmark](https://ph1p.github.io/yuhwa/guide/integrations#ironmark)                                                                                                                                                                                                                                                                                        | `yuhwa/ironmark`    |
| [Vite apps](https://ph1p.github.io/yuhwa/guide/integrations#vite-apps) (React, Vue, Svelte, Solid)                                                                                                                                                                                                                                                          | `yuhwa/vite`        |
| [Docsify](https://ph1p.github.io/yuhwa/guide/integrations#docsify), [Hugo](https://ph1p.github.io/yuhwa/guide/integrations#hugo), [Jekyll, plain HTML](https://ph1p.github.io/yuhwa/guide/integrations#jekyll-and-plain-html)                                                                                                                               | the script tag      |

VitePress, for example:

```ts
// .vitepress/config.ts
import { defineConfig } from 'vitepress';
import yuhwa from 'yuhwa/markdown-it';

export default defineConfig({
  markdown: { config: (md) => md.use(yuhwa) },
});
```

Add `import 'yuhwa/style.css'` to `.vitepress/theme/index.ts`. Other tools:
[how the plugins work](https://ph1p.github.io/yuhwa/guide/integrations#what-the-plugins-do) and
[anything else](https://ph1p.github.io/yuhwa/guide/integrations#something-else).

Also: an [HTTP render service](https://ph1p.github.io/yuhwa/guide/embedding) for `<img src>` URLs.

## For AI agents

Install the yuhwa skill into your agent (Claude Code, Codex, Cursor and others):

```bash
npx skills add ph1p/yuhwa
pnpm dlx skills add ph1p/yuhwa
```

Or use the CLI directly:

```bash
npx yuhwa guide                  # language reference, written for agents
npx yuhwa check x.yu --json   # diagnostics that name the fix
npx yuhwa render x.yu --text  # a text preview the agent can read
# pnpm: pnpm dlx yuhwa guide, pnpm dlx yuhwa check x.yu --json
```

Point your agent at `yuhwa guide` and have it check its draft with
`check --strict --json`. Use `render --text` to preview graphs and panels with
a text form before writing the SVG. The docs site also serves `llms.txt` and `llms-full.txt`.
Rules-file and skill snippets: [AI guide](https://ph1p.github.io/yuhwa/guide/ai).

## Editor support

`yuhwa-lsp` ships with the `yuhwa` package: diagnostics, quick fixes,
completion, hover, rename, formatting and semantic coloring.

- **VS Code, Cursor, VSCodium:** the [extension](https://marketplace.visualstudio.com/items?itemName=ph1p.yuhwa-vscode) bundles the server and opens `.yu` files in the visual editor (**yuhwa: Open Visual Editor**), with edits saved to the file (source in [`packages/vscode`](packages/vscode)).
- **Zed:** extension in [`packages/zed`](packages/zed).
- **Neovim, Helix, Sublime, Emacs, JetBrains, Vim, Kate:** point the editor at `yuhwa-lsp --stdio` for `.yu` files.

Per-editor config: [editor setup](https://ph1p.github.io/yuhwa/guide/lsp).

## Contributing

```bash
pnpm install
pnpm dev          # visual editor with hot reload
pnpm docs:dev     # docs site
pnpm check        # lint, format, typecheck, tests, build (what CI runs)
```

| path                   | contents                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------ |
| `packages/core`        | library, CLI, language server: parser, layout, router, SVG renderer, plugins, integrations |
| `packages/vscode`      | VS Code extension and TextMate grammar                                                     |
| `packages/tree-sitter` | tree-sitter grammar                                                                        |
| `packages/zed`         | Zed extension                                                                              |
| `apps/editor`          | visual editor (Vite), served by `yuhwa edit`                                               |
| `apps/docs`            | docs site (VitePress)                                                                      |

## License

MIT
