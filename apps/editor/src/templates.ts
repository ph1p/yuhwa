/**
 * Starting points offered by the editor's Template menu. A template with
 * `files` replaces every tab; `source` is then the main file.
 */
export const TEMPLATES: { name: string; source: string; files?: Record<string, string> }[] = [
  {
    name: 'Everything (showcase)',
    source: `title: **Shopfront** platform
subtitle: everything yuhwa can draw, in one file
direction: right
theme: paper
panels: wrap
panel-gap: 40
legend: .svc Service | .store Datastore | .ext External | --> async | ..> optional | #f43f5e Deprecated
footer: yuhwa showcase | {#14b8a6 | v1.0} | 2026

// variables: replaced in labels, props, settings and panel bodies
$brand: #6366f1
$db: "Postgres 16"
$warn: rgb(234, 88, 12)

// classes, one built on another
.svc [color: $brand, shape: rounded]
.store [#f59e0b, cylinder]
.ext [color: hsl(330 70% 50%), dashed]
.primary extends .svc [bold, shadow]
.async [dashed, flow: true]

// a component: one service, its database and the edge between them
def service(id, label, lang: Go) {
  $id "$label" .svc [sub: $lang]
  \${id}_db "$label DB" .store [sub: $db]
  $id -> \${id}_db: SQL
}

// nodes: every shape, sub lines, icons, links and tooltips
user "Customer" [shape: circle, #8b5cf6, icon: 🙂]
admin "Admin" [ellipse, #0ea5e9]
web "Storefront" [frame: browser shop.example.com] {
  **Cart** || 3 items
  ---
  progress: 72% checkout funnel
  spark: 3, 5, 4, 6, 8, 7, 9
}

group edge "Edge" {
  color: #64748b
  dashed: true

  cdn "CDN" [hexagon, #14b8a6, link: https://example.com, tooltip: cached at 40 PoPs]
  waf "WAF" [parallelogram, color: tomato]
}

group core "Core services" [color: #4f46e5] {
  gateway "API Gateway" .svc .primary [sub: "auth, rate limit"]
  service(orders, Orders, Kotlin)
  service(payments, Payments, lang: Rust)
  group search "Search" [#14b8a6] {
    indexer "Indexer" .svc
    es "Elasticsearch" .store [color: $warn]
  }
}

queue "Event bus" [diamond, #84cc16]
stripe "Stripe" .ext [document]
legacy "Legacy ERP" [box, #f43f5e, opacity: 0.7]
note "nightly sync,\\nbest effort" [note, yellow-100]

metrics "metrics" [meta: live, caps: true] {
  stat: 99.98% uptime | 41ms p50
  bars: 3, 5, 4, 6, 8, 9, 7
  | service  | p95    |
  |----------|--------|
  | orders   | 120 ms |
  | payments | 88 ms  |
  ✓ health || {chip, #10b981 | ok}
}

// edges: every arrow, labels, captions and edge props
user -> web: browse
web -> cdn: assets [label-fill: lightyellow, curve: straight]
admin => cdn: purge [color: $brand, stroke-width: 3]
cdn -> waf -> gateway
gateway -> orders, payments
gateway <-> indexer: query [curve: orthogonal]
orders --> queue: OrderPlaced .async
queue ..> indexer: reindex [caption: within 2 s]
payments -> stripe: charge [head: dot, color: #db2777]
indexer -- es
queue -> legacy: export [dotted, #f43f5e]
legacy -- note: [dotted]
stripe == metrics

// panels, in reading order: how it works, how it runs, what comes next
sequence login "Sign in" {
  numbered: true
  lifeline-style: dotted

  actor user "Customer" [#8b5cf6]
  participant web, db
  participant api "API" [#6366f1]
  user -> web: open /login
  web -> api: POST /login
  api -> db: find user
  db --> api: row [stroke-width: 2]
  api -> db: audit [#f43f5e, dotted, head: open]
  note api: checks the hash [#f59e0b]
  --- session ---
  api --> web: 200 + cookie [#10b981]
  web -> web: render
}

chart p95 "Latency p95" {
  type: column
  unit: ms

  checkout: 120
  search [#10b981]: 48
  payments [hsl(330 70% 50%)]: 88
}

chart traffic "Traffic by region" {
  type: donut
  unit: %
  theme: midnight
  shadow: true

  EU: 46
  US [#6366f1]: 31
  APAC: 23
}

quadrant prio "Priorities" {
  background: lightyellow
  stroke: #f97316
  style: dashed
  radius: 6

  x-axis: Low effort, High effort
  y-axis: Low value, High value
  q1 [#10b981]: Quick wins
  q2: Big bets
  q3: Fill-ins
  q4 [#f43f5e]: Money pit
  Search [#14b8a6] at 0.25 0.8
  Billing at 0.7 0.65
  Exports [color: tomato] at 0.3 0.3
}

// three looks for a gantt: a label column, names on solid bars, thin lines
gantt plan "Q1 plan" {
  today: 2026-01-20
  weekends: show

  --- Design [#8b5cf6] ---
  research "User research" [progress: 100%]: 5d from 2026-01-05
  wireframes [done]: 4d after research
  review [milestone]: after wireframes
  --- Build [#14b8a6] ---
  api "Build API" [active, progress: 40%, owner: ana]: 2w from 2026-01-14
  ui [crit, owner: kim]: 10d after wireframes, api
  launch [milestone, #f43f5e]: after ui
}

gantt release "Release 2.0" {
  theme: midnight
  today: 2026-02-18
  bars: solid
  labels: bar
  notes: dates
  density: compact
  arrows: curved
  summary: hide

  --- Beta [#06b6d4] ---
  beta "Private beta" [progress: 80%]: 2w from 2026-02-02
  feedback "Feedback round" [active]: 1w after beta
  --- GA [#10b981] ---
  docs "Docs" [progress: 30%]: 10d from 2026-02-16
  ga "General availability" [milestone]: after feedback docs
}

gantt hiring "Hiring" {
  bars: thin
  labels: bar
  rows: plain
  grid: hide
  scale: week
  density: loose

  sourcing "Sourcing" [#3b82f6, progress: 70%]: 3w from 2026-01-05
  interviews "Interviews" [#6366f1]: 4w after sourcing
  offers "Offers" [#10b981]: 2w after interviews
  start "First day" [milestone]: after offers
}

timeline roadmap "Roadmap" {
  stroke-width: 2

  2026 Q1: Private beta
    40 design partners
  2026 Q2 [#10b981]: **Launch**
  2026 Q3 [#0ea5e9]: Mobile app
  2026 Q4 [color: rgb(234, 88, 12)]: EU region
}

kanban sprint "Sprint 12" {
  Todo [#78716c]
    Write docs [owner: ana, priority: high]
    **Fix** login [#f43f5e]
  Doing [#3b82f6, limit: 2]
    API v2 [ticket: MER-12]
      needs the new auth flow
    Search tuning [owner: kim]
    Billing export
  Done [#10b981]
    Ship 1.0
}

storymap buying "Shopper story map" {
  release MVP [#10b981]
  release Next [#3b82f6]
  activity Find a product [#3b82f6]
    Browse
      Browse by category [release: MVP]
      Save favorites
  activity Place an order [#8b5cf6]
    Checkout
      Pay by card [release: MVP]
      Pay with a digital wallet [release: Next]
}

git release_flow "Release flow" {
  commit init [tag: v1.0]
  branch feature/login [#ec4899]
  commit login form
  commit oauth
  checkout main
  commit hotfix [id: fix, highlight, #f43f5e]
  merge feature/login [tag: v1.1]
  branch release/1.0 from v1.0 [label: "1.0.x", #0ea5e9]
  cherry-pick fix
}

// a file tree: rules, compact folders, counts, sizes and git status
files repo "Repo" {
  sort: folders
  chevrons: true
  compact: true
  folder-color: $brand
  rows: striped

  match *.test.ts [dim]
  match docs/ [collapsed]
  services/
    checkout/
      main.go: entry point
      cart.go [modified, size: 6 KB]
      cart_test.go [added]
    search/
      index/
        query.go [size: 3 KB]
  web/
    app/
      page.tsx [badge: new]
      page.test.ts
      ...
  docs/
    intro.md
    api.md
  scripts/
    deploy.sh
  shop.yu: this file [highlight]
  package.json
}

mindmap ideas "Launch plan" {
  sides: both

  **Launch**
    Marketing [#ec4899]
      Blog posts
      Newsletter
    Product
      Beta [#16a34a]
      - Pricing page
    Sales [shape: pill]
      Partners
}

// the request header the checkout API speaks: rows of bit fields
packet frame "Order frame" {
  0..15: Order id
  16..23 [#f59e0b]: Status
  24..31: Flags
  +32: Total (cents)
}

// where the disk goes, squarified
treemap disk "Storage" {
  unit: " GB"

  Images
    Products: 420
    Banners: 80
  Logs: 160
  Backups: 260
}

// where each euro of revenue ends up
sankey money "Revenue" {
  unit: " k€"

  Orders -> Revenue: 120
  Subscriptions -> Revenue: 40
  Revenue -> Payroll: 70
  Revenue -> Hosting: 25
  Revenue -> Profit: 65
}

// who the shop is for
venn reach "Customers" {
  Mobile: app only
  Web: browser only
  Mobile, Web: **both**
}

// why checkouts fail
ishikawa causes "Abandoned carts" {
  direction: left

  Abandoned carts
    Price
      Shipping cost
    Speed
      Slow payment page
    Trust
      No reviews
}

// the coupon code grammar
railroad coupon "Coupon code" {
  code = letter , letter , { digit } , [ "-" , "VIP" ] ;
}

// how evolved each part of the stack is
wardley stack "Value chain" {
  anchor Shopper at 0.95 0.6
  component Checkout at 0.8 0.45
  component Payments at 0.5 0.8 [buy]
  component Search at 0.55 0.3 [build]
  Shopper -> Checkout
  Checkout -> Payments
  Checkout -> Search
  evolve Search to 0.6
}

// which incidents need which kind of response
cynefin ops "Incidents" {
  complex
    Conversion drop
  complicated
    Slow queries
  clear
    Expired certificate
  chaotic
    Payments down
  confusion
    Unknown alert
}

// the card reader's SPI handshake
timing spi "Card reader SPI" {
  clk: p.......
  cs [#f43f5e]: 10.....1
  mosi: x.==.=x. | CMD, LEN, CRC
  ---
  ready: 0...1...
  marker 1: select
}

// how a customer feels on the way through checkout
journey checkout "Checkout" {
  --- Browse ---
    Search: 4 by Shopper
    Compare: 3 by Shopper
  --- Buy ---
    Pay: 2 by Shopper, Support
    Confirm: 5 by Shopper
}

// who runs which team
orgchart team "Shop team" {
  Mira [sub: Head of product]
    Jon [sub: Checkout lead, #3b82f6]
      Ana
      Raj
    Lee [sub: Search lead]
    Kim [sub: Chief of staff, aside]
}

// what the shop sells
tree catalogue "Catalogue" {
  Shop
    Apparel [sub: 120 items]
      Shirts
      Shoes
    Home [sub: 45 items, #f59e0b]
    Gift cards [dashed]
}

// deploys per day this quarter
calendar deploys "Deploys" {
  type: heatmap
  unit: deploys

  2026-01-05: 3
  2026-01-07: 5
  2026-01-12..2026-01-16: 2
  2026-01-21 [#f43f5e]: 9
  2026-02-02: 4
  2026-02-18: 6
  2026-03-09..2026-03-13: 1
}

// strengths and risks at a glance
canvas review "Shop SWOT" {
  type: swot

  strengths
    - Loyal customers
  weaknesses
    - Slow checkout
  opportunities
    - Same-day delivery
  threats
    - New competitors [#f43f5e]
}
`,
  },
  {
    name: 'Multi-file system',
    source: `title: Shop platform
subtitle: three files, one diagram
legend: .svc Service | .store Datastore | .ext External | --> async

// the shared look: only what styles.yu exports
import theme, .svc, .store, .ext, .async, $brand from "./shared/styles.yu"
accent: $brand
// the orders group (with its members) and payments, renamed
import orders, payments as billing from "./services.yu"
// the release history panel
import "./release.yu"

user "Shopper" [circle, #8b5cf6]
web "Storefront" .svc
  sub: Next.js
stripe "Stripe" .ext

user -> web: browses [flow]
web -> orders-api: place order
orders-api -> billing: charge
billing -> stripe: API .async
`,
    files: {
      'shared/styles.yu': `// shared classes, imported by every diagram
// one theme for every file that imports it (a plain theme: line would stay here)
export theme: pastel
export $brand: #3b82f6
.svc
  color: $brand
  shape: rounded
.store [#f59e0b, cylinder]
.ext [#64748b, dashed]
.async
  style: dashed
  flow: true
.internal [#f43f5e]

// .internal stays private to this file
export .svc, .store, .ext, .async
`,
      'services.yu': `import theme, .svc, .store from "./shared/styles.yu"

// one service: its API, its database and the line between them
def service(id, label, store, lang: Go) {
  $id "$label" .svc
    sub: $lang
  $store .store
  $id -> $store
}

export orders, payments, search

group orders "Orders" {
  service(orders-api, "Orders API", orders-db, Kotlin)
}

payments "Payments" .svc
  sub: Go
search "Search" .svc
`,
      'release.yu': `git release "Releases" {
  commit init [tag: v0.1.0]
  branch feature/cart
  commit cart model
  commit checkout
  checkout main
  commit hotfix [id: hotfix, type: highlight]
  merge feature/cart [tag: v0.2.0]
  branch release/0.2
  cherry-pick hotfix
}
`,
    },
  },
  {
    name: 'Web app',
    source: `title: Web app
direction: right

.svc [#3b82f6]

user "You" [circle, #8b5cf6]
group app "Your app" {
  web "Web app" .svc
    sub: Next.js
  api "API" .svc
}
db "Database" [cylinder, #f59e0b]

user -> web: visits
  flow: true
web -> api
api -> db: SQL
`,
  },
  {
    name: 'Team ownership',
    source: `title: Who owns what
subtitle: three teams, one request path
theme: pastel

.web [#3b82f6]
.platform [#8b5cf6]
.data [#10b981]

group web "Web team" .web {
  meta: 5 people
  site "Marketing site" .web
  shop "Shop frontend" .web
}
group platform "Platform team" .platform {
  meta: 4 people
  gw "API gateway" .platform
  auth "Auth" .platform
}
group data "Data team" .data {
  meta: 3 people
  wh "Warehouse" .data [cylinder]
  bi "Dashboards" .data
}

site, shop -> gw
gw -> auth
gw ..> wh: events
  flow: true
wh -> bi
`,
  },
  {
    name: 'Release dashboard',
    source: `title: Shop release **v2.4**
subtitle: what ships on {#10b981 | Friday}
footer: **landfall** v2.4 | \`eu-central-1\` | updated {#10b981 | 2 min ago}
theme: midnight

app "Storefront" [frame: browser shop.example.com, #3b82f6] {
  stat: 99.9% uptime | 42ms p95 | 1.2k rps
  ---
  spark [#3b82f6]: 3, 5, 4, 6, 8, 7, 9, 12, 10, 14
}
ci "Pipeline" [frame: terminal ~/shop, meta: 42s] {
  progress [#10b981]: 72% tests
  progress [#f59e0b]: 9/12 deploys
  bars [#8b5cf6]: 3, 5, 4, 8, 6, 9
}
flags "Flags" [frame: window Settings] {
  new-checkout || {chip, #10b981 | on}
  dark-mode || {chip | off}
}

app -> ci: build
  flow: true
ci -> flags
`,
  },
  {
    name: 'Service table',
    source: `title: Service status
theme: terminal

api "api" [meta: v3.2, #10b981] {
  | route    | p95   | rps  |
  |----------|-------|------|
  | /orders  | 42ms  | 310  |
  | /cart    | 18ms  | 920  |
}
db "postgres" [cylinder, #f59e0b]

api -> db: pool 20
`,
  },
  {
    name: 'Annotated sketch',
    source: `theme: mono
curve: straight

a "Input" -> b "Parse" -> c "Layout" -> d "Render" -> e "SVG" [document]
note "deterministic:\\nsame input, same SVG" [note]
d -- note
  style: dotted
  constraint: false
`,
  },
  {
    name: 'Sign-in story',
    source: `title: Sign in
subtitle: flow, sequence and numbers in one file
panels: row

web "Web" [#3b82f6] -> api "API" [#3b82f6] -> db "Postgres" [cylinder, #f59e0b]

sequence login "Sign in" {
  numbered: true

  actor user "Customer" [#8b5cf6]
  participant web, api, db
  user -> web: open /login
  web -> api: POST /login
  api -> db: find user
  db --> api: row
  note api: compares the **bcrypt** hash
  api --> web: 200 + cookie
}

chart latency "Latency p95" {
  unit: ms

  checkout: 120
  search [#10b981]: 48
  login: 80
}
`,
  },
  {
    name: 'Git flow',
    source: `title: Release flow
subtitle: trunk-based, short-lived branches

git flow "main and feature branches" {
  commit init [tag: v0.1.0]
  branch feature/login
  commit login form
  commit oauth provider
  checkout main
  commit fix typo
  branch fix/cache [#f59e0b]
  commit cache headers
  checkout main
  merge fix/cache [tag: v0.1.1]
  merge feature/login [tag: v0.2.0]
  commit docs
}
`,
  },
  {
    name: 'Project structure',
    source: `title: Project structure
subtitle: what lives where, and what this PR touches
theme: paper
panels: wrap

files layout "acme" {
  sort: folders
  chevrons: true
  compact: true
  counts: all
  notes: column
  lines: rounded
  rows: striped
  folder-color: #14b8a6
  edge-color: #14b8a6
  edge-width: 1.5
  radius: 14
  shadow: true

  match **/*.test.ts [dim, icon: test]
  match node_modules/ [collapsed]
  match *.{png,svg} [#8b5cf6]
  apps/
    web/
      src/
        main.ts: boots the app
        router.ts
        pages/
          home.tsx [badge: new]
          checkout.tsx
        ...
      public/
        logo.svg
        hero.png
    api/
      src/
        main/
          java/
            com/
              acme/
                App.java: entry point
                OrderController.java
      build.gradle [icon: package]
  packages/
    ui/: shared components
      Button.tsx [size: 2.1 KB]
      Button.test.ts [size: 1.4 KB]
      Card.tsx [size: 3.8 KB]
    config/: lint and tsconfig presets
      eslint.js
      tsconfig.json
  docs/ [collapsed]
    intro.md
    deploy.md
  node_modules/
    react/
  .github/
    workflows/
      ci.yml: lint, test, build
  pnpm-workspace.yaml
  README.md [highlight]
}

files pr "feat: dark mode" {
  sort: folders
  marks: letter
  highlight-color: #f59e0b
  line-color: #78716c
  lines: dashed

  src/
    theme/
      dark.ts [added, size: +120]
      tokens.ts [modified, size: +8 −3]
    old-colors.ts [deleted, size: −64]
    App.tsx [modified, size: +2 −1]
  tests/
    theme.test.ts [added, size: +40]
  .env [ignored]
  CHANGELOG.md [modified, highlight]
}
`,
  },
  {
    name: 'Product overview',
    source: `title: Checkout v2
subtitle: architecture, plan, branches and numbers in one file
panels: grid

.svc [#3b82f6]
web "Web" .svc -> api "API" .svc -> db "Orders" [cylinder, #f59e0b]
api -> queue "Events" [pill, #14b8a6]: publish
  style: dashed

timeline plan "Roadmap" {
  Jan: Design
  Feb [#3b82f6]: Build
  Mar [#10b981]: **Launch**
}

git branches "Branches" {
  commit v1 [tag: v1.0]
  branch checkout-v2
  commit new cart
  commit payments
  checkout main
  merge checkout-v2 [tag: v2.0]
}

chart conv "Conversion" {
  type: line
  unit: %

  Jan: 2.1
  Feb: 2.4
  Mar: 3.2
}
`,
  },
];
