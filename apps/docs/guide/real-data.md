# From real data

`yuhwa from` draws what a project already has: git history, file tree,
database schema, classes and dependencies, plus exported tables such as sales
figures, ticket lists and project plans. The result is ordinary yuhwa source.

```sh
yuhwa from git                     # the history of the repository you are in
yuhwa from files src                # the files under src, with their git status
yuhwa from sql schema.sql          # tables and foreign keys as an ER diagram
yuhwa from class src/models        # classes, interfaces and enums of TypeScript files
yuhwa from data sales.csv          # a table as a chart, a board, a plan, an org chart …
yuhwa from git --activity          # commits per day as a heatmap
yuhwa from deps                    # which package of a workspace uses which
```

Each prints yuhwa source. `-o` takes a `.yu` file to save it, or an image path
(`.svg`, `.png`, `.html`, `.txt`) to render in one step:

```sh
yuhwa from git -o history.svg
yuhwa from sql schema.sql -o schema.yu
```

`--title` names the diagram. Render flags such as `--theme`, `--png` and
`--text` work as for `render`.

| you have                           | run                   | you get                                      |
| ---------------------------------- | --------------------- | -------------------------------------------- |
| a git repository                   | `from git`            | [branches and merges](#git-history)          |
| a git repository                   | `from git --activity` | [commits per day](#activity)                 |
| a folder                           | `from files`          | [a file tree with git status](#file-tree)    |
| a SQL dump or migration            | `from sql`            | [an ER diagram](#sql-schema)                 |
| TypeScript files                   | `from class`          | [a class diagram](#class-diagram)            |
| a CSV, TSV, JSON or Markdown table | `from data`           | [a chart, board, plan, org chart …](#tables) |
| a `package.json` or a workspace    | `from deps`           | [a dependency graph](#dependencies)          |

## Diagram options

`--set key=value` (repeatable) sets an option of the result. A key the panel
takes goes into its header (`direction` of a git history, `type` of a chart);
any other key is a [setting](./syntax#settings) on its own line (`theme`,
`accent`). `--direction` is short for `--set direction=…`:

```sh
yuhwa from git --direction left              # newest commit on the left
yuhwa from sql schema.sql --direction down   # tables top to bottom
yuhwa from data sales.csv --set type=pie --set theme=paper
yuhwa from deps --set color=green -o deps.svg
```

A key that is neither a panel option nor a setting stops with an error.

## Git history

```sh
yuhwa from git [dir] [revs...] [--max 40] [--since 2.weeks] [--main develop] [--all]
```

Draws the last `--max` commits (default 40) of every local branch and tag as a
[git panel](../diagrams/git). Name revisions (`main feature/x`, `v1.0..HEAD`)
to draw only those; `--all` adds remote branches. The folder is the current one
unless the first argument names another: `yuhwa from git ../shop main`.

Branch lanes are rebuilt from the parent links:

- The trunk takes the left lane. It is `main`, `master`, `trunk` or `develop`, unless `--main` names another branch.
- Every other branch claims the commits it reaches by first parents.
- A deleted branch is named after the merge that brought it in, such as `Merge branch 'fix/cache'` or `Merge pull request #12 from user/fix-cache`.
- Every commit keeps its short hash as `id` and its tags.

```yuhwa
git history "shop" {
  direction: up

  commit init [id: dac7aa7, tag: v0.1.0]
  branch feature/login from dac7aa7
  commit login form [id: a204d55]
  checkout main
  commit fix typo [id: 159e4f1]
  branch fix/cache from 159e4f1
  commit cache headers [id: 499317d]
  checkout main
  merge fix/cache Merge branch 'fix/cache' [id: c24f701, tag: v0.1.1]
  checkout feature/login
  commit oauth [id: ab6d00b]
  checkout main
  merge feature/login Merge branch 'feature/login' [id: f54a8c5, tag: v0.2.0]
  commit docs [id: ffc97af]
}
```

`render`, `convert` and the library also detect a log you already have:

```sh
git log --format='%h%x09%p%x09%D%x09%s' -30 | yuhwa render - -o history.svg
```

::: tip
A branch forked before `--max` starts from the oldest commit drawn. Raise
`--max` or use `--since` when a long-lived branch looks wrong.
:::

### Activity

```sh
yuhwa from git --activity [--since 1.year]
```

Draws commits per day as a [calendar heatmap](../diagrams/calendar). `--since`
sets how far back (default one year). Name revisions, such as `main`, to count
only their commits.

```yuhwa
calendar commits "shop" {
  type: heatmap
  unit: commits
  from: 2026-01-05
  to: 2026-02-27

  2026-01-05: 3
  2026-01-06: 7
  2026-01-08: 2
  2026-01-13: 5
  2026-01-21: 9
  2026-02-02: 4
  2026-02-10: 6
  2026-02-11: 1
  2026-02-24: 8
}
```

## File tree

```sh
yuhwa from files [dir] [--depth 3] [--sizes] [--no-git]
```

Draws the files under `dir` as a [files panel](../diagrams/files).

- **Which files:** in a git repository, the tree holds the files git tracks plus new files that are not ignored.
- **Git status:** each file is marked `added`, `modified`, `deleted` or `renamed`. Deleted files stay in the tree.
- **`--no-git`:** walks the folder instead. It skips `node_modules`, `.git` and build output.
- **`--depth`:** folders deeper than this are drawn closed, with the number of files they hold. The default is 3, and `--depth all` draws everything.
- **`--sizes`:** adds a size column.

```yuhwa
files app "app" {
  sort: folders

  docs/
    old.md [deleted]
  src/
    cli/
      args.ts [added]
      main.ts
    index.ts [modified, size: "4.2 KB"]
  test/
    index.test.ts
  package.json [size: "812 B"]
  README.md
}
```

## SQL schema

```sh
yuhwa from sql schema.sql
pg_dump --schema-only mydb | yuhwa from sql - -o schema.svg
```

Reads `CREATE TABLE` statements and draws one card per table, with columns,
types and keys marked `PK`, `FK` and `UK`. Foreign keys (`REFERENCES`,
`FOREIGN KEY`, `ALTER TABLE … ADD CONSTRAINT`) become edges with their
cardinality. PostgreSQL, MySQL and SQLite dumps work; other statements are
skipped. `yuhwa render schema.sql` detects SQL and draws it directly. This
`schema.sql`:

```sql
CREATE TABLE users (
  id bigint PRIMARY KEY,
  email text UNIQUE NOT NULL
);

CREATE TABLE orders (
  id bigint PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users (id),
  total numeric(10, 2)
);
```

becomes:

```yuhwa
direction: right

users "users" {
  | PK | id | bigint |
  | UK | email | text |
}
orders "orders" {
  | PK | id | bigint |
  | FK | user_id | bigint |
  |    | total | numeric(10, 2) |
}

orders -- users: "user_id" [caption: "0..n to 1"]
```

## Class diagram

```sh
yuhwa from class src/models [--exported] [--no-assoc]
```

Reads TypeScript files (`.ts`, `.tsx`, `.mts`, `.cts`, not `.d.ts`) and draws
their classes, interfaces, enums and object types:

- Members are listed with `+`, `-` or `#` for their visibility.
- `extends` and `implements` become open-headed edges.
- A field typed as another drawn class becomes an association. `--no-assoc` leaves those out.
- `--exported` draws only exported declarations.
- When the classes come from more than one file, each file becomes a group.

No TypeScript install is needed: yuhwa reads declarations with its own
scanner, in any version and in the browser. Function bodies are skipped, and a
file it cannot read becomes a warning. This `models.ts`:

```ts
export interface Entity {
  id: string;
}

export abstract class Shape implements Entity {
  id = '';
  protected abstract area(): number;
}

export class Circle extends Shape {
  constructor(private radius: number) {
    super();
  }
  area() {
    return Math.PI * this.radius ** 2;
  }
}

export class Canvas {
  shapes: Shape[] = [];
  add(shape: Shape): void {
    this.shapes.push(shape);
  }
}

export enum Unit {
  Pixel,
  Point,
}
```

`yuhwa from class models.ts` draws:

```yuhwa
direction: down

Entity "Entity" [sub: "«interface»"] {
  +id: string
}
Shape "Shape" [sub: "«abstract»"] {
  +id
  ---
  #abstract area(): number
}
Circle "Circle" {
  -radius: number
  ---
  +area()
}
Canvas "Canvas" {
  +shapes: Shape[]
  ---
  +add(shape: Shape): void
}
Unit "Unit" [sub: "«enum»"] {
  Pixel
  Point
}

Shape ..> Entity: [head: open]
Circle -- Shape: [head: open]
Canvas -> Shape: shapes [caption: "0..n"]
```

The constructor's `private radius` is a field; `shapes: Shape[]` is an
association to many.

## Tables

```sh
yuhwa from data <file|-> [--as kind] [--type t] [--col role=Column]
```

Reads a table and draws the panel its columns suggest. CSV, TSV and
semicolon-separated files (Excel, Google Sheets, Jira, Linear, most CRMs),
JSON arrays of objects and Markdown tables work. Header names decide:
`Status` means a status, `Start date` a start.

| the columns hold                         | drawn as                                                                           |
| ---------------------------------------- | ---------------------------------------------------------------------------------- |
| a source, a target and an amount         | a [sankey](../diagrams/sankey)                                                     |
| names and their manager                  | an [org chart](../diagrams/tree#org-charts)                                        |
| a start date and an end date or duration | a [gantt plan](../diagrams/gantt)                                                  |
| a status and a title                     | a [kanban board](../diagrams/kanban)                                               |
| a name and two numbers                   | a [quadrant](../diagrams/quadrant)                                                 |
| dates and events                         | a [timeline](../diagrams/timeline), or a [calendar](../diagrams/calendar) for many |
| anything else with numbers               | a [chart](../diagrams/chart)                                                       |

The first output line is a comment naming the columns used and the other
panels it can draw. `--as` picks one, `--type` the chart type (`bar`, `line`,
`pie`, …). Cells are read as people write them: `$12,400`, `1.234,50 €`, `12k`,
`(300)` and `45%` are numbers; `2026-03-01`, `01.03.2026` and `03/01/2026` are
dates.

### Sales

A chart sums rows per label. A date column becomes the axis; a column of a few
repeating names, such as a region, becomes one series per name:

```csv
Month,Region,Revenue
2026-01-15,North,"$12,400"
2026-01-20,South,"$8,100"
2026-02-03,North,"$15,000"
2026-02-11,South,"$9,900"
2026-03-09,North,"$18,250"
```

```yuhwa
chart data "sales" {
  type: line

  axes: 2026-01, 2026-02, 2026-03
  North: 12400, 15000, 18250
  South: 8100, 9900, 0
}
```

### Tickets

A Jira, Linear or GitHub export becomes a board. Columns follow the usual
workflow order; key, assignee and priority become ticket fields:

```csv
Issue key,Summary,Status,Assignee,Priority
WEB-1,Login page v2,In Progress,Ana,High
WEB-2,Fix checkout totals,To Do,Ben,Medium
WEB-3,Dark mode,Done,Ana,Low
```

```sh
yuhwa from data issues.csv -o board.svg
```

```yuhwa
kanban data "issues" {
  To Do
    Fix checkout totals [owner: Ben, ticket: WEB-2, priority: medium]
  In Progress
    Login page v2 [owner: Ana, ticket: WEB-1, priority: high]
  Done
    Dark mode [owner: Ana, ticket: WEB-3, priority: low]
}
```

`--as chart` counts tickets per the column whose values repeat most;
`--col label=` picks the column:

```sh
yuhwa from data issues.csv --as chart --col label=Assignee --type bar
```

```yuhwa
chart data "issues" {
  type: bar

  Ana: 2
  Ben: 1
}
```

### Plans

Rows with a start and an end, or a duration such as `5d`, become a plan. A
`Done` or `In progress` status marks the bar, a row that starts and ends on the
same day is a milestone, and a phase or epic column makes sections:

```csv
Epic,Task,Owner,Start,End,Status
Build,API,Ana,2026-01-06,2026-01-16,Done
Build,UI,Ben,2026-01-19,2026-01-30,In progress
Ship,Beta,,2026-02-02,2026-02-02,
```

```yuhwa
gantt data "plan" {
  --- Build ---
  t1 "API" [done, owner: Ana]: 2026-01-06 to 2026-01-16
  t2 "UI" [active, owner: Ben]: 2026-01-19 to 2026-01-30
  --- Ship ---
  t3 "Beta" [milestone]: 0d from 2026-02-02
}
```

### Teams

A name and a manager column become an org chart; a title or role column labels
the boxes:

```csv
Name,Title,Manager
Kim,CEO,
Ana,CTO,Kim
Ben,CFO,Kim
Cleo,Engineer,Ana
Dev,Engineer,Ana
```

```yuhwa
orgchart data "team" {
  Kim [sub: CEO]
    Ana [sub: CTO]
      Cleo [sub: Engineer]
      Dev [sub: Engineer]
    Ben [sub: CFO]
}
```

### Budgets and flows

A source, target and amount become a sankey. Any money notation works:

```csv
From,To,Amount
Revenue,Salaries,"$420,000"
Revenue,Cloud,"$90,000"
Revenue,Marketing,"$120,000"
Marketing,Ads,"$80,000"
Marketing,Events,"$40,000"
```

```yuhwa
sankey data "budget" {
  Revenue,Salaries,420000
  Revenue,Cloud,90000
  Revenue,Marketing,120000
  Marketing,Ads,80000
  Marketing,Events,40000
}
```

### Priorities

A name and two numbers become a quadrant, with the headers as axes. Here the
input is a Markdown table:

```md
| Feature | Effort | Impact |
| ------- | ------ | ------ |
| Search  | 2      | 8      |
| Export  | 7      | 6      |
| Themes  | 3      | 3      |
| SSO     | 8      | 9      |
```

```yuhwa
quadrant data "features" {
  x-axis: Low Effort, High Effort
  y-axis: Low Impact, High Impact
  Search at 0.25 0.89
  Export at 0.88 0.67
  Themes at 0.38 0.33
  SSO at 1 1
}
```

### Releases

Dates with text become a timeline; many dates, such as deploys, a calendar:

```csv
Date,Release
2026-01-12,v1.0 public launch
2026-03-02,v1.1 dark mode
2026-05-18,v2.0 plugins
```

```yuhwa
timeline data "releases" {
  2026-01-12: v1.0 public launch
  2026-03-02: v1.1 dark mode
  2026-05-18: v2.0 plugins
}
```

### Naming columns

When a header does not say what it holds, `--col` names it as `role=Header`:

```sh
yuhwa from data export.csv --col label=Account --col value=ARR,Pipeline
yuhwa from data team.json --col manager="Reports To"
```

The roles are `label`, `value`, `start`, `end`, `duration`, `status`,
`section`, `owner`, `priority`, `progress`, `manager`, `role`, `date`, `text`,
`source`, `target`, `x`, `y`, `id` and `color`. `value` takes several columns,
separated by commas.

## Dependencies

```sh
yuhwa from deps [dir] [--external] [--production]
```

Reads `package.json`. A workspace (npm and yarn `workspaces`, or
`pnpm-workspace.yaml`) gets one node per package and an edge for each package
that uses another; `--external` adds registry packages. A single package draws
all its dependencies. Runtime dependencies are solid lines, dev dashed, peer
dotted; `--production` leaves dev out.

```yuhwa
direction: down

core "@acme/core" [sub: "1.4.0"]
ui "@acme/ui" [sub: "1.4.0"]
web "web"
docs "docs"

ui -> core
web -> ui
web -> core
docs --> ui
```

A single package shows each dependency with its version range. This
`package.json`:

```json
{
  "name": "shop-api",
  "version": "2.3.0",
  "dependencies": { "express": "^5.1.0", "zod": "^4.0.0" },
  "devDependencies": { "vitest": "^3.2.0" },
  "peerDependencies": { "pg": ">=8" }
}
```

draws:

```yuhwa
title: shop-api
direction: right

shop-api "shop-api" [sub: "2.3.0"]

external "external" [dashed] {
  express "express"
  zod "zod"
  vitest "vitest"
  pg "pg"
}

shop-api -> express: "^5.1.0"
shop-api -> zod: "^4.0.0"
shop-api --> vitest: "^3.2.0"
shop-api ..> pg: ">=8"
```

## Recipes

Keep diagrams next to the code and redraw them with a `package.json` script:

```json
{
  "scripts": {
    "diagrams": "yuhwa from git --max 30 -o docs/history.svg && yuhwa from deps -o docs/packages.svg"
  }
}
```

More one-liners:

```sh
# what went into a release, and how busy the last months were
yuhwa from git v1.0..v1.1 -o release.svg
yuhwa from git --activity --since 3.months -o activity.svg

# another repository, without changing into it
yuhwa from git ../shop main --title shop

# a live database: pg_dump and mysqldump both write the DDL yuhwa reads
pg_dump --schema-only shop | yuhwa from sql - -o schema.svg
mysqldump --no-data shop | yuhwa from sql -

# a Jira export as tickets per person, or as a board
yuhwa from data jira.csv --as chart --col label=Assignee
yuhwa from data jira.csv --as kanban

# the open and closed issues of a GitHub repository
gh issue list --state all --json state,title | yuhwa from data - --as kanban

# one part of the codebase as a class diagram
yuhwa from class src/models --exported -o models.svg
```

Save to `.yu` instead of an image to tidy the result by hand in the
[editor](./editor); a later run leaves your copy alone.

## In the editor

**Import** in the [editor](./editor#import) reads the same data:

- **A table:** paste CSV, TSV, a Markdown table or a JSON array, or drop a
  `.csv` file. **table as** picks the panel, as `--as` does.
- **package.json files:** drop one, or several from a workspace at once.
- **TypeScript files:** drop one or more `.ts` files for a class diagram.
- **A SQL schema:** paste it, or drop the `.sql` file.
- **A git history:** a browser cannot run git, so paste its log. The dialog
  shows the command; on a Mac, `pbcopy` copies the output:

```sh
git log --format='%h%x09%p%x09%D%x09%s' -40 | pbcopy
```

A folder (`from files`, `from deps` on a workspace) and `--activity` need the
CLI.

## From code

The importers are exported from `yuhwa` and need no disk or process access
([API](../api#from-real-data)).

```ts
import { fromGitLog, fromSql, fromFiles, fromTable, parseGitStatus } from 'yuhwa';

const { source, warnings } = fromSql(schemaText, { title: 'shop' });
const board = fromTable(csvText, { as: 'kanban', title: 'Sprint 12' });
```
