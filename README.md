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

- **Readable by default.** Clean auto-layout, soft colours, twelve themes, or define your own.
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

Node.js 20 or later.

```sh
npm install -g yuhwa
echo 'web -> api -> db [cylinder]' > hello.yuhwa
yuhwa render hello.yuhwa -o hello.svg  # SVG
yuhwa check hello.yuhwa                # diagnostics, exit 1 on errors
yuhwa edit hello.yuhwa                 # visual editor, saves back to the file
yuhwa md README.md                      # render the diagrams in a Markdown file
```

Or skip the install: `npx yuhwa <command>`. Step by step:
[getting started](apps/docs/guide/getting-started.md).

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

`yuhwa-lsp` is a language server: diagnostics, quick fixes,
completion, hover, rename, formatting and colouring.

- **VS Code, Cursor, VSCodium:** `pnpm --filter ./packages/vscode package`, then
  `code --install-extension packages/vscode/yuhwa.vsix`. The server is
  bundled.
- **Neovim, Helix, Sublime, Emacs, JetBrains, Vim, Kate:** install the
  server, then point the editor at `yuhwa-lsp --stdio` for `.yuhwa` files.

```sh
npm install -g yuhwa-lsp
yuhwa-lsp --version
```

Config snippet per editor and troubleshooting:
[editor setup](apps/docs/guide/lsp.md).

## Development

```sh
pnpm install
pnpm dev           # editor with hot reload
pnpm docs:dev      # documentation site
pnpm check         # typecheck, tests, build
pnpm docs:build    # library, editor and docs into apps/docs/.vitepress/dist
```

A pnpm workspace. `packages/core` and `packages/lsp` are published.
The apps import them and read their `src` through the `yuhwa-source` export
condition, so changes show up without a package build.

| path | contents |
| --- | --- |
| `packages/core/src/core` | parser, linter, layout, router, SVG renderer |
| `packages/core/src/plugins` | built-in plugins: themes, card rows, tables, frames, footer, and the sequence, timeline, chart and git panels |
| `packages/core/src/convert` | Mermaid and JSON input |
| `packages/core/src/integrations` | docs-site plugins (markdown-it, remark, Astro, VuePress, Vite, ironmark) |
| `packages/core/src/cli` | CLI and HTTP render service |
| `packages/core/src/browser.ts` | script build and `<yuhwa-diagram>` |
| `packages/lsp` | language server, for editors and the browser |
| `apps/editor` | visual editor (Vite); builds into `packages/core/dist/editor` |
| `apps/docs` | documentation site (VitePress) |

### Releases

[semantic-release](https://semantic-release.gitbook.io/) publishes from `main`. Write [conventional commits](https://www.conventionalcommits.org/):

- `feat:` publishes a minor version.
- `fix:`, `perf:`, `refactor:` and `revert:` publish a patch version.
- `feat!:` or a `BREAKING CHANGE:` footer publishes a major version.
- `docs:`, `chore:`, `test:` and `ci:` publish nothing.

All three packages share one version. Each push to `main` runs CI first. When a commit warrants a release, the release job:

1. sets the version in `packages/core`, `packages/lsp` and `packages/vscode`, and builds,
2. publishes `yuhwa` and `yuhwa-lsp` to npm through trusted publishing (no token),
3. publishes the extension to the VS Code Marketplace (skipped while `VSCE_PAT` is unset),
4. tags `vX.Y.Z` and writes a GitHub release with the `.vsix` attached,
5. commits the new version back to the three `package.json` files,
6. redeploys the docs.

`scripts/release.mjs` does steps 1 to 3.

`pnpm release:dry` previews the next version.

## License

MIT
