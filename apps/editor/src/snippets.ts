/**
 * Blocks for the Insert menu. `{id}` becomes a free id. Panel kinds without
 * a snippet here, such as a plugin's, are offered under their `title` and
 * insert their `example`.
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
    text: `sequence {id} "Checkout" {
  numbered: true

  actor user "Customer" [#8b5cf6]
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
  2026 Q2 [#10b981]: **Launch**
  2026 Q4 [#f59e0b]: EU region
}`,
  },
  {
    label: 'Bar chart',
    group: 'Panels',
    id: 'chart',
    text: `chart {id} "Requests by service" {
  type: bar

  api: 420
  web: 310
  worker [#f59e0b]: 95
}`,
  },
  {
    label: 'Donut chart',
    group: 'Panels',
    id: 'share',
    text: `chart {id} "Traffic by region" {
  type: donut
  unit: %

  EU: 46
  US: 31
  APAC: 23
}`,
  },
  {
    label: 'Line chart',
    group: 'Panels',
    id: 'latency',
    text: `chart {id} "p95 latency" {
  type: line
  unit: ms

  Mon: 120
  Tue: 96
  Wed: 140
  Thu: 88
  Fri: 72
}`,
  },
  {
    label: 'Grouped columns',
    group: 'Panels',
    id: 'sales',
    text: `chart {id} "Sales by quarter" {
  type: column
  unit: k

  axes: Q1, Q2, Q3, Q4
  North: 12, 15, 18, 21
  South: 8, 9, 14, 11
}`,
  },
  {
    label: 'Funnel',
    group: 'Panels',
    id: 'funnel',
    text: `chart {id} "Pipeline" {
  type: funnel

  Visits: 1000
  Signups: 400
  Trials: 180
  Paid: 50
}`,
  },
  {
    label: 'Waterfall',
    group: 'Panels',
    id: 'cash',
    text: `chart {id} "Cash" {
  type: waterfall
  unit: k

  Start: 100
  Sales: 30
  Costs: -45
  End: =
}`,
  },
  {
    label: 'Heatmap',
    group: 'Panels',
    id: 'load',
    text: `chart {id} "Load" {
  type: heatmap

  axes: Mon, Tue, Wed, Thu, Fri
  Morning: 1, 5, 9, 3, 2
  Evening: 2, 0, 4, 10, 1
}`,
  },
  {
    label: 'Scatter',
    group: 'Panels',
    id: 'options',
    text: `chart {id} "Options" {
  type: scatter

  axes: Cost, Value
  A: 1, 5
  B: 3, 2, 10
  C: 4, 4
}`,
  },
  {
    label: 'Gauge',
    group: 'Panels',
    id: 'usage',
    text: `chart {id} "Usage" {
  type: gauge
  max: 100
  unit: %

  CPU: 72, 90
  Memory: 41
}`,
  },
  {
    label: 'Bullet',
    group: 'Panels',
    id: 'goals',
    text: `chart {id} "Goals" {
  type: bullet
  max: 300

  Revenue: 220, 250
  Profit: 120, 100
}`,
  },
  {
    label: 'Histogram',
    group: 'Panels',
    id: 'spread',
    text: `chart {id} "Latency" {
  type: histogram
  unit: ms

  web: 12, 15, 9, 31, 22, 18, 17, 25, 14, 16
}`,
  },
  {
    label: 'Box plot',
    group: 'Panels',
    id: 'boxes',
    text: `chart {id} "Latency" {
  type: boxplot
  unit: ms

  web: 12, 15, 9, 31, 22, 18, 17, 25, 14, 70
  app: 22, 25, 29, 41, 32, 28, 27, 35
}`,
  },
  {
    label: 'Pyramid',
    group: 'Panels',
    id: 'levels',
    text: `chart {id} "Levels" {
  type: pyramid

  Vision: 10
  Strategy: 20
  Tactics: 35
  Tasks: 50
}`,
  },
  {
    label: 'Git branches',
    group: 'Panels',
    id: 'git',
    text: `git {id} "Release flow" {
  commit init [tag: v1.0]
  checkout -b feature/login
  commit login form
  commit oauth
  checkout main
  commit hotfix [id: fix, type: highlight, tag: v1.0.1]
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
    Marketing [#ec4899]
      Blog posts
      Newsletter
    Product
      Beta [#10b981]
    Sales
}`,
  },
  {
    label: 'File tree',
    group: 'Panels',
    id: 'files',
    text: `files {id} "my-app" {
  sort: folders
  chevrons: true
  compact: true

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
  research "User research": 5d from 2026-01-05
  wireframes [#3b82f6]: 4d after research
  --- Build ---
  api "Build API" [#10b981, active]: 2w after wireframes
  launch [milestone]: after api
}`,
  },
  {
    label: 'Quadrant',
    group: 'Panels',
    id: 'prio',
    text: `quadrant {id} "Priorities" {
  x-axis: Low effort, High effort
  y-axis: Low value, High value
  q1: Quick wins
  q2: Big bets
  q3: Fill-ins
  q4: Money pit
  Search [#14b8a6] at 0.25 0.8
  Billing at 0.7 0.65
}`,
  },
  {
    label: 'Kanban board',
    group: 'Panels',
    id: 'board',
    text: `kanban {id} "Sprint" {
  Todo [#78716c]
    Write docs [owner: ana]
  Doing [#3b82f6, limit: 2]
    API v2 [ticket: MER-12]
  Done [#10b981]
    Ship 1.0
}`,
  },
  {
    label: 'Story map',
    group: 'Panels',
    id: 'storymap',
    text: `storymap {id} "Online shop" {
  persona: Busy parent
  release MVP [#10b981]
    The essential flow
  release Next [#3b82f6]
  activity Find a product [#3b82f6]
    Browse
      Browse by category [release: MVP]
      Save favorites
    Compare
      View product details [release: MVP]
  activity Place an order [#8b5cf6]
    Checkout
      Pay by card [release: MVP]
      Pay with a digital wallet [release: Next]
  idea Voice search
}`,
  },
  {
    label: 'Radar chart',
    group: 'Panels',
    id: 'skills',
    text: `chart {id} "Team skills" {
  type: radar
  max: 5

  axes: Design, Frontend, Backend, Ops, Data
  Alice [#3b82f6]: 5, 4, 2, 3, 2
  Bob: 2, 3, 5, 4, 4
}`,
  },
  {
    label: 'Packet',
    group: 'Panels',
    id: 'udp',
    text: `packet {id} "UDP header" {
  0..15: Source port
  16..31: Destination port
  +16: Length
  +16 [#f59e0b]: Checksum
  64..95: Data
}`,
  },
  {
    label: 'Treemap',
    group: 'Panels',
    id: 'disk',
    text: `treemap {id} "Disk usage" {
  unit: " GB"

  Code
    src: 120
    tests: 40
  Media
    Photos: 300
    Video: 520
  Other: 30
}`,
  },
  {
    label: 'Sankey',
    group: 'Panels',
    id: 'flows',
    text: `sankey {id} "Flows" {
  Income -> Budget: 100
  Budget -> Rent: 40
  Budget -> Food: 25
  Budget -> Savings: 35
}`,
  },
  {
    label: 'Venn',
    group: 'Panels',
    id: 'sets',
    text: `venn {id} "Overlap" {
  A: only A
  B: only B
  A, B: both
}`,
  },
  {
    label: 'Fishbone',
    group: 'Panels',
    id: 'why',
    text: `ishikawa {id} "Why" {
  Slow checkout
    People
      No on-call owner
    Process
      Manual deploys
    Tools
      Old database driver
}`,
  },
  {
    label: 'Railroad',
    group: 'Panels',
    id: 'grammar',
    text: `railroad {id} "Grammar" {
  number = [ "-" ] , digit , { digit } ;
  digit = "0" | "1" | "2" | "3" ;
}`,
  },
  {
    label: 'Wardley map',
    group: 'Panels',
    id: 'tea',
    text: `wardley {id} "Tea shop" {
  anchor Customer at 0.95 0.63
  component Cup of Tea at 0.79 0.61
  component Kettle at 0.43 0.35
  component Power at 0.1 0.75
  Customer -> Cup of Tea
  Cup of Tea -> Kettle
  Kettle -> Power
  evolve Kettle to 0.62
}`,
  },
  {
    label: 'Cynefin',
    group: 'Panels',
    id: 'cynefin',
    text: `cynefin {id} "Incident response" {
  complex
    Investigate root cause
  complicated
    Analyze performance data
  clear
    Restart service
  chaotic
    Page on-call
  confusion
    Unknown failure mode
  chaotic -> complex: Stabilised
}`,
  },
  {
    label: 'Timing',
    group: 'Panels',
    id: 'timing',
    text: `timing {id} "SPI write" {
  clk: p.......
  cs: 10.....1
  mosi: x.==.=x. | A0, A1, CRC
  miso: z.......
  marker 3: start
}`,
  },
  {
    label: 'User journey',
    group: 'Panels',
    id: 'journey',
    text: `journey {id} "My working day" {
  --- Go to work ---
    Make tea: 5 by Me
    Go upstairs: 3 by Me
    Do work: 1 by Me, Cat
  --- Go home ---
    Go downstairs: 5 by Me
    Sit down: 5 by Me
}`,
  },
  {
    label: 'Org chart',
    group: 'Panels',
    id: 'org',
    text: `orgchart {id} "Engineering" {
  Ada Lovelace [sub: CEO]
    Grace Hopper [sub: CTO, #3b82f6]
      Linus [sub: Platform lead]
      Margaret [sub: Apollo lead]
    Alan [sub: Chief of staff, aside]
    Barbara [sub: CFO]
}`,
  },
  {
    label: 'Tree',
    group: 'Panels',
    id: 'tree',
    text: `tree {id} "Animals" {
  Animals
    Mammals [sub: warm-blooded]
      Dog
      Cat
    Birds [sub: feathers, #f59e0b]
      Owl
    Reptiles [dashed]
}`,
  },
  {
    label: 'Calendar',
    group: 'Panels',
    id: 'cal',
    text: `calendar {id} "Team" {
  2026-03-02: Sprint review
  2026-03-09..2026-03-13 [#10b981]: Offsite
  2026-03-20 [#f43f5e]:
  2026-03-26: Release
}`,
  },
  {
    label: 'Calendar heatmap',
    group: 'Panels',
    id: 'commits',
    text: `calendar {id} "Commits" {
  type: heatmap
  unit: commits

  2026-01-05: 3
  2026-01-06: 5
  2026-01-08 [#f43f5e]: 9
  2026-01-12..2026-01-16: 2
  2026-01-20: 6
}`,
  },
  {
    label: 'Canvas',
    group: 'Panels',
    id: 'canvas',
    text: `canvas {id} "Business model" {
  partners
    - Suppliers
  value
    - Fresh coffee every week
  segments
    - Remote workers
  revenue
    - Monthly subscription
}`,
  },
  { label: 'Node', group: 'Graph', id: 'node', text: `{id} "New node" [#3b82f6]` },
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
  {
    label: 'Swimlane',
    group: 'Graph',
    id: 'lane',
    text: `group {id} "New lane" [lane] {
  {id}_a "First"
}`,
  },
  { label: 'Class (shared style)', group: 'Graph', id: 'style', text: `.{id} [color: #14b8a6, shape: pill]` },
  { label: 'Variable', group: 'Graph', id: 'color', text: `\${id}: #14b8a6` },
  {
    label: 'Component (reusable nodes)',
    group: 'Graph',
    id: 'service',
    text: `def {id}(id, label, lang: Go) {
  $id "$label" [color: #3b82f6, sub: $lang]
  $id-db [shape: cylinder, color: #f59e0b]
  $id -> $id-db
}
{id}(first, "First")
{id}(second, "Second", Rust)`,
  },
  {
    label: 'Card with rows',
    group: 'Graph',
    id: 'card',
    text: `{id} "orders" [meta: 12k/day, color: #f59e0b] {
  | field  | type  |
  |--------|-------|
  | id     | uuid  |
  | total  | money |
  ---
  spark: 3, 5, 4, 8, 7, 9
}`,
  },
];
