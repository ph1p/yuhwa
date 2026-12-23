# CLI

::: code-group

```sh [npm]
npm install -g yuhwa   # or run: npx yuhwa <command>
```

```sh [pnpm]
pnpm add -g yuhwa     # or run: pnpm dlx yuhwa <command>
```

:::

A global install adds `yu` and `yuhwa`. The CLI needs Node.js 22 or later. In
a project with `yuhwa` installed, `npx yuhwa` (or `pnpm exec yuhwa`) runs the
installed version.

| command                                                     | does                             |
| ----------------------------------------------------------- | -------------------------------- |
| `yuhwa <file>`                                              | same as `yuhwa render <file>`    |
| `yuhwa render <file\|-\|source> [-e source] [-o out.svg]`   | render to SVG, HTML, PNG or text |
| `yuhwa check <file\|source...> [--json] [--strict] [--fit]` | report diagnostics               |
| `yuhwa lint <file...> [--fix] [--json]`                     | check plus hygiene and format    |
| `yuhwa convert <file\|-\|source> [-o out.yu]`               | Mermaid, JSON, SQL or git log    |
| `yuhwa from <git\|tree\|sql\|class\|data\|deps> [path]`     | draw a repo, schema or table     |
| `yuhwa md <file.md...>`                                     | render blocks in Markdown        |
| `yuhwa edit <file> [--block n]`                             | open the visual editor           |
| `yuhwa serve`, `yuhwa url <file\|source>`                   | HTTP render service and its URLs |
| `yuhwa guide [kind]` (alias `llms`)                         | language reference for AI agents |
| `yuhwa themes [name]`                                       | list themes, or print one        |
| `yuhwa plugins [--json]`                                    | list loaded plugins              |
| `yuhwa help [command\|all] [--json]`                        | help, or every option as JSON    |
| `yuhwa -v`, `yuhwa -h`                                      | version, help                    |

`render`, `check`, `convert` and `url` detect yuhwa, JSON, SQL schemas, git
logs and [supported Mermaid diagrams](./mermaid#what-converts). Pass `-` to
read stdin.

### Help and exit status

`yuhwa help edit` (or `yuhwa edit --help`) prints one command with options and
examples, `yuhwa help all` prints every command. A misspelled command or option
gets a suggestion:

```sh
$ yuhwa render diagram.yu --thme ocean
yuhwa render: unknown option --thme (did you mean --theme?)
usage: yuhwa render <file|-|source> [options]
```

| exit status | meaning                                                           |
| ----------- | ----------------------------------------------------------------- |
| `0`         | success                                                           |
| `1`         | the diagram has errors, or the command failed (a missing file)    |
| `2`         | usage error: an unknown command or option, a missing or bad value |

For scripts and AI agents, `yuhwa help --json` prints every command, option
and exit status as data; `yuhwa help <command> --json` prints one. A command
run with `--json` that fails prints the error as JSON on stdout:

```json
{ "ok": false, "error": { "message": "nofile.yu: no such file", "kind": "error", "command": "check" } }
```

`kind` is `usage` for exit status 2.

Imports read `.yu` files from disk, relative to the importing file (the
current directory for stdin). See [Imports](./panels#imports).

### Kit and variables

`render`, `check`, `lint` and `md` use the nearest `yuhwa.kit.yu`, from the
diagram's folder (the current folder for stdin and `-e`) up to the repository
root. See [One kit for every diagram](./themes#one-kit-for-every-diagram).

| flag               | does                                                                             |
| ------------------ | -------------------------------------------------------------------------------- |
| `--kit file.yu`    | use this kit instead (repeatable; later kits win)                                |
| `--no-kit`         | use no kit                                                                       |
| `--var name=value` | set `$name` for every diagram (repeatable); wins over the kit, not over the file |

## render

```sh
yuhwa render diagram.yu -o diagram.svg [--theme midnight]
yuhwa render - < diagram.yu > diagram.svg
yuhwa render "a -> b -> c" -o chain.svg
yuhwa render -e $'a -> b\nb -> c' > diagram.svg
```

Writes the SVG to stdout unless `-o` is given. `--theme` overrides the
`theme:` setting with a theme name, a [theme file](./themes#theme-files)
(`--theme ./brand.yu`) or a [theme pair](./themes#dark-mode)
(`--theme 'sepia, ocean'`), which gives one SVG that follows dark mode.
`--scheme light` or `--scheme dark` draws one side only.

Give source instead of a file with `-e` (or `--source`). An argument that names
no file but reads as source (an arrow, a `--` edge or a newline) works too, so
`yuhwa "a -> b"` renders. `check`, `url` and `convert` take source the same
way; diagnostics name it `<source>`, and imports resolve from the current
folder.

`--html`, or an `-o` path ending in `.html`, writes a self-contained page with
a full-window pan and zoom viewer.

```sh
yuhwa render big.yu -o big.html
```

`--png`, or an `-o` path ending in `.png`, writes a PNG. `--scale n` sets
pixels per SVG unit (default 2). It needs the optional `@resvg/resvg-js`:

::: code-group

```sh [npm]
npm install -D @resvg/resvg-js
yuhwa render diagram.yu -o diagram.png --scale 3
```

```sh [pnpm]
pnpm add -D @resvg/resvg-js
yuhwa render diagram.yu -o diagram.png --scale 3
```

:::

The PNG uses system fonts. `--font` adds a font file or folder (repeatable);
`--no-system-fonts` uses only those. See
[Fonts](./fonts.md#png-from-the-command-line).

::: tip Through npx or pnpm dlx
A plain `npx yuhwa` or `pnpm dlx yuhwa` does not fetch `@resvg/resvg-js`:
PNG output fails with "PNG output needs @resvg/resvg-js". Name both packages:
:::

::: code-group

```sh [npm]
npx -p yuhwa -p @resvg/resvg-js yuhwa render diagram.yu -o diagram.png
```

```sh [pnpm]
pnpm --package=yuhwa --package=@resvg/resvg-js dlx yuhwa render diagram.yu -o diagram.png
```

:::

`--text`, or an `-o` path ending in `.txt`, draws box-drawing characters for a
terminal, commit message or code comment. `--ascii` uses plain ASCII. Nodes,
groups, edges, labels and arrowheads carry over; colors, icons and shapes do
not. Every built-in panel has a text form; a plugin panel without one leaves a
`[kind id: no text form]` line.

```sh
yuhwa render -e "user -> api: calls" --text
```

```text
╭──────────╮ calls     ╭──────────╮
│   user   │──────────▶│   api    │
╰──────────╯           ╰──────────╯
```

From a Markdown file, `render` draws one block: `--block n` (from 0, default
the first).

```sh
yuhwa render README.md --block 1 -o second.svg
```

## check

```sh
yuhwa check diagram.yu
yuhwa check docs/*.yu
yuhwa check diagram.yu --json
yuhwa check diagram.yu --strict
```

Checks files and writes no images. Each file gets a summary such as
`file: ok (yuhwa, N diagnostic(s))`; warnings and errors go to stderr as
`file:line: severity: message`. `--json` prints a report to stdout:

```json
{
  "file": "diagram.yu",
  "ok": true,
  "format": "yuhwa",
  "nodes": 2,
  "edges": 1,
  "groups": 0,
  "panels": 0,
  "diagnostics": [{ "line": 1, "severity": "warning", "message": "Unknown color \"bleu\" (did you mean \"blue\"?)" }]
}
```

With several files, `--json` prints an array of these reports.

### Markdown files

```sh
yuhwa check README.md docs/*.md
yuhwa check docs/*.mdx --lang yuhwa,yu,mermaid
```

A `.md`, `.mdx` or `.markdown` file is checked block by block. Blocks are:

- fences in the languages `yuhwa` and `yu`;
- `<!--yuhwa name … -->` comments, as written by `yuhwa md`.

`--lang` replaces the fence languages (comma-separated). Fences with
`no-render` are skipped, as in the docs integrations. A fence in another
language is skipped with everything inside it, so a ` ```markdown ` fence that
shows a yuhwa block is not checked.

Line numbers point into the Markdown file. The summary reads
`file.md: ok (markdown, N block(s), N diagnostic(s))`. A page without blocks
is ok and says `no yuhwa blocks found`.

`--json` prints one report per Markdown file with the same keys,
`format: "markdown"` and counts summed over all blocks. Each diagnostic also
has `block`, the block's index, and `blocks` lists every block:

```json
{
  "file": "README.md",
  "ok": false,
  "format": "markdown",
  "nodes": 5,
  "edges": 2,
  "groups": 0,
  "diagnostics": [{ "line": 15, "message": "…", "severity": "error", "block": 1 }],
  "blocks": [
    {
      "index": 0,
      "lang": "yuhwa",
      "name": "checkout",
      "line": 3,
      "ok": true,
      "format": "yuhwa",
      "nodes": 2,
      "edges": 1,
      "groups": 0
    },
    { "index": 1, "lang": "yu", "line": 13, "ok": false, "format": "yuhwa", "nodes": 3, "edges": 1, "groups": 0 }
  ]
}
```

`line` is the line of the opening fence. `lang` is `comment` for a
`<!--yuhwa -->` block. A page without blocks has `blocks: []` and
`note: "no yuhwa blocks found"`.

`render` and `check` exit with status 1 when the source has errors. Warnings
leave the exit status alone but point at real mistakes: a node renamed by an
edge, a node moved between groups, a `layout` line for a node that no longer
exists, an edge to a misspelled node id. Fix them too. `check --strict` fails
on warnings as well (exit status 1, `ok: false`); use it in CI and agent loops.

### Layout check

```sh
yuhwa check diagram.yu --fit
```

`--fit` warns where text likely runs past its box or the canvas (`overflow`)
or covers other text (`overlap`). Widths are estimated, so findings are hints.
`lint --fit` does the same.

## lint

```sh
yuhwa lint docs/*.yu README.md
yuhwa lint diagram.yu --fix
```

`lint` reports everything `check` does, plus things that render fine but should
not stay:

- a class, `$variable` or `def` component that is never used;
- the same edge drawn twice;
- a `.yu` file, or a diagram block in Markdown, that is not formatted.

A file that draws nothing is a library for imports: its definitions and
exports count as used.

`lint` exits with status 1 on any finding, warnings included, for CI and
pre-commit hooks. `--fix` formats `.yu` files in place; other findings name
their fix. Markdown files are linted block by block, like `check`; `--fix`
formats their ` ```yuhwa ` blocks and `<!--yuhwa` comments and leaves the rest
alone, as well as `no-render` and JSON blocks. `--json` prints
`{ file, ok, diagnostics }`, with `fixed: true` when the file was formatted.

The language server shows the same findings as hints; unused definitions are
greyed out.

## convert

```sh
yuhwa convert flow.mmd -o flow.yu
yuhwa convert diagram.json
```

Turns a [Mermaid diagram](./mermaid#what-converts), a JSON diagram, a SQL
schema or a git log into yuhwa source.

## from

```sh
yuhwa from git [dir] [revs...] [--max 40] [--since date] [--main name] [--all] [--activity]
yuhwa from files [dir] [--depth 3|all] [--sizes] [--no-git]
yuhwa from sql <file|->
yuhwa from class [paths...] [--exported] [--no-assoc]
yuhwa from data <file|-> [--as kind] [--type t] [--col role=Column]
yuhwa from deps [dir] [--external] [--production]
```

Draws a git history or activity, a file tree, a SQL schema, TypeScript
classes, a data table (CSV, TSV, JSON, Markdown) or package dependencies. It
prints yuhwa source, or renders it when `-o` names an image or a render flag
such as `--png` is given. `--title` names the diagram. `--set key=value`
(repeatable) sets a panel option or setting, and `--direction` is short for
`--set direction=…`. See [From real data](./real-data).

```sh
# what went into a release
yuhwa from git v1.0..HEAD -o release.svg

# tickets per person
yuhwa from data jira.csv --as chart --col label=Assignee

# newest commit first, on the left, in the paper theme
yuhwa from git --direction left --set theme=paper

# the schema of a live database
pg_dump --schema-only shop | yuhwa from sql - -o schema.svg
```

The [editor](./editor#import) imports the same data, except folders: a browser
cannot run git or read a repository.

## md

```sh
yuhwa md README.md docs/*.md [--out-dir diagrams] [--no-dark] [--keep-fences] [--view[=base]]
```

Renders every yuhwa block in Markdown files; see
[Markdown and GitHub](./markdown). `--view` links each image to a pan and zoom
viewer ([Zoom and pan on GitHub](./embedding#on-github)).

## edit

```sh
yuhwa edit diagram.yu [--port 4747] [--no-open]
yuhwa edit README.md --block 1
```

Opens the [visual editor](./editor) on a local file. Saving writes back into
the file and any imported `.yu` files you changed. `--block n` picks the n-th
diagram (from 0) in a Markdown file.

A `.yu` file that does not exist is created with a starter diagram, and a name
without an extension gets `.yu` (`yuhwa edit architecture` opens
`architecture.yu`). When port 4747 is taken, the editor tries the next ones,
unless you set `--port`.

## serve and url

```sh
yuhwa serve [--port 4749] [--host 127.0.0.1] [--timeout 10]
yuhwa url diagram.yu [--base http://localhost:4749] [--view]
```

The HTTP render service and its [image URLs](./embedding#image-urls).
`url --view` prints a link to a pan and zoom viewer instead: the hosted one, or
`/yuhwa/view/…` on your server with `--base`.

## guide and themes

```sh
yuhwa guide            # the language reference, written for AI agents (alias: llms)
yuhwa guide kanban     # one panel kind: example and options
yuhwa themes            # list the themes, the kit's own included
yuhwa themes midnight   # midnight as a theme with every key, to copy and change
```

## plugins

Every command loads the plugins of the nearest `yuhwa.config.ts`, `.js` or
`.json` ([Loading plugins](./plugins#loading-plugins)) and those named with
`--plugin <module>`; their panel kinds appear in `yuhwa guide`. The config's
[defaults](./plugins#project-defaults) apply too. `yuhwa plugins` lists each
plugin with what it adds.
