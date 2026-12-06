# From real data

`yuhwa from` draws what a project already has: its git history, its file
tree, its database schema, its classes and its dependencies. It also draws
the tables everyone exports, from sales figures to ticket lists and project
plans. The result is ordinary yuhwa
source. Render it as it is, or save it and edit it like any other diagram.

```sh
yuhwa from git                     # the history of the repository you are in
yuhwa from tree src                # the files under src, with their git status
yuhwa from sql schema.sql          # tables and foreign keys as an ER diagram
yuhwa from class src/models        # classes, interfaces and enums of TypeScript files
yuhwa from data sales.csv          # a table as a chart, a board, a plan, an org chart …
yuhwa from git --activity          # commits per day as a heatmap
yuhwa from deps                    # which package of a workspace uses which
```

Each prints yuhwa source. Give `-o` a `.yu` file to save it, or an image path
(`.svg`, `.png`, `.html`, `.txt`) to render it in one step:

```sh
yuhwa from git -o history.svg
yuhwa from sql schema.sql -o schema.yu
```

`--title` names the diagram. Other render flags, such as `--theme`, `--png`
and `--text`, work as they do for `render`.

| you have                           | run                   | you get                                      |
| ---------------------------------- | --------------------- | -------------------------------------------- |
| a git repository                   | `from git`            | [branches and merges](#git-history)          |
| a git repository                   | `from git --activity` | [commits per day](#activity)                 |
| a folder                           | `from tree`           | [a file tree with git status](#file-tree)    |
| a SQL dump or migration            | `from sql`            | [an ER diagram](#sql-schema)                 |
| TypeScript files                   | `from class`          | [a class diagram](#class-diagram)            |
| a CSV, TSV, JSON or Markdown table | `from data`           | [a chart, board, plan, org chart …](#tables) |
| a `package.json` or a workspace    | `from deps`           | [a dependency graph](#dependencies)          |

## Diagram options

`--set key=value` sets an option of the diagram that comes out, and repeats
for several. A key the panel takes goes into its header, such as `direction`
of a git history or `type` of a chart. Any other key is a
[setting](./syntax#settings) on its own line, such as `theme` or `accent`.
`--direction` is short for `--set direction=…`:

```sh
yuhwa from git --direction left              # newest commit on the left
yuhwa from sql schema.sql --direction down   # tables top to bottom
yuhwa from data sales.csv --set type=pie --set theme=paper
yuhwa from deps --set color=green -o deps.svg
```

A key that is neither a panel option nor a setting stops with an error, so a
typo does not pass unnoticed.

## Git history

```sh
yuhwa from git [dir] [revs...] [--max 40] [--since 2.weeks] [--main develop] [--all]
```

Draws the last `--max` commits (default 40) of every local branch and tag as
a [git panel](../diagrams/git). Name revisions, such as `main feature/x` or
`v1.0..HEAD`, to draw only those. `--all` adds remote branches. The folder is
the current one unless the first argument names another, so
`yuhwa from git v1.0..HEAD` and `yuhwa from git ../shop main` both work.

The branch lanes are rebuilt from the parent links:

- The trunk takes the lane on the left. It is `main`, `master`, `trunk` or `develop`, unless `--main` names another branch.
- Every other branch claims the commits it reaches by first parents.
- A deleted branch is named after the merge that brought it in, such as `Merge branch 'fix/cache'` or `Merge pull request #12 from user/fix-cache`.
- Every commit keeps its short hash as `id` and its tags.

```yuhwa
git history "shop" [direction: up] {
  commit "init" [id: dac7aa7, tag: v0.1.0]
  branch feature/login from dac7aa7
  commit "login form" [id: a204d55]
  checkout main
  commit "fix typo" [id: 159e4f1]
  branch fix/cache from 159e4f1
  commit "cache headers" [id: 499317d]
  checkout main
  merge fix/cache "Merge branch 'fix/cache'" [id: c24f701, tag: v0.1.1]
  checkout feature/login
  commit "oauth" [id: ab6d00b]
  checkout main
  merge feature/login "Merge branch 'feature/login'" [id: f54a8c5, tag: v0.2.0]
  commit "docs" [id: ffc97af]
}
```

A log you already have works too. The renderer detects this format, so
`render`, `convert` and the library take it straight away:

```sh
git log --format='%h%x09%p%x09%D%x09%s' -30 | yuhwa render - -o history.svg
```

::: tip
A branch whose fork point is older than `--max` starts from the oldest commit
drawn. Raise `--max` or use `--since` when a long-lived branch looks wrong.
:::

### Activity

```sh
yuhwa from git --activity [--since 1.year]
```

Counts the commits per day and draws them as a
[calendar heatmap](../diagrams/calendar), the grid a GitHub profile shows.
`--since` sets how far back it looks, one year by default. Name revisions,
such as `main`, to count only their commits.

```yuhwa
calendar commits "shop" [type: heatmap, unit: commits, from: 2026-01-05, to: 2026-02-27] {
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
yuhwa from tree [dir] [--depth 3] [--sizes] [--no-git]
```

Draws the files under `dir` as a [tree view](../diagrams/treeview).

- **Which files:** in a git repository, the tree holds the files git tracks plus new files that are not ignored.
- **Git status:** each file is marked `added`, `modified`, `deleted` or `renamed`. Deleted files stay in the tree.
- **`--no-git`:** walks the folder instead. It skips `node_modules`, `.git` and build output.
- **`--depth`:** folders deeper than this are drawn closed, with the number of files they hold. The default is 3, and `--depth all` draws everything.
- **`--sizes`:** adds a size column.

```yuhwa
treeview files "app" [sort: folders] {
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

Reads `CREATE TABLE` statements and draws one card per table. Each card lists
its columns with their types and marks keys `PK`, `FK` and `UK`.

Foreign keys become edges with their cardinality. A key comes from
`REFERENCES`, `FOREIGN KEY` or `ALTER TABLE … ADD CONSTRAINT`. Dumps from
PostgreSQL, MySQL and SQLite work. Statements other than tables are skipped.

For example, this `schema.sql`:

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

The renderer detects SQL too, so `yuhwa render schema.sql` draws it directly.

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

No TypeScript install is needed. yuhwa reads the declarations with its own
scanner, so it works with any TypeScript version and also in the browser.
Function bodies are skipped, and a file it cannot read becomes a warning.

For example, this `models.ts`:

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

Shape .. Entity: [head: open]
Circle -- Shape: [head: open]
Canvas -> Shape: shapes [caption: "0..n"]
```

The constructor's `private radius` is a field, and `shapes: Shape[]` an
association to many.

## Tables

```sh
yuhwa from data <file|-> [--as kind] [--type t] [--col role=Column]
```

Reads a table and draws it as the panel its columns suggest. CSV, TSV and
semicolon-separated files work, as Excel, Google Sheets, Jira, Linear and most
CRMs export them. So do JSON arrays of objects and Markdown tables.

The header names decide, so `Status` means a status and `Start date` a start:

| the columns hold                         | drawn as                                                                           |
| ---------------------------------------- | ---------------------------------------------------------------------------------- |
| a source, a target and an amount         | a [sankey](../diagrams/sankey)                                                     |
| names and their manager                  | an [org chart](../diagrams/orgchart)                                               |
| a start date and an end date or duration | a [gantt plan](../diagrams/gantt)                                                  |
| a status and a title                     | a [kanban board](../diagrams/kanban)                                               |
| a name and two numbers                   | a [quadrant](../diagrams/quadrant)                                                 |
| dates and events                         | a [timeline](../diagrams/timeline), or a [calendar](../diagrams/calendar) for many |
| anything else with numbers               | a [chart](../diagrams/chart)                                                       |

The first line of the output is a comment naming the columns it used and the
other panels it can draw. `--as` picks one of them, and `--type` picks the
chart type (`bar`, `line`, `pie`, …).

Cells are read the way people write them: `$12,400`, `1.234,50 €`, `12k`,
`(300)` and `45%` are numbers, and `2026-03-01`, `01.03.2026` and
`03/01/2026` are dates.

### Sales

A chart sums the rows per label. A date column becomes the axis. A column of
a few repeating names, such as a region, becomes one series per name:

```csv
Month,Region,Revenue
2026-01-15,North,"$12,400"
2026-01-20,South,"$8,100"
2026-02-03,North,"$15,000"
2026-02-11,South,"$9,900"
2026-03-09,North,"$18,250"
```

```yuhwa
chart data "sales" [type: line] {
  axes: 2026-01, 2026-02, 2026-03
  North: 12400, 15000, 18250
  South: 8100, 9900, 0
}
```

### Tickets

An export from Jira, Linear or GitHub becomes a board. The columns follow the
usual order of a workflow, and the key, assignee and priority become ticket
fields:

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
    - Fix checkout totals [owner: Ben, ticket: WEB-2, priority: medium]
  In Progress
    - Login page v2 [owner: Ana, ticket: WEB-1, priority: high]
  Done
    - Dark mode [owner: Ana, ticket: WEB-3, priority: low]
}
```

`--as chart` counts the tickets instead, per the column whose values repeat
most. `--col label=` picks that column yourself:

```sh
yuhwa from data issues.csv --as chart --col label=Assignee --type bar
```

```yuhwa
chart data "issues" [type: bar] {
  Ana: 2
  Ben: 1
}
```

### Plans

Rows with a start and an end, or a duration such as `5d`, become a plan. A
`Done` or `In progress` status marks the bar. A row that starts and ends on
the same day is a milestone, and a phase or epic column splits the plan into
sections:

```csv
Epic,Task,Owner,Start,End,Status
Build,API,Ana,2026-01-06,2026-01-16,Done
Build,UI,Ben,2026-01-19,2026-01-30,In progress
Ship,Beta,,2026-02-02,2026-02-02,
```

```yuhwa
gantt data "plan" {
  --- Build ---
  t1 "API" [done, owner: Ana]: 2026-01-06, 2026-01-16
  t2 "UI" [active, owner: Ben]: 2026-01-19, 2026-01-30
  --- Ship ---
  t3 "Beta" [milestone]: 2026-02-02, 0d
}
```

### Teams

A column of names and a column that names each one's manager become an org
chart. A title or role column labels the boxes:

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
  Kim [role: CEO]
    Ana [role: CTO]
      Cleo [role: Engineer]
      Dev [role: Engineer]
    Ben [role: CFO]
}
```

### Budgets and flows

A source, a target and an amount become a sankey. Money in any notation
works:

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

A name and two numbers become a quadrant. The headers name the axes. This one
is a Markdown table, pasted from a README:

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
  x-axis Low Effort -> High Effort
  y-axis Low Impact -> High Impact
  Search: 0.25, 0.89
  Export: 0.88, 0.67
  Themes: 0.38, 0.33
  SSO: 1, 1
}
```

### Releases

Dates with a line of text become a timeline. Many dates, such as a log of
deploys, become a calendar instead:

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

When a header does not say what it holds, `--col` names it. The role comes
first, then the header:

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

Reads `package.json`. In a workspace (npm and yarn `workspaces`, or
`pnpm-workspace.yaml`) it draws one node per package and an edge for each
package that uses another. `--external` adds the packages from the registry.
A single package draws all its dependencies.

Runtime dependencies are solid lines, dev dependencies dashed and peer
dependencies dotted. `--production` leaves dev dependencies out.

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

A single package shows every dependency with its version range. This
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

Keep diagrams of the project next to its code. A script in `package.json`
redraws them whenever you run it:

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

Save to `.yu` instead of an image when you want to tidy the result by hand.
The [editor](./editor) opens it, and a later run does not touch your copy.

## In the editor

**Import** in the [editor](./editor#import) reads the same data without a
terminal:

- **A table:** paste CSV, TSV, a Markdown table or a JSON array, or drop a
  `.csv` file. **table as** picks the panel, as `--as` does.
- **package.json files:** drop one, or several from a workspace at once.
- **TypeScript files:** drop one or more `.ts` files for a class diagram.
- **A SQL schema:** paste it, or drop the `.sql` file.
- **A git history:** a browser cannot run git, so paste its log. The dialog
  shows the command; on a Mac, `pbcopy` puts the log on the clipboard:

```sh
git log --format='%h%x09%p%x09%D%x09%s' -40 | pbcopy
```

A folder (`from tree`, `from deps` on a workspace) and `--activity` need the
CLI.

## From code

The importers are exported from `yuhwa` and run anywhere, without disk or
process access. See [the API](../api#from-real-data).

```ts
import { fromGitLog, fromSql, fromFiles, fromTable, parseGitStatus } from 'yuhwa';

const { source, warnings } = fromSql(schemaText, { title: 'shop' });
const board = fromTable(csvText, { as: 'kanban', title: 'Sprint 12' });
```
