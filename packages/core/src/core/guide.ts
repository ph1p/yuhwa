/**
 * Compact language reference for AI tools: served by `yuhwa guide`, the render
 * service and written to llms.txt by the build. Lists come from the constants
 * the linter uses and panels describe themselves (`PanelKind.guide`,
 * `layoutParts`, `options`), so the guide cannot drift from the parser.
 */
import '../setup.ts';
import { SHAPES } from './shapes.ts';
import { TONES, THEME_NAMES, THEME_KEYS, SETTING_THEME_KEYS } from './theme.ts';
import { NODE_PROPS, EDGE_PROPS, GROUP_PROPS, PANEL_PROPS, ENUMS, COLORS } from './lint.ts';
import { ALIGN_SIDES_HINT } from './align.ts';
import { KNOWN_SETTINGS, SETTING_VALUES } from './settings.ts';
import { registry, registryVersion, optionKind, type PanelKind } from './plugin.ts';
import { STATEMENTS } from './registry.ts';

const list = (items: Iterable<string>) => [...items].join(', ');
const code = (items: Iterable<string>) => list([...items].map((item) => '`' + item + '`'));
const PLACEHOLDER = { color: '<color>', number: 'N', text: '…', date: 'YYYY-MM-DD|now' };

/** each header option with its value form, such as `cards: full|compact` */
const headerHints = (panel: PanelKind): [key: string, hint: string][] =>
  Object.entries(panel.options ?? {}).map(([key, value]) => {
    const option = optionKind(value);
    if (option.kind === 'select') {
      return [key, `${key}: ${option.values.join('|')}`];
    }
    return [key, option.kind === 'flag' ? key : `${key}: ${PLACEHOLDER[option.kind]}`];
  });

const panelBody = (panel: PanelKind): string => panel.guide ?? (panel.syntax ? '`' + panel.syntax + '`' : '');

/** `Story map: user stories under activities.` from a panel's own title and description */
const panelIntro = (panel: PanelKind): string =>
  [panel.title, panel.description]
    .filter(Boolean)
    .join(': ')
    .replace(/([^.])$/, '$1.');

/**
 * The language reference, built from the registry when called, so kinds,
 * props and settings that `use()` added after import are in it. Kept until
 * the next `use()` or `unuse()`.
 */
export function guide(): string {
  if (built?.version !== registryVersion()) {
    built = { version: registryVersion(), text: buildGuide() };
  }
  return built.text;
}

let built: { version: number; text: string } | undefined;

function buildGuide(): string {
  const panels = [...registry.panels.values()];
  const settings = list(
    [...KNOWN_SETTINGS].map((key) => (SETTING_VALUES[key] ? `${key} (${SETTING_VALUES[key].join('|')})` : key)),
  );
  const statements = [...STATEMENTS.values()].map((statement) => statement.syntax ?? statement.keyword);
  const panelLines = panels
    .map((panel) => {
      const header = headerHints(panel).map(([, hint]) => hint);
      const intro = panelIntro(panel);
      const body = panelBody(panel);
      const lead = intro && body ? `${intro} ${body[0].toUpperCase()}${body.slice(1)}` : intro || body;
      return `- \`${panel.name}\`: ${lead}${header.length ? ` Header: ${code(header)}.` : ''}`;
    })
    .join('\n');

  return `# yuhwa — diagram language reference (for AI tools)

yuhwa is a text diagram language that renders to a self-contained SVG. One
statement per line. \`//\` at line start or after a space starts a comment, so
URLs in labels stay text. There is no \`#\` comment.

Workflow (without an install, run each command as \`npx yuhwa ...\`):

1. Pick the construct (below). For a panel, run \`yuhwa guide <kind>\` first:
   it prints a whole example and every option of that kind.
2. Write the source. Start from the closest example here and change it.
3. \`yuhwa check file.yu --strict --fit --json\` (in code, the \`diagnostics\`
   of \`render\`; \`-e "a -> b"\` checks a snippet without a file). Fix every
   error and warning: each message names the fix ("did you mean ...",
   "write ..."). \`--fit\` warns where text likely overflows its box. Repeat
   until there are 0 diagnostics.
4. \`yuhwa render file.yu --text\` draws the layout with box-drawing characters.
   Check that every node, edge and label landed where you meant. It shows
   structure only: colors, units, numbering and how panels sit side by side
   are in the SVG.
5. \`yuhwa render file.yu -o file.svg\`. In Markdown, \`yuhwa check notes.md\` checks
   every \`yuhwa\` fenced block.

## Example

\`\`\`yuhwa
title: Checkout
direction: right

.svc [#3b82f6]
.store [color: #f59e0b, shape: cylinder]

user "Customer" [shape: circle, color: #8b5cf6]
group core "Core services" [#3b82f6] {
  api "API Gateway" .svc [sub: "auth + rate limit"]
  orders "Orders" .svc
}
db "Postgres" .store

user -> api -> orders
orders -> db: SQL
orders --> queue "Events" [shape: hexagon]: publish [flow: true]
\`\`\`

## Pick the construct

- Architecture, components, data flow: nodes, edges and groups (the graph).
- Process or flowchart: the graph with \`[diamond]\` decisions and \`yes\`/\`no\` edge labels.
- State machine: the graph with \`[pill]\` states and edges labelled by events.
- Calls over time (login flow, API handshake): a \`sequence\` panel.
- Project plan or schedule: \`gantt\`. Milestones or history: \`timeline\`.
- Branches and releases: \`git\`. Files and folders: \`files\`.
- Topic breakdown: \`mindmap\`. Task board: \`kanban\`. User activities, stories and release slices: \`storymap\`.
- Numbers: \`chart\`. Two-axis prioritisation: \`quadrant\`. Dated events: \`calendar\`.
- Hierarchy: \`tree\`; people with roles: \`orgchart\`. Sizes in a hierarchy: \`treemap\`.
- Flow quantities (budget, traffic): \`sankey\`. Overlapping sets: \`venn\`.
- Root causes: \`ishikawa\`. Customer experience by step: \`journey\`.
- Strategy: \`wardley\`, \`cynefin\`, \`canvas\` (business model, lean, SWOT).
- Bits of a packet or format: \`packet\`. Signal waveforms: \`timing\`. Grammar: \`railroad\`.

Graph and panels mix in one file (see Panels).

## Recipes

Flowchart with a decision and a loop back:

\`\`\`yuhwa
direction: down
start "Start" [pill, #10b981]
form "Fill in form"
valid "Valid?" [diamond, #f59e0b]
save "Save order"
done "Done" [pill, #10b981]
start -> form -> valid
valid -> save: yes
valid -> form: no [dashed]
save -> done
\`\`\`

State machine:

\`\`\`yuhwa
direction: right
.state [pill]
idle "Idle" .state
running "Running" .state [#3b82f6]
paused "Paused" .state
failed "Failed" .state [#f43f5e]
idle -> running: start
running -> paused: pause
paused -> running: resume
running -> failed: error
failed -> idle: reset [dashed]
\`\`\`

## Statements

- Setting: \`key: value\` at top level. Keys: ${settings}.
- Node: \`id "Label" .class [props]\`; label, classes and props are optional.
  Ids: letters (any script), digits, \`_\`, inner \`-\`; start with a letter or \`_\`.
  The label defaults to the id; multi-word labels need quotes. \`\\n\` breaks a
  line. Several nodes per line: \`a "A", b "B"\`.
- Edge: \`a -> b\`, chains \`a -> b -> c\`, fan-out \`a, b -> c, d\`. Nodes may be
  declared inline: \`web "Web" -> db "DB" [shape: cylinder]\`. The edge's label,
  classes and props go after a colon: \`a -> b: label .cls [props]\`. Quote a
  label containing \`:\`, \`[\` or a dot before a letter (\`"order.created"\`):
  \`.created\` would read as a class.
- Arrows: \`->\` solid, \`-->\` dashed, \`..>\` dotted, \`=>\` thick. A leading \`<\`
  adds a start head (\`<->\`, \`<-->\`, \`<=>\`); \`a <- b\` is \`b -> a\`. Without
  \`>\` there is no head: \`--\` / \`-\` solid, \`..\` dotted, \`==\` thick.
- Class: \`.name [props]\` defines, \`.name\` after a node, edge or group applies.
  \`.primary extends .svc [bold]\` builds on other classes.
- Variable: \`$name: value\`, then \`$name\` or \`\${name}\` in later lines (labels,
  props, settings, panel bodies). \`$$\` is a literal \`$\`.
- Component: \`def name(a, b: default) {\` ... \`}\` at top level, the body uses
  \`$a\`. \`name(x, "Label, with comma", b: y)\` stamps it out. Use one per
  repeated shape of nodes instead of copying lines.
- Group: \`group id "Label" .class [props] { ... }\`, may nest. \`group "Label" {\`
  gets a slug id. Edges connect nodes and panel ids (\`plan -> sales\`), never groups.
- Swimlanes: \`[lane]\` on a top-level group, or \`lanes: true\` for every
  top-level group, lays them out as bands across the whole diagram (rows with
  \`direction: right\`, columns with \`direction: down\`) in declared order,
  with a header strip. Nodes keep their ranks across lanes; groups may nest in a lane.
- Props: \`[key: value, key: "a, b", flag]\`; a bare flag means true, a bare
  value names its key: \`[cylinder, amber, dashed]\`.
- Props on their own lines: a \`key: value\` line indented under a node, edge,
  class or group line belongs to it. Prefer this over long \`[...]\` lists:
  \`\`\`
  api "Orders API" .svc
    sub: Kotlin, 3 pods
  api -> db: SQL
    style: dashed
  \`\`\`
- Card: a node line ending in \`{\` takes body lines until a line that is only
  \`}\`. It draws a header (label, \`meta\` right, \`caps\` small caps), a divider
  and a monospace body. \`font-size\`/\`font-weight\`/\`text-color\` style the header;
  \`body-size\`, \`body-weight\`, \`body-color\` and \`line-height\` style the body.

## Values

- \`color\` sets fill, border and text in one: \`[blue]\` or \`[color: blue]\`.
  Color names: ${list(TONES)}; shades like blue-600; any CSS color. The color
  props (${list(COLORS)}) take the same values and color one part.
- Shapes: ${list(SHAPES)}.
- Line styles: ${list(ENUMS.style)}. Heads: ${list(ENUMS.head)}. Sides (\`exit\`, \`enter\`): ${list(ENUMS.exit)}.
- Themes: ${list(THEME_NAMES)}. Without a theme: paper, and midnight where
  the page is dark. \`theme: sepia\` uses sepia in light and dark mode;
  \`theme: sepia, ocean\` uses ocean in dark mode.
- Custom theme: \`theme brand extends paper\`, then one \`key: value\` per
  indented line (or \`theme brand extends midnight [accent: #f97316]\`), then
  \`theme: brand\` or \`theme: brand, brand-night\`. Without \`extends\` it starts
  from paper. Keys: ${list(Object.keys(THEME_KEYS))}. A theme is dark when its
  background is, else like its base; \`mode: dark\` forces it.
  \`series: teal amber violet\` sets the colors chart series, git lanes and the
  like take in turn.
- Theme colors: \`color brand: #f97316\` in a theme makes shades 50 to 950
  around it, \`color ink: slate\` copies a ramp, eleven colors set every shade,
  \`color brand-700: #9a3412\` sets one; a built-in name is replaced. Use them
  like any color: \`[brand]\`, \`fill: brand-100\`, \`accent: brand\`.
- Theme settings (quick tweaks, applied to both themes of a pair):
  ${list(SETTING_THEME_KEYS)}. \`node-tone\` and \`group-tone\` take three shade
  levels (fill, border, text: \`50 300 900\`, \`950/50\` adds opacity, \`none\`,
  or a CSS color); \`edge-tone\` takes one.
- \`yuhwa themes midnight\` prints a built-in theme with every key, to copy.
  \`theme: ./brand\` (or \`--theme ./brand\`, \`.yu\` optional) takes the theme
  a file defines.

## Props

- Node: ${list(NODE_PROPS)}.
- Edge: ${list(EDGE_PROPS)}.
- Group: ${list(GROUP_PROPS)}.

\`sub\` is a second, smaller line; \`icon\` an emoji before the label; \`link\`
makes a node clickable; \`flow: true\` animates an edge; \`constraint: false\`
keeps an edge out of the layout (use it on a back edge that pulls a node out
of its group's column); \`shape: plain\` is an annotation without a box.

\`merge: in|out|both\` joins edges sharing a node and side into one trunk with
a single arrow head. It works as a setting, on a node or group (the edges
ending there) or on an edge (its own ends).

\`below: <id>\`, \`above\`, \`right-of\`, \`left-of\` and \`rank\` place a node
next to another node without drawing an edge; do not use invisible edges for
that. \`align: [side] <id>\` lines a node or group up with another. On a
group, \`align: <side>\` alone puts its members' <side> edges on one line,
keeping their ranks.

A group's \`gap: <px>\` spaces its members, also between ranks its own edges
join; nested groups inherit it. \`padding\` takes 1 to 4 numbers like CSS
(\`8 24\` = top/bottom 8, left/right 24). The \`max-width: <px>\` setting
wraps the ranks of a right or left diagram into rows that fit that width.
\`frame: <kind> <text>\` draws window chrome: ${list(registry.frames.keys())}.

## Card bodies

\`\`\`yuhwa
theme: terminal
checks "checks" [meta: 42s, caps: true] {
  ✓ typecheck || {chip, #10b981 | pass}
  {muted | skipped: e2e}
  ---
  bars: 3, 5, 4, 6, 8
  | type | bump  |
  |------|-------|
  | feat | minor |
}
\`\`\`

Lines: text, \`left || right\` (right-aligned part), \`---\` divider, empty gap.
Rows: ${code(registry.rows.map((row) => row.syntax ?? row.kind))}; a \`|---|\` row makes a table header.
Inline markup (in every text: labels, \`sub\`, edge labels, group and panel titles,
\`title\`, \`subtitle\`, \`footer\`): \`**bold**\`, \`*italic*\`, \`~~strike~~\`, \`\`code\`\`,
\`{chip | x}\` / \`{chip, green | x}\`, \`{muted | x}\`, and styled spans
\`{text-color: red, font-size: 18, font-weight: 700, italic | text}\` (short: \`{red, bold | text}\`).
Text props on every element (node, edge label, group and panel title): \`text-color\`,
\`font-size\`, \`font-weight\`, \`italic\`; a panel's \`font-size\` scales all its text.

\`legend: .svc Service | --> async | red Deprecated\` and \`footer: a | b\` draw
strips under the diagram; a legend item starts with a class, color or arrow.

## Panels: more diagram types in one file

A panel is a block \`kind id "Title" { ... }\` next to the graph. Its props
are \`key: value\` lines at the top of the body; its plugin reads the rest line
by line. \`panels:\` arranges graph and panels,
\`panel-gap\` spaces them. A file may hold only panels.

\`\`\`yuhwa
panels: row
web -> api -> db

sequence login "Sign in" {
  numbered: true

  actor user "Customer" [#8b5cf6]
  user -> web: open /login
  web -> api: POST /login
  api --> web: 200 + cookie
}
chart p95 "Latency p95" {
  type: column
  unit: ms

  checkout: 120
  search [#10b981]: 48
}
\`\`\`

Every panel takes ${code(PANEL_PROPS)}. A panel has no box until \`frame: true\`,
\`color\`, \`background\`, \`stroke\`, \`shadow\` or its own \`theme\` asks for one. Body
lines take \`[props]\` before the colon or at the end of the line. \`yuhwa guide <kind>\`
prints one kind in full: a whole example, every header option and its parts.

${panelLines}

\`\`\`yuhwa
panels: row
gantt plan "Launch" {
  today: 2026-03-10

  --- Build ---
  api "API": 5d from 2026-03-02
  ui "UI" [active]: 4d after api
  --- Ship ---
  beta "Beta" [milestone]: after ui
}
files repo "Repo" {
  src/
    index.ts
    core/
      parse.ts [modified]
  package.json
}
git flow "Release" {
  commit init
  branch feature
  commit add login
  checkout main
  merge feature [tag: v1.0]
}
\`\`\`

## Imports

\`import "./shared.yu"\` at top level pulls in another file's classes,
nodes, groups, edges, panels, variables and components; paths resolve against
the importing file, and the importing file wins on conflicts.
\`import api, .svc as .service, $brand from "./x.yu"\` takes only those.
A file with \`export api, .svc\` (or \`export\` before a declaration:
\`export def ...\`, \`export $x: 1\`, \`export theme brand extends paper\`) offers only those.
Custom themes come along with every import. Settings stay in their file unless
written \`export theme: midnight\`; the importer's own setting wins. In the
browser pass \`render(src, { resolve: (path) => source | undefined })\`.
A \`yuhwa.kit.yu\` in the diagram's folder or above (up to the repository root)
shares its themes, settings, classes, variables and components with every
diagram, without an import; the diagram's own wins. CLI: \`--kit file.yu\`,
\`--no-kit\`, \`--var name=value\` (a global \`$name\`); render options \`kit\`, \`vars\`.
A project's \`yuhwa.config.{ts,mts,js,mjs,json}\` (or \`"yuhwa"\` in
\`package.json\`) may set \`plugins\`, \`kit\`, \`settings\`, \`vars\`, \`classes\` and
\`themes\` for every diagram below it; check for one before repeating settings.

## Layout

Auto-layout by default: pick \`direction\`, cluster with groups. Manual
positions live in an optional \`layout { }\` block at the end, written by the
visual editor; do not invent one unless asked.

\`\`\`yuhwa
a -> b
layout {
  a at 40 40
  b at 260 40 size 160 64
  a -> b via 150 0 exit right enter left
}
\`\`\`

\`rank: a, b, c\` keeps nodes in one rank. \`align ${ALIGN_SIDES_HINT}: a, b, c\`
lines up nodes or groups on one edge or their centres; neither pins anything.

The editor also writes \`panel at X Y\` (pins a panel) and \`panel part by D\`
(\`panel part by DX DY\` for free parts, nudges one part). Keep them when editing;
never write them from scratch. \`yuhwa guide <kind>\` lists the parts a kind has.

## JSON and Mermaid input

Every API and the CLI accept JSON; non-structural keys are props.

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

Mermaid input renders as is: flowcharts become a graph, most other types a
panel. \`yuhwa convert file.mmd\` prints the yuhwa source.

## Common mistakes

- \`Web Server -> db\`: give multi-word labels an id: \`web "Web Server" -> db\`.
- \`a -> b [dashed]\` styles node b. Edge props go after a colon: \`a -> b: [dashed]\`.
- \`a -> b "calls"\` renames b. Edge labels: \`a -> b: calls\`.
- Mermaid's \`-->\` is a solid arrow: here it is \`->\`, and \`-->\` is dashed.
- Mermaid habits (\`%%\`, \`-->|label|\`, \`-- label -->\`, \`subgraph ... end\`,
  \`A[Label]\`, \`style\`, \`classDef\`) are \`//\`, \`a -> b: label\`,
  \`group id "Label" { }\`, \`a "Label"\`, \`a [fill: red]\`, \`.name [props]\` here.
  Shapes are props: \`B{Ok?}\` is \`b "Ok?" [diamond]\`, \`C((Hub))\` is
  \`c "Hub" [circle]\`, \`D[(DB)]\` is \`d "DB" [cylinder]\`.
- There is no \`label\` prop: the label is the quoted text after the id.
- A node lives in one group; declaring it in a second one moves it.
- A \`layout { }\` line for a node that no longer exists warns: delete it.

## Tips

Keep labels short and put detail in \`sub\`. One color per kind of thing,
defined once as a class. 5 to 20 nodes read best; split larger systems.
${statements.length ? `\n## Plugin statements\n\n${statements.map((line) => '- `' + line + '`').join('\n')}\n` : ''}`;
}

/** @deprecated `guide()` as it was when the package loaded, the built-in kinds only: call `guide()` */
export const GUIDE: string = guide();

/** the panel kinds `guideFor` knows, including those added by `use()` */
export const guideKinds = (): string[] => [...registry.panels.keys()];

/** @deprecated `guideKinds()` when the package loaded: call `guideKinds()` */
export const GUIDE_KINDS: string[] = guideKinds();

/**
 * one panel kind in full, for `yuhwa guide <kind>`: what its body takes, a
 * whole example, every header option with what it does, and its draggable
 * parts. Undefined for a name that is no panel kind.
 */
export function guideFor(name: string): string | undefined {
  const panel = registry.panels.get(name);
  if (!panel) {
    return undefined;
  }
  const out = [`# yuhwa \`${panel.name}\` panel${panel.title ? ` (${panel.title})` : ''}`, ''];
  if (panel.description) {
    out.push(panel.description, '');
  }
  const body = panelBody(panel);
  if (body) {
    out.push(body, '');
  }
  if (panel.example) {
    out.push('```yuhwa', panel.example.trimEnd(), '```', '');
  }
  const hints = headerHints(panel);
  if (hints.length) {
    out.push('## Header options', '');
    for (const [key, hint] of hints) {
      const help = panel.help?.[key];
      out.push(`- \`${hint}\`${help ? `: ${help}` : ''}`);
    }
    out.push('');
  }
  out.push(`Every panel also takes ${code(PANEL_PROPS)}.`, '');
  if (panel.layoutParts) {
    out.push('## Layout parts', '', `${panel.layoutParts}.`, '');
  }
  out.push(
    panel.text
      ? '`yuhwa render file.yu --text` prints this panel as text.'
      : '`yuhwa render file.yu --text` shows no text form for this panel.',
  );
  return out.join('\n') + '\n';
}
