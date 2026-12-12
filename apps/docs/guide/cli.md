# CLI

::: code-group

```sh [npm]
npm install -g yuhwa   # or run: npx yuhwa <command>
```

```sh [pnpm]
pnpm add -g yuhwa     # or run: pnpm dlx yuhwa <command>
```

:::

A global install adds two names for the CLI, `yu` and `yuhwa`. The CLI
requires Node.js 22 or later.

In a project that has `yuhwa` installed, `npx yuhwa` runs that installed
version. With pnpm, use `pnpm exec yuhwa` for the project's installed version
or `pnpm dlx yuhwa` to run a temporary copy.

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

`render`, `check` and `convert` detect yuhwa, JSON, SQL schemas, git logs and
supported Mermaid diagrams from the input. `url` accepts the same input and encodes it for the
viewer or render service. Pass `-` to read from stdin. See
[What converts](./mermaid#what-converts) for the supported Mermaid types.

### Help and exit status

`yuhwa --help` lists the commands. `yuhwa help edit` (or `yuhwa edit --help`)
prints one command with its options and examples, and `yuhwa help all` prints
every command. A misspelled command or option gets a suggestion:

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
and exit status as data, and `yuhwa help <command> --json` prints one. When a
command run with `--json` fails, it prints the error as JSON on stdout:

```json
{ "ok": false, "error": { "message": "nofile.yu: no such file", "kind": "error", "command": "check" } }
```

`kind` is `usage` for exit status 2.

Imports only read `.yu` files.

`import "./other.yu"` lines are read from disk, relative to the file that
imports them. From stdin, they resolve against the current directory. See
[Imports](./panels#imports).

### Kit and variables

`render`, `check`, `lint` and `md` use the nearest `yuhwa.kit.yu`, looking
from the diagram's folder (the current folder for stdin and `-e`) up to the
repository root. Its themes, settings, classes, variables and components apply
to every diagram, as described in
[One kit for every diagram](./themes#one-kit-for-every-diagram).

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
`theme:` setting. It takes a theme name or a
[theme file](./themes#theme-files): `--theme ./brand.yu`. A [theme pair](./themes#dark-mode),
`--theme 'sepia, ocean'`, gives one SVG that follows dark mode; `--scheme light` or `--scheme dark` draws one side only.

Instead of a file, give the source itself with `-e` (or `--source`). An
argument that names no file but reads as source (an arrow, a `--` edge or a
newline) works too, so `yuhwa "a -> b"` renders straight away. `check`,
`url` and `convert` take source the same way, and diagnostics name it
`<source>`. Its imports resolve from the current folder.

`--html`, or an `-o` path ending in `.html`, writes a page instead: the
diagram in a full-window pan and zoom viewer, with no files to load.

```sh
yuhwa render big.yu -o big.html
```

`--png`, or an `-o` path ending in `.png`, writes a PNG. `--scale n` sets
the pixels per SVG unit (default 2). PNG output needs the optional
`@resvg/resvg-js` package, since Node has no canvas:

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

The PNG uses fonts installed on the system. `--font` adds a font file or a
folder of them, and can be repeated. `--no-system-fonts` uses only those
fonts. See [Fonts](./fonts.md#png-from-the-command-line).

::: tip Through npx or pnpm dlx
A plain `npx yuhwa` or `pnpm dlx yuhwa` does not fetch `@resvg/resvg-js`, so
PNG output fails with "PNG output needs @resvg/resvg-js". Name both packages
to fetch them for one run, without installing anything:
:::

::: code-group

```sh [npm]
npx -p yuhwa -p @resvg/resvg-js yuhwa render diagram.yu -o diagram.png
```

```sh [pnpm]
pnpm --package=yuhwa --package=@resvg/resvg-js dlx yuhwa render diagram.yu -o diagram.png
```

:::

`--text`, or an `-o` path ending in `.txt`, draws the diagram with
box-drawing characters instead: for a terminal, a commit message or a code
comment. `--ascii` uses plain ASCII only. Nodes, groups, edges, labels and
arrowheads carry over. The text renderer omits colors, icons and shapes.
Every built-in panel has a text form. A plugin panel without one leaves a
`[kind id: no text form]` line.

```sh
yuhwa render -e "user -> api: calls" --text
```

```text
╭──────────╮ calls     ╭──────────╮
│   user   │──────────▶│   api    │
╰──────────╯           ╰──────────╯
```

From a Markdown file, `render` draws one block. `--block n` picks it,
counting from 0. The default is the first block.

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

Checks one or more files without writing any output images. Each file gets a
summary such as `file: ok (yuhwa, N diagnostic(s))`. Warnings and errors go to stderr as
`file:line: severity: message`. `--json` prints a machine-readable report to
stdout:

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

A `.md`, `.mdx` or `.markdown` file is checked block by block. These blocks
count:

- fences in the languages `yuhwa` and `yu`;
- `<!--yuhwa name … -->` comments, as written by `yuhwa md`.

`--lang` replaces the fence languages, comma-separated. Fences with
`no-render` are skipped, like the docs integrations skip them. A fence in
another language is skipped with everything inside it, so a ` ```markdown `
fence that shows a yuhwa block is not checked.

Line numbers point into the Markdown file. The summary line reads
`file.md: ok (markdown, N block(s), N diagnostic(s))`. A page without blocks
is ok and says `no yuhwa blocks found`.

`--json` prints one report per Markdown file. It has the same keys, with
`format: "markdown"` and the counts summed over all blocks. Each diagnostic
also has `block`, the block's index. `blocks` lists every block:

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

`render` and `check` exit with status 1 when the source has errors.
Warnings do not change the exit status, but they point at real mistakes: a
node renamed by an edge, a node moved between groups, a `layout` line for a
node that no longer exists, an edge to a misspelled node id. Fix them too.
`check --strict` fails on warnings as well: exit status 1 and `ok: false`.
Use it in CI and in agent loops.

### Layout check

```sh
yuhwa check diagram.yu --fit
```

`--fit` warns where text likely runs past its box or the canvas (`overflow`)
or covers other text (`overlap`). Widths are estimated, so treat findings as
hints. `lint --fit` does the same.

## lint

```sh
yuhwa lint docs/*.yu README.md
yuhwa lint diagram.yu --fix
```

`lint` reports everything `check` does, plus things that render fine but
should not stay in the file:

- a class, `$variable` or `def` component that is never used;
- the same edge drawn twice;
- a `.yu` file, or a diagram block in Markdown, that is not formatted.

A file that draws nothing is a library for imports, so its definitions count
as used. So does anything it exports.

`lint` exits with status 1 on any finding, warnings included, which makes it
fit for CI and pre-commit hooks. `--fix` formats `.yu` files in place; the
other findings name their fix. Markdown files are linted block by block, like
`check`, and `--fix` formats their ` ```yuhwa ` blocks and `<!--yuhwa`
comments, leaving the rest of the page as it is. `no-render` blocks and JSON
blocks are not touched. `--json` prints `{ file, ok, diagnostics }`, with
`fixed: true` when the file was formatted.

The language server shows the same findings as hints in the editor. Unused
definitions are greyed out.

## convert

```sh
yuhwa convert flow.mmd -o flow.yu
yuhwa convert diagram.json
```

Turns a [supported Mermaid diagram](./mermaid#what-converts), a JSON
diagram, a SQL schema or a git log into yuhwa source.

## from

```sh
yuhwa from git [dir] [revs...] [--max 40] [--since date] [--main name] [--all] [--activity]
yuhwa from files [dir] [--depth 3|all] [--sizes] [--no-git]
yuhwa from sql <file|->
yuhwa from class [paths...] [--exported] [--no-assoc]
yuhwa from data <file|-> [--as kind] [--type t] [--col role=Column]
yuhwa from deps [dir] [--external] [--production]
```

Draws a git history or commit activity, a file tree, a SQL schema, the
classes of TypeScript files, a table of data (CSV, TSV, JSON, Markdown) or
the dependencies of packages. It prints yuhwa source, or renders it when `-o` names an image or a
render flag such as `--png` is given. `--title` names the diagram.
`--set key=value` (repeatable) sets a panel option or a setting of the
result, and `--direction` is short for `--set direction=…`. See
[From real data](./real-data).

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

The [editor](./editor#import) imports the same data, except the folders: a
browser cannot run git or read a repository.

## md

```sh
yuhwa md README.md docs/*.md [--out-dir diagrams] [--no-dark] [--keep-fences] [--view[=base]]
```

`--view` links each image to a pan and zoom viewer of the diagram. See
[Zoom and pan on GitHub](./embedding#on-github).

Renders every yuhwa block in Markdown files. See
[Markdown and GitHub](./markdown).

## edit

```sh
yuhwa edit diagram.yu [--port 4747] [--no-open]
yuhwa edit README.md --block 1
```

Opens the [visual editor](./editor) on a local file. Saving writes back into
the file and into imported `.yu` files you changed. `--block n` picks the n-th diagram (from 0) in a Markdown file.

A `.yu` file that does not exist yet is created with a starter diagram, and a
name without an extension gets `.yu`: `yuhwa edit architecture` opens
`architecture.yu`. When port 4747 is taken, the editor tries the next ones,
unless you set `--port`.

## serve and url

```sh
yuhwa serve [--port 4749] [--host 127.0.0.1]
yuhwa url diagram.yu [--base http://localhost:4749] [--view]
```

The HTTP render service and its image URLs. See
[Image URLs](./embedding#image-urls). `url --view` prints a link to a pan and
zoom viewer instead: the hosted one, or `/yuhwa/view/…` on your server with
`--base`.

## guide and themes

```sh
yuhwa guide            # the language reference, written for AI agents (alias: llms)
yuhwa guide kanban     # one panel kind: example and options
yuhwa themes            # list the themes, the kit's own included
yuhwa themes midnight   # midnight as a theme with every key, to copy and change
```

## plugins

Every command loads the plugins of the nearest `yuhwa.config.ts`, `.js` or `.json` (see
[Loading plugins](./plugins#loading-plugins)) and those `--plugin <module>`
names. Their panel kinds are in `yuhwa guide`. The config's
[defaults](./plugins#project-defaults) apply to every command too. `yuhwa plugins` lists each plugin
with what it adds.
