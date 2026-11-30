/**
 * Blocks for the Insert menu. `{id}` becomes a free id. Panel kinds that a
 * plugin registers without a snippet here get a generic block from their
 * `syntax` line.
 */
export interface Snippet {
  label: string;
  /** optgroup */
  group: 'Panels' | 'Graph';
  /** prefix for the generated id */
  id: string;
  text: string;
}

export const SNIPPETS: Snippet[] = [
  {
    label: 'Sequence diagram',
    group: 'Panels',
    id: 'seq',
    text: `sequence {id} "Checkout" [numbered] {
  actor user "Customer" [purple]
  participant web, api, db
  user -> web: add to cart
  web -> api: POST /orders
  api -> db: insert order
  db --> api: id
  note api: idempotency key
  api --> web: 201 Created
}`,
  },
  {
    label: 'Timeline',
    group: 'Panels',
    id: 'plan',
    text: `timeline {id} "Roadmap" {
  2026 Q1: Private beta
    - 40 design partners
  2026 Q2 [green]: **Launch**
  2026 Q4 [amber]: EU region
}`,
  },
  {
    label: 'Bar chart',
    group: 'Panels',
    id: 'chart',
    text: `chart {id} "Requests by service" [type: bar] {
  api: 420
  web: 310
  worker [amber]: 95
}`,
  },
  {
    label: 'Donut chart',
    group: 'Panels',
    id: 'share',
    text: `chart {id} "Traffic by region" [type: donut, unit: %] {
  EU: 46
  US: 31
  APAC: 23
}`,
  },
  {
    label: 'Line chart',
    group: 'Panels',
    id: 'latency',
    text: `chart {id} "p95 latency" [type: line, unit: ms] {
  Mon: 120
  Tue: 96
  Wed: 140
  Thu: 88
  Fri: 72
}`,
  },
  {
    label: 'Git branches',
    group: 'Panels',
    id: 'git',
    text: `git {id} "Release flow" {
  commit "init" [tag: v1.0]
  checkout -b feature/login
  commit "login form"
  commit "oauth"
  checkout main
  commit "hotfix" [id: fix, type: highlight, tag: v1.0.1]
  merge feature/login [tag: v1.1]
  branch release/1.0 from v1.0 [label: "1.0.x"]
  cherry-pick fix
}`,
  },
  {
    label: 'Mind map',
    group: 'Panels',
    id: 'ideas',
    text: `mindmap {id} "Launch plan" {
  **Launch**
    Marketing [pink]
      Blog posts
      Newsletter
    Product
      Beta [green]
    Sales
}`,
  },
  {
    label: 'File tree',
    group: 'Panels',
    id: 'files',
    text: `treeview {id} "my-app" [sort: folders, chevrons, compact] {
  match *.test.ts [dim]
  src/
    index.ts: entry point
    components/
      Button.tsx [added]
      Button.test.ts
    util.ts [modified, size: 2 KB]
  docs/ [collapsed]
    intro.md
  package.json
  README.md [highlight]
}`,
  },
  {
    label: 'Gantt chart',
    group: 'Panels',
    id: 'plan',
    text: `gantt {id} "Q1 plan" {
  --- Design ---
  research "User research": 2026-01-05, 5d
  wireframes [blue]: after research, 4d
  --- Build ---
  api "Build API" [green, active]: after wireframes, 2w
  launch [milestone]: after api
}`,
  },
  {
    label: 'Quadrant',
    group: 'Panels',
    id: 'prio',
    text: `quadrant {id} "Priorities" {
  x-axis Low effort -> High effort
  y-axis Low value -> High value
  q1: Quick wins
  q2: Big bets
  q3: Fill-ins
  q4: Money pit
  Search [teal]: 0.25, 0.8
  Billing: 0.7, 0.65
}`,
  },
  {
    label: 'Kanban board',
    group: 'Panels',
    id: 'board',
    text: `kanban {id} "Sprint" {
  Todo [gray]
    - Write docs [owner: ana]
  Doing [blue, limit: 2]
    - API v2 [ticket: MER-12]
  Done [green]
    - Ship 1.0
}`,
  },
  { label: 'Node', group: 'Graph', id: 'node', text: `{id} "New node" [blue]` },
  {
    label: 'Group',
    group: 'Graph',
    id: 'group',
    text: `group {id} "New group" {
  {id}_a "First"
  {id}_b "Second"
}
{id}_a -> {id}_b`,
  },
  { label: 'Class (shared style)', group: 'Graph', id: 'style', text: `.{id} [color: teal, shape: pill]` },
  { label: 'Variable', group: 'Graph', id: 'color', text: `\${id}: teal` },
  {
    label: 'Component (reusable nodes)',
    group: 'Graph',
    id: 'service',
    text: `def {id}(id, label, lang = Go) {
  $id "$label" [color: blue, sub: $lang]
  $id-db [shape: cylinder, color: amber]
  $id -> $id-db
}
{id}(first, "First")
{id}(second, "Second", Rust)`,
  },
  {
    label: 'Card with rows',
    group: 'Graph',
    id: 'card',
    text: `{id} "orders" [meta: 12k/day, color: amber] {
  | field  | type  |
  |--------|-------|
  | id     | uuid  |
  | total  | money |
  ---
  spark: 3 5 4 8 7 9
}`,
  },
];
