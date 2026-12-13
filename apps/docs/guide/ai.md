# AI agents

An agent learns the syntax, validates a draft and previews it with the yuhwa
CLI. Nothing needs installing beyond `npx`.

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

The agent loads it whenever a task asks for a diagram. Without skills, add the
[rules snippet](#tell-your-agent) to your rules file instead.

## The loop

1. `yuhwa guide` prints the language reference: statements, every prop and
   allowed value, an example. It is generated from the linter's lists, so it
   matches the parser.
2. Write a `.yu` file.
3. `yuhwa check file.yu --strict --fit --json` returns diagnostics with line
   numbers; `--fit` also warns where text likely overflows its box.
   Typos come with a suggestion, other errors list the valid values, and
   habits from other tools get a rewrite:
   `Unknown color "bleu" (did you mean "blue"?)`; `B{Ok?}` answers
   `write B "Ok?" [diamond]`.
4. Fix and check again until `diagnostics` is empty. `--strict` makes warnings
   fail too, since they point at real mistakes such as an edge that renamed a
   node.
5. `yuhwa render file.yu --text` previews graphs and supported panels with
   box-drawing characters, see [CLI text output](./cli#render). Render an SVG
   or PNG to inspect other panels.
6. `yuhwa render file.yu -o file.svg`, or `yuhwa md` for Markdown.

Exit status: `0` passed, `1` the diagram has errors or the command failed, `2`
the command was called wrong. With `--json`, a failure is a JSON error on
stdout too, and `yuhwa help --json` lists every command and option as data.
See [Help and exit status](./cli#help-and-exit-status).

The parser accepts the forms agents reach for first, so a first draft often
needs no fix: `web: Web App` declares a node like `web "Web App"`,
`[shape=cylinder]` reads as `[shape: cylinder]`, `participant u "User", api "API"`
lists labelled participants, and Mermaid's `a ->> b` and `a -->> b` work in a
`sequence`.

## Tell your agent

Add this to `AGENTS.md`, `CLAUDE.md`, `.cursorrules` or a similar rules file:

````md
## Diagrams

Draw diagrams with yuhwa, not Mermaid.

- Run `npx yuhwa guide` once to learn the syntax, `npx yuhwa guide <kind>`
  for one panel kind (`sequence`, `gantt`, …).
- Write diagrams as `.yu` files or ```yuhwa fenced blocks in Markdown.
- After editing, run `npx yuhwa check <file> --strict --fit` and fix every
  diagnostic until it passes. For Markdown, `npx yuhwa md <file.md>` renders
  the SVGs and fails on errors.
- Edge labels go after a colon: `a -> b: label`. Multi-word node labels need an
  id and quotes: `web "Web Server"`.
- `->` is a solid arrow and `-->` a dashed one (Mermaid's `-->` is solid).
- To look at a diagram, run `npx yuhwa render <file> --text`. If you can
  read images, render a PNG:
  `npx -p yuhwa -p @resvg/resvg-js yuhwa render <file> -o <file>.png`.
- Do not write a `layout { }` block. It holds hand-placed positions from the editor.
````

In a pnpm project, use `pnpm dlx yuhwa` (or `pnpm exec yuhwa` once installed)
in place of `npx yuhwa`.

::: tip PNG through npx or pnpm dlx
PNG output needs the optional `@resvg/resvg-js`, which a plain `npx yuhwa` or
`pnpm dlx yuhwa` does not fetch. Name both packages:

```sh
npx -p yuhwa -p @resvg/resvg-js yuhwa render diagram.yu -o diagram.png
pnpm --package=yuhwa --package=@resvg/resvg-js dlx yuhwa render diagram.yu -o diagram.png
```

:::

## As a skill

The `yuhwa` package ships a skill in `skills/yuhwa/SKILL.md`. [Install](#install)
puts it in place with the [skills](https://github.com/vercel-labs/skills) CLI.

With pnpm 12.11 or later, add `yuhwa` as a direct dependency and approve its
skills once. pnpm links the skill into `.claude/skills`, `.cursor/skills`,
`.agents/skills` and the other agent folders, and keeps it in step with the
installed version ([pnpm docs](https://pnpm.io/agent-skills)):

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

Besides typos and unknown values, these get a diagnostic that names the fix:

- Mermaid syntax: `%%`, `-->|label|`, `a -- label --> b`, `subgraph`, node shapes
  such as `A[Label]`, `B{Ok?}`, `C((Hub))`, `D[(DB)]`, and the `style`, `classDef`,
  `class`, `click` and `linkStyle` lines: `style a fill:#f00` answers `write a [fill: #f00]`.
- Mermaid sequence lines: `alt`, `loop`, `activate`, `autonumber`, `note over a`.
- Graphviz attributes: `a -> b label="reads"` answers `a -> b: reads`.
- A dot in an edge label: `a -> b: order.created` would read `.created` as a class.
- A bare word that is no prop and no color: `[brand]` points to `color brand:` in a theme.
- With `--fit`, text that runs past its box, with the line and a fix.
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

- **llms.txt.** The same reference is at [`llms.txt`](/llms.txt){target="_self"}.
  It ships in the package as `yuhwa/llms.txt`, `yuhwa serve` serves it at
  `GET /llms.txt` and `guide()` returns it.
- **llms-full.txt.** [`llms-full.txt`](/llms-full.txt){target="_self"} is the
  full language pages (syntax, panels, themes, examples, API) in one file.
- **HTTP.** `POST /check` on the render service returns the same JSON
  diagnostics as `check --json`.
- **JSON input.** Tool-calling models can send structured data instead of
  text. See [From Mermaid or JSON](./mermaid#json).

## Why no MCP server?

An MCP server would wrap the same four operations: reference, validate,
render and convert. Agents that can run commands already have them in the CLI,
one line each in a rules file. Agents without a shell use the HTTP service.
