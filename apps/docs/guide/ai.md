# AI agents

An agent can use the yuhwa CLI to learn the syntax, validate a draft and
preview the result before rendering it.

## Install

Add the yuhwa skill to your agent (Claude Code, Codex, Cursor and others):

::: code-group

```sh [npm]
npx skills add ph1p/yuhwa
```

```sh [pnpm]
pnpm dlx skills add ph1p/yuhwa
```

:::

The agent then loads it whenever a task asks for a diagram. Without skills,
add the [rules snippet](#tell-your-agent) to your rules file. Both run the
`yuhwa` CLI through `npx`, so there is nothing else to install.

## The loop

1. `yuhwa guide` prints a compact language reference: statements, every prop,
   every allowed value, and an example. It is generated from the same lists the
   linter uses, so it always matches the parser.
2. The agent writes a `.yu` file.
3. `yuhwa check file.yu --strict --json` returns diagnostics with line
   numbers. Typos come with a suggestion and other errors list the valid
   values: `Unknown color "bleu" (did you mean "blue"?)`. Habits from other
   tools get a rewrite: `B{Ok?}` answers `write B "Ok?" [diamond]`.
4. The agent fixes the file and checks again until `diagnostics` is empty.
   `--strict` makes warnings fail too, since they point at real mistakes such
   as an edge that renamed a node.
5. `yuhwa render file.yu --text` draws graphs and supported panels with
   box-drawing characters. Use an SVG or PNG preview to inspect other panels.

The exit status tells the cases apart: `0` passed, `1` the diagram has errors
or the command failed, `2` the command was called wrong. With `--json`, a
failure is a JSON error on stdout too, and `yuhwa help --json` lists every
command and option as data. See [Help and exit status](./cli#help-and-exit-status).
See [CLI text output](./cli#render). 6. `yuhwa render file.yu -o file.svg`, or `yuhwa md` for Markdown.

The parser also accepts the forms agents reach for first, so a first draft
often needs no fix at all: `web: Web App` declares a node like
`web "Web App"`, `[shape=cylinder]` reads as `[shape: cylinder]`, and
`participant u "User", api "API"` lists labelled participants, and Mermaid's
`a ->> b` and `a -->> b` work in a `sequence`.

## Tell your agent

Add this to `AGENTS.md`, `CLAUDE.md`, `.cursorrules` or a similar rules file:

````md
## Diagrams

Draw diagrams with yuhwa, not Mermaid.

- Run `npx yuhwa guide` once to learn the syntax.
- Write diagrams as ```yuhwa fenced blocks in Markdown, or as `.yu` files.
- After editing, run `npx yuhwa check <file> --strict` and fix every
  diagnostic until it passes. Markdown files: `check` the `.yu` files,
  or run `yuhwa md`, which fails on errors.
- Edge labels go after a colon: `a -> b: label`. Multi-word node labels need an
  id and quotes: `web "Web Server"`.
- For Markdown files, run `npx yuhwa md <file.md>` to render the SVGs.
- To look at a diagram, run `npx yuhwa render <file> --text`. If you can
  read images, render a PNG:
  `npx -p yuhwa -p @resvg/resvg-js yuhwa render <file> -o <file>.png`.
- Do not write a `layout { }` block. It holds hand-placed positions from the editor.
````

In a pnpm project, write `pnpm dlx yuhwa` (or `pnpm exec yuhwa` once it is
installed) in place of `npx yuhwa`.

::: tip PNG through npx or pnpm dlx
PNG output needs the optional `@resvg/resvg-js` package, which a plain
`npx yuhwa` or `pnpm dlx yuhwa` does not fetch. Name both packages:

```sh
npx -p yuhwa -p @resvg/resvg-js yuhwa render diagram.yu -o diagram.png
pnpm --package=yuhwa --package=@resvg/resvg-js dlx yuhwa render diagram.yu -o diagram.png
```

:::

## As a skill

Agents with skills (Claude Code, Codex and others) load a skill only when a
task needs it. The `yuhwa` package ships this skill in `skills/yuhwa/SKILL.md`.

[Install](#install) puts it in place with the
[skills](https://github.com/vercel-labs/skills) CLI. Or, with pnpm 12.11 or later, add `yuhwa` as a direct dependency and approve its
skills once. pnpm then links the skill into `.claude/skills`, `.cursor/skills`,
`.agents/skills` and the other agent folders of the project, and keeps it in
step with the installed version
([pnpm docs](https://pnpm.io/agent-skills)):

```sh
pnpm add -D yuhwa
pnpm approve
```

`pnpm approve` writes the approval to `pnpm-workspace.yaml`:

```yaml
permissions:
  yuhwa:
    skills: true
```

With other package managers, save the skill as
`.claude/skills/yuhwa/SKILL.md` (or your agent's skill folder):

<<< @/../../packages/core/skills/yuhwa/SKILL.md{md}

## What the diagnostics catch

Besides typos and unknown values, these mistakes get a warning or error that
names the fix:

- Mermaid syntax: `%%`, `-->|label|`, `subgraph`, `A[Label]`.
- Graphviz attributes: `a -> b label="reads"` answers `a -> b: reads`.
- `#` comments, at the start or end of a line.
- Labels or props in a one-line group, `group g { a "API" }`, which lists ids only.
- Multi-word labels without quotes: `Web Server -> db`.
- `a -> b [dashed]`: edge props on a node.
- `a -> b "calls"`: a second label renames node `b`.
- `api -> dbb` next to `db "Postgres"`: an edge to a misspelled id would draw
  a second, unlabelled box.
- A node declared in two groups.
- A `layout` line for a node or group that no longer exists.

The [cheatsheet](./cheatsheet#common-mistakes) shows each with its fix.

## Without a shell

- **llms.txt.** The same reference is published at
  [`llms.txt`](/llms.txt){target="_self"}. It also ships in the package as
  `yuhwa/llms.txt`, is served by `yuhwa serve` at `GET /llms.txt` and is
  returned by `guide()`.
- **llms-full.txt.** [`llms-full.txt`](/llms-full.txt){target="_self"} holds
  the full language pages (syntax, panels, themes, examples, API) as one file.
- **HTTP.** `POST /check` on the render service returns the same JSON
  diagnostics as `check --json`.
- **JSON input.** Tool-calling models can send structured data instead of
  text. See [From Mermaid or JSON](./mermaid#json).

## Why no MCP server?

An MCP server would wrap the same four operations: reference, validate,
render and convert. Agents that can run commands already have them through the
CLI, and every command is one line in a rules file. Agents without a shell can
use the HTTP service. Fewer moving parts means less to install and configure.
