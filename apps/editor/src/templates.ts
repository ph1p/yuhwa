/**
 * Starting points offered by the editor's Template menu. A template with
 * `files` replaces every tab; `source` is then the main file.
 */
export const TEMPLATES: { name: string; source: string; files?: Record<string, string> }[] = [
  {
    name: 'Multi-file system',
    source: `title: Shop platform
subtitle: three files, one diagram
legend: .svc Service | .store Datastore | .ext External | --> async

# the shared look: only what styles.yuhwa exports
import { theme, .svc, .store, .ext, .async, $brand } from "./shared/styles.yuhwa"
accent: $brand
# the orders group (with its members) and payments, renamed
import { orders, payments as billing } from "./services.yuhwa"
# the release history panel
import "./release.yuhwa"

user "Shopper" [circle, purple]
web "Storefront" .svc
  sub: Next.js
stripe "Stripe" .ext

user -> web: browses [flow]
web -> orders-api: place order
orders-api -> billing: charge
billing -> stripe: API .async
`,
    files: {
      'shared/styles.yuhwa': `# shared classes, imported by every diagram
# one theme for every file that imports it (a plain theme: line would stay here)
export theme: pastel
export $brand: blue
.svc
  tone: $brand
  shape: rounded
.store [amber, cylinder]
.ext [slate, dashed]
.async
  style: dashed
  flow: true
.internal [red]

# .internal stays private to this file
export .svc, .store, .ext, .async
`,
      'services.yuhwa': `import { theme, .svc, .store } from "./shared/styles.yuhwa"

# one service: its API, its database and the line between them
def service(id, label, store, lang = Go) {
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
      'release.yuhwa': `git release "Releases" {
  commit "init" [tag: v0.1.0]
  branch feature/cart
  commit "cart model"
  commit "checkout"
  checkout main
  commit "hotfix" [id: hotfix, type: highlight]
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

.svc [blue]

user "You" [circle, purple]
group app "Your app" {
  web "Web app" .svc
    sub: Next.js
  api "API" .svc
}
db "Database" [cylinder, amber]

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

.web [blue]
.platform [purple]
.data [green]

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
subtitle: what ships on {green: Friday}
footer: **landfall** v2.4 | \`eu-central-1\` | updated {green: 2 min ago}
theme: midnight

app "Storefront" [frame: browser shop.example.com, blue] {
  stat: 99.9% uptime | 42ms p95 | 1.2k rps
  ---
  spark blue: 3 5 4 6 8 7 9 12 10 14
}
ci "Pipeline" [frame: terminal ~/shop, meta: 42s] {
  progress green: 72% tests
  progress amber: 9/12 deploys
  bars purple: 3 5 4 8 6 9
}
flags "Flags" [frame: window Settings] {
  new-checkout || [[green: on]]
  dark-mode || [[off]]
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

api "api" [meta: v3.2, green] {
  | route    | p95   | rps  |
  |----------|-------|------|
  | /orders  | 42ms  | 310  |
  | /cart    | 18ms  | 920  |
}
db "postgres" [cylinder, amber]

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

web "Web" [blue] -> api "API" [blue] -> db "Postgres" [cylinder, amber]

sequence login "Sign in" [numbered] {
  actor user "Customer" [tone: purple]
  participant web, api, db
  user -> web: open /login
  web -> api: POST /login
  api -> db: find user
  db --> api: row
  note api: compares the **bcrypt** hash
  api --> web: 200 + cookie
}

chart latency "Latency p95" [unit: ms] {
  checkout: 120
  search [green]: 48
  login: 80
}
`,
  },
  {
    name: 'Git flow',
    source: `title: Release flow
subtitle: trunk-based, short-lived branches

git flow "main and feature branches" {
  commit "init" [tag: v0.1.0]
  branch feature/login
  commit "login form"
  commit "oauth provider"
  checkout main
  commit "fix typo"
  branch fix/cache [amber]
  commit "cache headers"
  checkout main
  merge fix/cache [tag: v0.1.1]
  merge feature/login [tag: v0.2.0]
  commit "docs"
}
`,
  },
  {
    name: 'Product overview',
    source: `title: Checkout v2
subtitle: architecture, plan, branches and numbers in one file
panels: grid

.svc [blue]
web "Web" .svc -> api "API" .svc -> db "Orders" [cylinder, amber]
api -> queue "Events" [pill, teal]: publish
  style: dashed

timeline plan "Roadmap" {
  Jan: Design
  Feb [blue]: Build
  Mar [green]: **Launch**
}

git branches "Branches" {
  commit "v1" [tag: v1.0]
  branch checkout-v2
  commit "new cart"
  commit "payments"
  checkout main
  merge checkout-v2 [tag: v2.0]
}

chart conv "Conversion" [type: line, unit: %] {
  Jan: 2.1
  Feb: 2.4
  Mar: 3.2
}
`,
  },
];
