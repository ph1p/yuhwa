# Examples

Expand a recipe, copy its source, and replace the labels, connections or data. **Edit** opens single-file recipes in the browser.

| In your project               | What to do                                                                        |
| ----------------------------- | --------------------------------------------------------------------------------- |
| Keep diagram source in Git    | Save it as `diagram.yu` and run `yuhwa check diagram.yu`.                         |
| Add an image to a README      | Run `yuhwa render diagram.yu -o diagram.svg` and add `![Diagram](./diagram.svg)`. |
| Keep the source in Markdown   | Paste it into a `yuhwa` fence and run [`yuhwa md README.md`](./markdown).         |
| Edit a local project visually | Run `yuhwa edit diagram.yu` to open and save the file in the editor.              |

## Architecture and flows

<details id="web-app" class="details custom-block">
<summary>Web app · Map services and storage</summary>

```yuhwa
direction: right
.svc [blue-500, rounded]

client "Browser" -> cdn "CDN"
group app "Application" {
  web "Web" .svc
  api "API" .svc
}
cdn -> web -> api
api -> db "Postgres" [cylinder, amber-500]: SQL
api --> queue "Job queue": enqueue
```

</details>

<details id="request-lifecycle" class="details custom-block">
<summary>Request lifecycle · Show decisions and fallback paths</summary>

```yuhwa
direction: down
curve: orthogonal

req "Request" -> auth "Authenticated?" [diamond]
auth -> deny "401": no
auth -> cache "Cache hit?" [diamond]: yes
cache -> hit "Serve cache": yes
cache -> handler "Run handler": no
```

</details>

<details id="event-driven-services" class="details custom-block">
<summary>Event-driven services · Show publishers and subscribers</summary>

```yuhwa
orders "Orders" => placed "order.placed" [hexagon]: publish

group consumers "Consumers" {
  billing "Billing"
  inventory "Inventory"
}
placed --> billing, inventory
billing => paid "order.paid" [hexagon]
paid --> mail "Email"
```

</details>

<details id="checkout-sequence" class="details custom-block">
<summary>Checkout sequence · Record calls, replies and webhooks</summary>

```yuhwa
sequence pay "Checkout" {
  numbered: true
  actor customer "Customer"
  participant shop "Shop"
  participant provider "Payment provider"

  customer -> shop: submit order
  shop -> provider: authorize payment
  provider --> shop: approved
  provider --> shop: payment webhook
  shop --> customer: order confirmed
}
```

</details>

<details id="data-model" class="details custom-block">
<summary>Data model · Document tables and relationships</summary>

Run `yuhwa from sql schema.sql -o schema.yu` to start with your own schema.

```yuhwa
customer "customers" {
  | Column | Type |
  |--------|------|
  | id     | uuid |
  | email  | text |
}
order "orders" {
  | Column      | Type    |
  |-------------|---------|
  | id          | uuid    |
  | customer_id | uuid    |
  | total       | numeric |
}
customer -> order: 1..n
```

</details>

<details id="team-ownership" class="details custom-block">
<summary>Team ownership · Group services by team</summary>

```yuhwa
.web [blue-500]
.platform [violet-500]

group web "Web team" .web {
  site "Storefront" .web
}
group platform "Platform team" .platform {
  gateway "Gateway" .platform
  auth "Auth" .platform
}
site -> gateway -> auth
```

</details>

<details id="annotated-sketch" class="details custom-block">
<summary>Annotated sketch · Add a note beside a step</summary>

```yuhwa
input "Input" -> parse "Parse" -> render "Render" -> output "SVG"
note "Same input, same SVG" [note]
render -- note: [dotted, constraint: false]
```

</details>

## Deployments and releases

<details id="server-deploy" class="details custom-block">
<summary>Server deploy · Map hosts and exposed endpoints</summary>

```yuhwa
developer "Developer"
group host "Production VPS" {
  proxy "Reverse proxy" [rounded]
  app "Web app" {
    port || 3000
    health || /health
  }
  db "Postgres" [cylinder]
}
developer -> proxy: deploy
proxy -> app: HTTPS
app -> db: SQL
```

</details>

<details id="release-pipeline" class="details custom-block">
<summary>Release pipeline · Document the gates before publishing</summary>

```yuhwa
commit "Push to main"
checks "CI checks" {
  ✓ Typecheck
  ✓ Tests
  ✓ Build
}
commit -> checks
checks -> release "Tag release": passed
release -> registry "Publish package"
```

</details>

<details id="git-branching" class="details custom-block">
<summary>Git branching · Show your feature and release conventions</summary>

```yuhwa
git flow "Release branches" {
  commit init [tag: v1.0.0]
  branch feature/search
  commit add indexing
  checkout main
  branch hotfix/cart [red-500]
  commit fix rounding
  checkout main
  merge hotfix/cart [tag: v1.0.1]
  merge feature/search [tag: v1.1.0]
}
```

</details>

<details id="git-log" class="details custom-block">
<summary>Git log · Turn your repository history into a diagram</summary>

From your repository, run `yuhwa from git --max 30 -o history.yu`.

```yuhwa
git history "Recent changes" {
  direction: up
  commit initial import [id: 9fceb02]
  commit add payments [id: b7c41f0]
  commit fix flaky test [id: 0e8d2a9, tag: v1.1.0]
}
```

</details>

<details id="roadmap" class="details custom-block">
<summary>Roadmap · Plot milestones and launch checkpoints</summary>

```yuhwa
panels: column

timeline roadmap "Release roadmap" {
  Q1: Discovery
  Q2: Beta
  Q3 [green-500]: Launch
}
timeline launch "Launch day" {
  08:00: Freeze
  10:00: Canary rollout
  12:00: Full rollout
}
```

</details>

## Dashboards and project files

<details id="service-status-board" class="details custom-block">
<summary>Service status board · Show health and latency per service</summary>

```yuhwa
title: Platform status
api "API" [meta: eu-west-1] {
  uptime || {chip, green-500 | 99.98%}
  p95    || 182 ms
  bars: 4, 6, 5, 7, 9, 8
}
db "Postgres" {
  connections || 84 / 200
  replicas    || {chip, green-500 | healthy}
}
api -> db: SQL
```

</details>

<details id="product-dashboard" class="details custom-block">
<summary>Product dashboard · Summarize KPIs and feature flags</summary>

```yuhwa
app "Storefront" [frame: browser shop.example.com] {
  stat: 99.9% uptime | 42 ms p95
  spark: 3, 5, 4, 6, 8, 7, 9
}
flags "Feature flags" {
  new checkout || {chip, green-500 | on}
  dark mode    || {chip | off}
}
app -> flags
```

</details>

<details id="release-overview" class="details custom-block">
<summary>Release overview · Combine architecture, milestones and metrics</summary>

```yuhwa
title: Checkout release
panels: grid

web "Web" -> api "Checkout API" -> db "Orders" [cylinder]

timeline plan "Milestones" {
  Jan: Design
  Feb: Build
  Mar: Launch
}
chart conversion "Conversion" {
  type: line
  unit: %
  Jan: 2.1
  Feb: 2.4
  Mar: 3.2
}
```

</details>

<details id="shared-services" class="details custom-block">
<summary>Shared services · Reuse the same nodes across files</summary>

Save the following as `shared/services.yu` relative to your diagram.

```yuhwa no-render
.svc [blue-500]
.store [amber-500, cylinder]

web "Web" .svc [sub: "Next.js"]
api "API" .svc
db "Postgres" .store
```

```yuhwa
import "./shared/services.yu"

web -> api
api -> db: SQL
```

</details>

## Ready-to-edit projects

- **Release readiness** pairs a rollout flow with a workboard. Open **New → Release readiness** in the [editor](/editor/) or [download both files and follow the walkthrough](./editor#example-project).
- <span id="everything-at-once"></span> **Everything at once** combines styled graphs, cards and panels in one file. Open **New → Everything (showcase)** in the [editor](/editor/).
- Browse [all diagram types](../diagrams/) for more copyable examples, or [generate a diagram from your data](./real-data).
