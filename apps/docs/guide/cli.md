# CLI

```sh
npm install -g yuhwa   # or run: npx yuhwa <command>
```

| command                                              | does                             |
| ---------------------------------------------------- | -------------------------------- |
| `yuhwa <file>`                                       | same as `yuhwa render <file>`    |
| `yuhwa render <file\|-> [-o out.svg] [--theme name]` | render to SVG                    |
| `yuhwa check <file...> [--json]`                     | validate without rendering       |
| `yuhwa convert <file\|-> [-o out.yuhwa]`             | Mermaid or JSON to yuhwa         |
| `yuhwa md <file.md...>`                              | render blocks in Markdown        |
| `yuhwa edit <file> [--block n]`                      | open the visual editor           |
| `yuhwa serve`, `yuhwa url <file>`                    | HTTP render service and its URLs |
| `yuhwa guide` (alias `llms`)                         | language reference for AI agents |
| `yuhwa themes`                                       | list themes                      |
| `yuhwa -v`, `yuhwa -h`                               | version, help                    |

Every command that reads a diagram accepts yuhwa, a Mermaid flowchart or JSON.
The format is detected from the content. Pass `-` to read from stdin.

Imports only read `.yuhwa` files.

`import "./other.yuhwa"` lines are read from disk, relative to the file that
imports them. From stdin, they resolve against the current directory. See
[Imports](./panels#imports).

## render

```sh
yuhwa render diagram.yuhwa -o diagram.svg [--theme midnight]
yuhwa render - < diagram.yuhwa > diagram.svg
```

Writes the SVG to stdout unless `-o` is given. `--theme` overrides the
`theme:` setting.

## check

```sh
yuhwa check diagram.yuhwa
yuhwa check docs/*.yuhwa
yuhwa check diagram.yuhwa --json
```

Validates without rendering and takes several files. Each file gets a
`file: ok (yuhwa, N diagnostic(s))` summary line. Warnings and errors go to stderr as
`file:line: severity: message`. `--json` prints a machine-readable report to
stdout:

```json
{
  "file": "diagram.yuhwa",
  "ok": true,
  "format": "yuhwa",
  "nodes": 2,
  "edges": 1,
  "groups": 0,
  "diagnostics": [{ "line": 1, "severity": "warning", "message": "Unknown color \"bleu\" (did you mean \"blue\"?)" }]
}
```

With several files, `--json` prints an array of these reports.

`render` and `check` exit with status 1 when the source has errors.
Warnings do not change the exit status, but they point at real mistakes: a
node renamed by an edge, a node moved between groups, a `layout` line for a
node that no longer exists. Fix them too.

## convert

```sh
yuhwa convert flow.mmd -o flow.yuhwa
yuhwa convert diagram.json
```

Turns a Mermaid flowchart or a JSON diagram into yuhwa source.

## md

```sh
yuhwa md README.md docs/*.md [--out-dir diagrams] [--dark] [--keep-fences]
```

Renders every yuhwa block in Markdown files. See
[Markdown and GitHub](./markdown).

## edit

```sh
yuhwa edit diagram.yuhwa [--port 4747] [--no-open]
yuhwa edit README.md --block 1
```

Opens the [visual editor](./editor) on a local file. Saving writes back into
the file and into imported `.yuhwa` files you changed. `--block n` picks the n-th diagram (from 0) in a Markdown file.

## serve and url

```sh
yuhwa serve [--port 4749] [--host 127.0.0.1]
yuhwa url diagram.yuhwa [--base http://localhost:4749]
```

The HTTP render service and its image URLs. See
[Image URLs](./embedding#image-urls).

## guide and themes

```sh
yuhwa guide    # the language reference, written for AI agents (alias: llms)
yuhwa themes   # list the themes
```
