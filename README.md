# yuhwa

Diagrams that look good and stay where you put them.

yuhwa is a text diagram language for Markdown and documentation, built as a
friendlier alternative to Mermaid.

**[Documentation](apps/docs/index.md)** ·
**[Editor](apps/docs/guide/editor.md)** ·
**[Syntax](apps/docs/guide/syntax.md)**

```yuhwa
title: Checkout flow

.svc [blue]
.store [cylinder, amber]

user "Customer" [circle, purple]

group core "Core services" [blue] {
  cart "Cart" .svc
  orders "Orders" .svc
  pay "Payments" .svc [green]
}

user -> cart: add item
user -> orders: checkout
orders -> pay: [flow]
cart, orders -> db "Postgres" .store
```

- **Readable by default.** Clean auto-layout, soft colours, six themes.
- **More than flowcharts.** Sequence diagrams, timelines, charts and git
  branch histories sit next to the graph in one file. `import` splits a
  diagram over files.
- **Presentation-ready.** Cards with charts, stats, progress bars and tables,
  browser and terminal window frames, footers. All of it as plugins.
- **Styleable everywhere.** Tones, shapes, borders, icons, line styles, arrow
  heads and animation, with reusable classes.
- **Hand-tunable.** Drag boxes and bend edges in the visual editor. Positions
  are written back into the source as a small `layout {}` block. The editor
  also imports Mermaid and JSON and holds several files as tabs.
- **Made for AI agents.** `yuhwa guide` prints the language reference and
  `yuhwa check --json` returns diagnostics that name the fix.
- **Embeds anywhere.** A script tag, a web component, an ES module, an image
  URL service, or static SVGs for GitHub via `yuhwa md`.
- **Speaks Mermaid.** Mermaid flowcharts render as-is and convert to yuhwa.
- **No runtime dependencies.** TypeScript, deterministic output.

## Quick start

```sh
npm install yuhwa
npx yuhwa render diagram.yuhwa -o diagram.svg
npx yuhwa edit diagram.yuhwa     # visual editor
npx yuhwa md README.md            # render the diagrams in a Markdown file
```

```html
<script src="https://cdn.jsdelivr.net/npm/yuhwa/dist/yuhwa.iife.js"></script>
<yuhwa-diagram>web -> api -> db [shape: cylinder]</yuhwa-diagram>
```

```js
import { render } from 'yuhwa';
const { svg, diagnostics } = render('a -> b -> c', { theme: 'midnight' });
```

## Docs sites

Write ` ```yuhwa ` blocks in Markdown. A build plugin turns them into SVG
figures with light and dark variants, and a broken diagram fails the build.

| site generator | plugin |
| --- | --- |
| VitePress, Eleventy, any markdown-it | `yuhwa/markdown-it` |
| VuePress 2 | `yuhwa/vuepress` |
| Astro, Starlight | `yuhwa/astro` |
| Docusaurus, Vocs, Nextra, Fumadocs, Rspress, any MDX | `yuhwa/remark` |
| ironmark (`.md`, `.mdx`, runtime) | `yuhwa/ironmark` |
| Vite apps (React, Vue, Svelte, Solid) | `yuhwa/vite` |
| Docsify, Hugo, Jekyll | the script tag |
| GitHub, GitLab | `yuhwa md` writes SVG files |

Setup for each: [integrations](apps/docs/guide/integrations.md).

## AI agents

```sh
npx yuhwa guide                 # language reference, written for agents
npx yuhwa check x.yuhwa --json # diagnostics that name the fix
```

Rules-file and skill snippets: [ai](apps/docs/guide/ai.md).
Quick reference: [cheatsheet](apps/docs/guide/cheatsheet.md).

## Editors

`yuhwa-lsp` is a language server: diagnostics, completion, hover,
rename and colouring in Neovim, Helix or any LSP client.

```sh
npm install -g yuhwa-lsp
yuhwa-lsp --stdio
```

Setup per editor: [language server](apps/docs/guide/lsp.md).

## Development

```sh
pnpm install
pnpm dev           # editor with hot reload
pnpm docs:dev      # documentation site
pnpm check         # typecheck, tests, build
pnpm docs:build    # library, editor and docs into apps/docs/.vitepress/dist
```

A pnpm workspace. `packages/yuhwa` and `packages/yuhwa-lsp` are published.
The apps import them and read their `src` through the `yuhwa-source` export
condition, so changes show up without a package build.

| path | contents |
| --- | --- |
| `packages/yuhwa/src/core` | parser, linter, layout, router, SVG renderer |
| `packages/yuhwa/src/plugins` | built-in plugins: themes, card rows, tables, frames, footer, and the sequence, timeline, chart and git panels |
| `packages/yuhwa/src/convert` | Mermaid and JSON input |
| `packages/yuhwa/src/integrations` | docs-site plugins (markdown-it, remark, Astro, VuePress, Vite, ironmark) |
| `packages/yuhwa/src/cli` | CLI and HTTP render service |
| `packages/yuhwa/src/browser.ts` | script build and `<yuhwa-diagram>` |
| `packages/yuhwa-lsp` | language server, for editors and the browser |
| `apps/editor` | visual editor (Vite); builds into `packages/yuhwa/dist/editor` |
| `apps/docs` | documentation site (VitePress) |

### Releases

[semantic-release](https://semantic-release.gitbook.io/) publishes from `main`. Write [conventional commits](https://www.conventionalcommits.org/):

- `feat:` publishes a minor version.
- `fix:`, `perf:`, `refactor:` and `revert:` publish a patch version.
- `feat!:` or a `BREAKING CHANGE:` footer publishes a major version.
- `docs:`, `chore:`, `test:` and `ci:` publish nothing.

Each push to `main` runs CI first. When a commit warrants a release, the release job:

1. publishes the package to npm through trusted publishing (no token),
2. tags `vX.Y.Z` and writes a GitHub release,
3. commits the new version back to `packages/yuhwa/package.json`,
4. redeploys the docs.

`pnpm release:dry` previews the next version.

## License

MIT
