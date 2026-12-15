# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

yuhwa is a text diagram language: a few lines of text become an SVG. This repo
is a pnpm workspace holding the library and CLI, the language server, the VS
Code extension, the visual editor and the docs site.

## Commands

```sh
pnpm install
pnpm check         # lint + fmt:check + typecheck + test + build (what CI runs)
pnpm test          # tests for core (including the LSP), VS Code and the editor
pnpm lint          # oxlint
pnpm fmt           # oxfmt (fmt:check to verify only)
pnpm typecheck     # tsc in every package
pnpm dev           # editor with hot reload
pnpm docs:dev      # docs site (builds packages first)
pnpm docs:build    # CI also runs this on Node 26
```

Tests use `node:test` and run the TypeScript directly (Node type stripping, Node 24+). There is no test runner config.

To run a single test file:

```sh
cd packages/core && node --test test/themes.test.ts
cd packages/core && node --test --test-name-pattern="theme block" test/themes.test.ts
cd packages/core && node --test test/lsp/service.test.ts
```

## Source vs dist: the `yuhwa-source` condition

`yuhwa` exports `./src/index.ts` under the custom `yuhwa-source`
condition. The following resolve through it, so they see core changes without
a package build:

- `tsconfig.base.json` (`customConditions`)
- the editor's Vite config
- the vscode tsdown config
- `pnpm docs:dev` (`apps/docs/scripts/dev.mjs`): a Node resolve hook maps `yuhwa` to `src`, and the server restarts when core source changes

Anything that resolves the plain package, such as the docs build or `node` without the flag, needs `pnpm build` first.

## Architecture (packages/core/src)

### Pipeline

`render()` in `index.ts` runs these steps in order:

1. `toSource`: detects Mermaid or JSON input and converts it with `convert/`.
2. `parse`: `core/parse.ts` turns the source into a `Diagram`. It dispatches each line to a handler:
   - `core/declare.ts`: nodes, edges, groups, classes and settings; `core/blocks.ts`: block bodies (`layout`, `theme`, panels); `core/components.ts`: variables and `def` components; `core/imports.ts`: import/export.
   - `core/state.ts` holds the parser state, `core/registry.ts` the panel and statement registries, `core/finish.ts` the whole-file checks.
   - The lexer and prop reader live in `core/lex.ts`, import merging in `core/merge.ts`, edge and layout lines in `core/statements.ts`.
3. `layout`: `core/layout.ts` produces a `Layout` (pins and column wrapping in `core/layout/`), and `core/route.ts` routes the edges (helpers in `core/route/`). Ranking and layer order live in `core/order.ts` and `core/order/`; group frames, bounds and panels in `core/bounds.ts`; shared sizes in `core/metrics.ts`.
4. `renderSvg`: `core/render.ts` draws the SVG.

It never throws. Every problem becomes an entry in `diagnostics` with a line,
message and severity. Errors fail `yuhwa check`, warnings do not.

### Parser

- `parse()` is a line-based state machine with a context stack: groups, node bodies, panels, `layout { }`, `theme { }`.
- Imports go through a caller-supplied `resolve(path)`. The parser does no I/O itself.
- Imported diagrams are folded in by `mergeDiagram`. `narrow` handles `import { a, b } from "…"`.
- Settings stay in their own file unless written as `export key: value` (tracked in `sharedSettings`).
- Classes and custom themes travel with every import.
- Checks that need the whole file run at the end of `parse()` (`core/finish.ts`): the `theme:` setting, theme `base:` references and exports. This lets a definition come after its use.

### Lint, props and themes

- `core/lint.ts` holds the prop tables: `NODE_PROPS`, `EDGE_PROPS`, `GROUP_PROPS`, `PANEL_PROPS`, `ENUMS`, `BOOLS`, `NUMBERS`.
- `core/settings.ts` holds `KNOWN_SETTINGS`, `SETTING_VALUES` and `STATEMENT_KEYWORDS`.
- These constants are the single source of truth. The linter, the LSP completion and hover, and `core/guide.ts` (the AI reference served by `yuhwa guide` and written to `llms.txt`) all read them. Add a prop or setting there rather than hard-coding it elsewhere.
- `core/theme.ts` holds:
  - the `Theme` interface and the color ramps (`RAMPS`, `TONES`);
  - `resolveColor`, which takes a palette name plus a shade level, or any CSS color;
  - `createTheme`, which builds a theme from the flat keys in `THEME_KEYS`.
- `getTheme(name, diagram.themes)` resolves custom themes first. Always pass `diagram.themes` when resolving a theme name.

### Plugins

`core/plugin.ts` defines `YuhwaPlugin` and `use()`. A plugin can register:

- themes and card body rows;
- node frames and decorations;
- panels (sequence, timeline, chart, git, gantt, kanban, mindmap, quadrant, files, …);
- statements, shapes, markers and transforms;
- after-layout and post-render hooks.

A panel kind describes itself (`title`, `description`, `guide`, `example`, `options`, `help`): the guide, LSP hover and completion, and the editor's Insert menu read these, and `verifyPanel` (run for every kind in `test/panel-forms.test.ts`) checks them. The CLI, the LSP and the docs integrations load third-party plugins from the nearest `yuhwa.config.{ts,mts,js,mjs,json}` or `package.json#yuhwa.plugins` (`integrations/plugins.ts`), plus `--plugin`; `guide()` is built from the live registry. The same config may set `kit`, `settings`, `vars`, `classes` and `themes` (`SharedOptions`); `sharedFor(opts, file)` in `integrations/node.ts` merges them with the nearest kit under every entry point's options.

The built-in plugins live in `plugins/`. `setup.ts` registers them and is imported for its side effect by every entry point. `use()` also extends the lint tables, so a plugin's props are known to the linter and the LSP.

### Other entry points

- `browser.ts`: the script-tag build and the `<yuhwa-diagram>` element.
- `markdown.ts`: `yuhwa md`, which rewrites fenced blocks into image links.
- `integrations/`: markdown-it, remark (and `vocs.ts` on top of it), Astro, VuePress, Vite and ironmark plugins.
- `cli/`: the `yuhwa` CLI and the HTTP render service.
- `lsp/`: the language server, exported as `yuhwa/lsp` and run by the `yuhwa-lsp` bin. vscode-languageserver is bundled into `dist`, so the package keeps no runtime dependencies.
  - `service.ts` is a pure language service with no I/O or transport. The same code runs in the Node server (`server.ts`, started by `node.ts`), in a Web Worker (`browser.ts`, used by the editor's `lsp.worker.ts`) and in the page.
  - `format.ts` is the formatter.
- `core/edit.ts`: source-preserving edits (`setProp`, `setSetting`, `editPart`, `writeLayout`, …). The visual editor uses these to write drags back into the text.

## Other packages

- `packages/zed`: a minimal Zed extension (Rust, compiled to WASM by Zed). It registers the `yuhwa` language, highlights it with `packages/tree-sitter` (queries in `languages/yuhwa/`: `highlights.scm`, `outline.scm`, `brackets.scm`) and starts `yuhwa-lsp` for yuhwa and Markdown, installing the `yuhwa` npm package when it is not on the PATH. Check it with `cargo build --target wasm32-wasip1` in that folder. It is not part of the pnpm workspace or the release.
- `packages/vscode`: the extension client, plus the TextMate grammar in `syntaxes/yuhwa.tmLanguage.json`. Update the grammar when adding a statement keyword.
- `apps/editor`: the Vite visual editor. It builds into `packages/core/dist/editor`, which `yuhwa edit` serves.
- `apps/docs`: the VitePress site.
  - Fenced ` ```yuhwa ` blocks are rendered at build time (`.vitepress/yuhwa.ts`). The `no-code` flag shows only the diagram; `no-render` shows only the source.
  - `packages/core/test/docs.test.ts` renders every docs block and fails on errors. Docs examples must be valid.

## Adding a language feature usually touches

1. The parser or lint constants, and a plugin if the feature is a panel, row or theme.
2. Tests in `packages/core/test/`.
3. LSP completion and hover in `packages/core/src/lsp/service.ts`, and its tests in `test/lsp/`.
4. The TextMate grammar and the Zed `highlights.scm`, if there is new syntax. After editing `packages/tree-sitter/grammar.js`, run `pnpm dlx tree-sitter-cli@0.25.10 generate` there and commit `src/`.
5. The editor's toolbars and selects, if the feature is user-pickable (themes, settings).
6. The docs: `guide/syntax.md` (settings and props tables), the topic page, and `api.md` for new exports.

## Commits and releases

semantic-release releases from `main` using conventional commits. Pushes to `beta` or `alpha` release prereleases (`1.15.0-beta.1`) to npm under that dist-tag, with a GitHub prerelease. The VS Code Marketplace takes no semver prereleases, so the extension ships only as the release's `.vsix`. Both packages share one version:

- `yuhwa` (library, CLI and language server) goes to npm.
- the VS Code extension (`packages/vscode`) goes to the VS Code Marketplace.

`scripts/release.mjs` sets the version, builds, packs and publishes. It packs with `pnpm pack`, so `workspace:*` becomes the real version. Never use a plain `npm publish` from a package folder.

| commit type                         | release |
| ----------------------------------- | ------- |
| `feat`                              | minor   |
| `fix`, `perf`, `refactor`, `revert` | patch   |
| `docs`, `chore`, `test`, `ci`       | none    |

`pnpm release:dry` previews the next version.
