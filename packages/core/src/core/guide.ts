/**
 * Compact language reference for AI tools: served by `yuhwa guide`, the render
 * service and written to llms.txt by the build. Lists come from
 * the same constants the linter uses, so the guide cannot drift from the parser.
 */
import '../setup.ts';
import { SHAPES } from './shapes.ts';
import { TONES, THEME_NAMES, THEME_KEYS } from './theme.ts';
import { NODE_PROPS, EDGE_PROPS, GROUP_PROPS } from './lint.ts';
import { KNOWN_SETTINGS } from './parse.ts';
import { registry } from './plugin.ts';

const list = (xs: Iterable<string>) => [...xs].join(', ');

export const GUIDE: string = `# yuhwa — diagram language reference (for AI tools)

yuhwa is a text diagram language that renders to a
self-contained SVG. One statement per line. \`//\` at line start or after a
space starts a comment, so URLs in labels stay text. There is no \`#\` comment.

Workflow: write the source, run \`yuhwa check file.yuhwa\` (or read the
\`diagnostics\` of \`render\`), fix every error and warning, then render.

## Example

\`\`\`yuhwa
title: Checkout
direction: right

.svc [blue]
.store [color: amber, shape: cylinder]

user "Customer" [shape: circle, color: purple]
group core "Core services" [blue] {
  api "API Gateway" .svc [sub: "auth + rate limit"]
  orders "Orders" .svc
}
db "Postgres" .store

user -> api -> orders
orders -> db: SQL
orders --> queue "Events" [shape: hexagon]: publish [flow: true]
\`\`\`

## Statements

- Setting: \`key: value\` at top level. Keys: ${list(KNOWN_SETTINGS)}.
- Node: \`id "Label" .class [props]\`. Label, classes and props are optional.
  Ids: letters (any script), digits, \`_\`, inner \`-\`; start with a letter or \`_\`.
  Label defaults to the id. Multi-word labels need quotes: \`web "Web Server"\`.
  \`\\n\` in a label breaks the line. Several nodes per line: \`a "A", b "B"\`.
- Edge: \`a -> b\`, chains \`a -> b -> c\`, fan-out \`a, b -> c, d\`.
  Nodes may be declared inline: \`web "Web" -> db "DB" [shape: cylinder]\`.
  Label, classes and props of the EDGE go after a colon: \`a -> b: label .cls [props]\`.
  Quote the label if it contains \`:\` or \`[\`: \`a -> b: "ratio 1:2"\`.
- Arrows: \`->\` solid, \`-->\` dashed, \`..>\` dotted, \`=>\` thick. A leading \`<\`
  adds a start head (\`<->\`, \`<-->\`, \`<=>\`); \`a <- b\` is \`b -> a\`. Without
  \`>\` there is no head: \`--\` / \`-\` solid, \`..\` dotted, \`==\` thick.
- Class: \`.name [props]\` defines; \`.name\` after a node, edge or group applies it.
  \`.primary .svc [bold]\` builds a class on other classes.
- Variable: \`$name: value\` defines; \`$name\` (or \`\${name}\`) in later lines is
  replaced: labels, props, settings, panel bodies. \`$$\` is a literal \`$\`.
- Component: \`def name(a, b = "default") {\` ... \`}\` at top level; the body uses
  \`$a\`. \`name(x, "Label, with comma", b: y)\` stamps the body out. Use one per
  repeated shape of nodes (service + db + edge) instead of copying lines.
- Group: \`group id "Label" .class [props] { ...nodes and edges... }\`, may nest.
  \`group "Label" {\` without an id gets a slug id (\`group "Order service"\` is \`order-service\`).
  Edges connect nodes only, never groups.
- Props: \`[key: value, key: "quoted", flag]\`. A bare flag means true.
  A bare value names its key: \`[cylinder, amber, orthogonal]\` is
  \`[shape: cylinder, color: amber, curve: orthogonal]\`. \`[dashed]\`, \`[dotted]\`,
  \`[thick]\` style lines and borders.
- Props on their own lines: a \`key: value\` line indented deeper than a node,
  edge, class or group line is a prop of it. Inside a group, a \`key: value\`
  line at member indent is a group prop. Prefer this over long \`[...]\` lists:
  \`\`\`
  .svc
    color: blue
  api "Orders API" .svc
    sub: Kotlin, 3 pods
  api -> db: SQL
    style: dashed
  \`\`\`
- \`a -> b [x]\` styles node b, not the edge. Edge props: \`a -> b: [x]\`.
- Card: a node line ending in \`{\` takes body lines until a line that is only \`}\`.
  The node becomes a card: header (label, \`meta\` right, \`caps\` small caps),
  divider, monospace body.

## Values

- \`color\` sets fill + border + text in one. Write it bare (\`[blue]\`) or as
  \`[color: blue]\`. Palette names: ${list(TONES)}. Any CSS colour also works:
  #hex, rgb(), hsl(), names like tomato. Shades: blue-600.
- \`fill\`, \`stroke\`, \`text\` take the same colours for one part only.
- Shapes: ${list(SHAPES)}.
- Themes: ${list(THEME_NAMES)}. Define your own: \`theme brand [base: midnight, accent: orange]\`,
  or \`theme brand {\` with one \`key: value\` per line, then \`theme: brand\`.
  Keys: ${list(Object.keys(THEME_KEYS))}.
- Line styles: solid, dashed, dotted. Heads: arrow, open, dot, diamond, bar, none.
- Sides (\`exit\`/\`enter\`): top, right, bottom, left, auto.
- Lists: a prop value with commas needs quotes: \`[sub: "a, b"]\`.

## Legend

\`legend: .svc Service | .store Datastore | --> async | red Deprecated\` draws a
strip under the diagram. Each item starts with a class, a colour, or an
arrow; the rest is its label.

## Props

- Node: ${list(NODE_PROPS)}.
- Edge: ${list(EDGE_PROPS)}.
- Group: ${list(GROUP_PROPS)}.

Useful ones: \`sub\` (second line of smaller text), \`icon\` (emoji before label),
\`flow: true\` (animated edge), \`constraint: false\` (edge does not affect layout),
\`shape: text\` (annotation without a box), \`link\` (clickable node).

## Card bodies

\`\`\`yuhwa
theme: terminal
checks "checks" [meta: 42s, caps: true] {
  ✓ typecheck || [[green: pass]]
  *skipped: e2e*
  ---
  bars: 3 5 4 6 8
  | type | bump  |
  |------|-------|
  | feat | minor |
}
\`\`\`

Lines: text, \`left || right\` (right-aligned part), \`---\` divider, empty gap.
Plugin rows: ${list(registry.rows.map((r) => '`' + (r.syntax ?? r.kind) + '`'))}.
\`bars\`/\`spark\` take numbers, \`progress\` takes \`72%\` or \`9/12\` then a label,
\`stat\` takes \`value label | value label\`; a \`|---|\` table row makes a header.
Inline: \`**bold**\`, \`*muted*\`, \`~~strike~~\`, \`\`code\`\` (accent colour),
\`[[chip]]\` / \`[[green: chip]]\`, \`{red: text}\` / \`{#hex: text}\`.
Edge labels take \`caption\` (muted line below) and \`rotate: true\`.
Use \`theme: terminal\` and \`subtitle\` for infographic-style diagrams.

## Presentation

- \`frame: <kind> <text>\` on a node draws window chrome: ${list([...registry.frames.keys()])}.
  e.g. \`app "Shop" [frame: browser shop.example.com] { ... }\`.
- \`footer: a | b | c\` setting: a strip under the diagram, items spread edge to edge.
- \`title\`, \`subtitle\` and \`footer\` accept the inline markup above.
- Node \`link\` makes it clickable; edge \`flow: true\` animates it.

## Panels: more diagram types in one file

A panel is a block \`kind id "Title" [props] { ... }\` next to the graph. Its body
is read by the panel plugin, line by line. Kinds: ${list([...registry.panels.values()].map((p) => '`' + (p.syntax ?? p.name) + '`'))}.

\`\`\`yuhwa
title: Sign in
panels: row
web -> api -> db

sequence login "Sign in" [numbered] {
  actor user "Customer" [purple]
  participant web, api, db
  user -> web: open /login
  web -> api: POST /login
  db --> api: row
  note api: checks the hash
  --- session ---
  api --> web: 200 + cookie
}
chart p95 "Latency p95" [type: column, unit: ms] {
  checkout: 120
  search [green]: 48
}
timeline plan "Roadmap" {
  2025 Q1: Beta
    - 40 design partners
  2025 Q2 [green]: Launch
}
\`\`\`

- Sequence: \`participant|actor id "Label" [x]\`, \`a -> b: msg\` (\`-->\` reply,
  \`..>\` dotted, \`=>\` thick, \`a -> a\` self call), \`note a, b: text\`,
  \`--- section ---\`. Header flag \`numbered\` numbers messages. A trailing
  \`[color]\` colours a message or note: \`a -> b: retry [red]\`.
- Chart: \`label [color]: number\` per line. \`type\`: bar (default), column, line,
  pie, donut. \`unit\` is appended to values.
- Timeline: \`when [color]: title\`, then \`- detail\` lines. \`direction: down\` runs top to bottom.
- Git: \`commit ["msg"] [tag: v1, id: a1b2, color: red, highlight | reverse]\`,
  \`branch name\` or \`branch name from <branch | commit id | tag>\` (creates and
  checks out; props \`[color, order: 2, label: "..."]\`), \`checkout name\` /
  \`switch name\`, \`merge name ["msg"] [tag: v2]\`, \`cherry-pick <id | tag | branch>\`,
  \`tag v1\`. Starts on \`main\` (\`[main: trunk]\` renames it). \`direction: down\`
  draws it like \`git log --graph\`; \`order\` moves a branch lane.
- Mindmap: indentation is the tree, first line the root, bullets optional.
  \`[color]\` tints a subtree, \`[shape: box|pill|plain|circle]\`. Header
  \`layout: both|right|left|down\`, \`colors: mono\`.
- Gantt: \`id "Label" [color, done, active, crit, milestone]: start, length\`.
  start: a date or \`after a b\` (empty: after the task above); length: 3h, 5d,
  2w or an end date. \`--- Section ---\` groups rows. Header \`today: 2025-01-20\`.
- Quadrant: \`x-axis Low -> High\`, \`y-axis Low -> High\`, \`q1..q4 [color]: label\`
  (q1 top right, counter-clockwise), points \`Name [color]: x, y\` from 0 to 1.
- Kanban: column lines \`Todo [color, limit: 3]\`, cards \`- text [owner: ana,
  ticket: X-1, priority: high, color]\`, deeper lines are card details.
- Settings: \`panels: row|column|grid|wrap\` arranges graph and panels (graph first),
  \`panel-gap: 48\`. Panel prop \`frame: false\` drops the box, \`color\` colours it.
- A file with only panels and no nodes is fine.

## Imports: split diagrams over files

\`import "./shared.yuhwa"\` at top level pulls in that file's classes, nodes,
groups, edges, panels, variables and components. The importing file
wins on conflicts; you can restyle an imported node by declaring it again.
Paths resolve against the importing file.
\`import { api, .svc as .service, $brand, service } from "./x.yuhwa"\` takes only
those names (\`as\` renames). A file with \`export api, .svc, $brand\` (or
\`export\` in front of a declaration, \`export def ...\`, \`export $x: 1\`) offers
only those; a plain import then takes just the exports. The CLI, \`yuhwa md\` and the docs read from disk; in the
browser pass \`render(src, { resolve: (path) => source | undefined })\`.
Cycles and missing files are errors on the import line.
Settings (\`theme:\`, \`title:\`, \`direction:\` ...) stay in their file. To share
one, write \`export theme: midnight\`; importers take exported settings (a
selective import names them: \`import { theme } from ...\`), their own setting
wins, and exported settings do not pass through a second import.

## Layout

Auto-layout by default. Pick \`direction\` first; use groups to cluster. Manual
positions live in an optional \`layout { }\` block at the end, usually written by
the visual editor; do not invent one unless asked:

\`\`\`yuhwa
a -> b
layout {
  a at 40 40
  b at 260 40 size 160 64
  a->b via 150 0 ports right left
}
\`\`\`

\`panel at X Y\` pins a panel (no size). \`panel:part D\` nudges one part of a
panel along its axis (\`panel:part DX DY\` for free parts); git parts are a
branch name (its lane), a commit (id, first tag or \`c<n>\`; a branch name wins),
\`<commit>^1\` / \`^2\` (the bend from its first / second parent) and
\`<commit>^pick\`; sequence parts are a participant (gap to its left),
\`m<n>\`, \`note<n>\`, \`d<n>\` (space above that row); timeline parts are an
event's one-word \`when\` or \`e<n>\`; a chart has \`size DX DY\`.

## JSON input

Every API and the CLI also accept JSON. Non-structural keys are props.

\`\`\`json
{
  "title": "Checkout", "direction": "right",
  "classes": { "svc": { "color": "blue" } },
  "groups": [{ "id": "core", "label": "Core" }],
  "nodes": [{ "id": "api", "label": "API", "group": "core", "class": "svc" },
            { "id": "db", "label": "DB", "shape": "cylinder" }],
  "edges": [{ "from": "api", "to": "db", "label": "SQL", "arrow": "-->" }]
}
\`\`\`

## Mermaid

Mermaid flowcharts (\`graph\` / \`flowchart\`) are converted automatically, so
existing diagrams render as-is. \`yuhwa convert file.mmd\` prints the yuhwa
source. Other Mermaid diagram types are not supported.

## Common mistakes

- \`Web Server -> db\`: multi-word labels need an id and quotes:
  \`web "Web Server" -> db\`.
- \`a -> b [dashed]\` styles node b. Edge props go after a colon: \`a -> b: [dashed]\`.
- \`a -> b "calls"\` or \`a -> b calls\` renames b. Edge labels: \`a -> b: calls\`.
- Mermaid habits: \`%%\` comments, \`-->|label|\`, \`subgraph ... end\`,
  \`A[Label]\`. yuhwa uses \`//\`, \`a -> b: label\`, \`group id "Label" { }\`,
  \`a "Label"\`. The diagnostics name the fix.
- A node lives in one group. Declaring it in a second group moves it.
- Edges between groups are not allowed: connect member nodes.
- A \`layout { }\` line for a node that no longer exists warns: delete the line.

## Tips for good diagrams

- Keep labels short; put detail in \`sub\`.
- Use one colour per kind of thing, defined once as a class.
- 5 to 20 nodes per diagram reads best. Split larger systems.
- Diagnostics are \`line: message\` and name a fix ("did you mean ...").
  Run \`yuhwa check file --json\` and fix every diagnostic (errors and
  warnings) before you hand the diagram over. Done when it reports 0 diagnostics.
`;
