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
  actor user "Customer" [tone: purple]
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
  { label: 'Node', group: 'Graph', id: 'node', text: `{id} "New node" [tone: blue]` },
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
  { label: 'Class (shared style)', group: 'Graph', id: 'style', text: `.{id} [tone: teal, shape: pill]` },
  { label: 'Variable', group: 'Graph', id: 'color', text: `\${id}: teal` },
  {
    label: 'Component (reusable nodes)',
    group: 'Graph',
    id: 'service',
    text: `def {id}(id, label, lang = Go) {
  $id "$label" [tone: blue, sub: $lang]
  $id-db [shape: cylinder, tone: amber]
  $id -> $id-db
}
{id}(first, "First")
{id}(second, "Second", Rust)`,
  },
  {
    label: 'Card with rows',
    group: 'Graph',
    id: 'card',
    text: `{id} "orders" [meta: 12k/day, tone: amber] {
  | field  | type  |
  |--------|-------|
  | id     | uuid  |
  | total  | money |
  ---
  spark: 3 5 4 8 7 9
}`,
  },
];
