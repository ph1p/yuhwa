# Migrating from 1.x to 2.0

Yuhwa 2.0 makes the syntax regular:

- **One name per thing.** Aliases are gone: `text-color` replaces
  `label-color` and the `text` prop, `actor` replaces `stickman`.
- **`{ }` is contents.** Braces hold members, body text and panel items,
  never props. Themes and import lists lose their braces.
- **Props follow what they style.** A panel item's props come after its
  name, a node's after the node, an edge's after its label.

There is no compatibility mode: every 1.x file needs one pass. Most old forms
give an error or warning that names the 2.0 form. The tables below list every
change; [syntax](./syntax) describes the result.

## How to migrate

1. Run `yuhwa check` over diagrams and Markdown:

   ```sh
   yuhwa check diagrams/*.yu README.md docs/*.md
   ```

2. Fix each reported line with the tables below.
3. Search for old forms that give no diagnostic because they still read as
   text:
   - `*text*`, which is now italic instead of muted;
   - spans in the old form, `{red: text}` and `{size: 18 | x}`;
   - chips written `[[chip]]`;
   - panel items with their props after the value, `EU: 46 [#hex]`;
   - kanban cards and timeline details written `- text`, where the `- ` now
     shows as part of the text;
   - `[blue-600]` and other shade colors on nodes, which now set the fill only.
4. Run `yuhwa lint` for the rest and `yuhwa lint --fix` to format. In CI,
   `yuhwa check --strict` fails on warnings too.

The [language server](./lsp) shows the same messages in your editor.

## Themes and classes

| 1.x                      | 2.0                                     | why                          |
| ------------------------ | --------------------------------------- | ---------------------------- |
| `theme brand { … }`      | `theme brand extends paper` + key lines | `{ }` is contents, not props |
| `base: paper` in a theme | `extends paper`                         | same word as classes         |
| `.primary .svc [bold]`   | `.primary extends .svc [bold]`          | says what it does            |
| `theme: auto`            | `theme: paper, midnight`, or leave out  | one theme pair, said once    |
| `[blue-600]` on a node   | `[blue-600, text-color: white]`         | a color sets one thing       |

## Props

| 1.x                                 | 2.0                               | why                                                      |
| ----------------------------------- | --------------------------------- | -------------------------------------------------------- |
| `group g [fill: x, stroke: y, …] {` | prop lines at the top of the body | short `[ ]` still works; long lists read better as lines |
| `text: #hex` (prop)                 | `text-color: #hex`                | `text` was also a shape                                  |
| `shape: text`                       | `shape: plain`                    | same                                                     |
| `label-color`                       | `text-color`                      | one name per thing                                       |
| `label-bg`                          | `label-fill`                      | `fill` is a background                                   |
| `width` (edge line)                 | `stroke-width`                    | same word as node borders                                |
| `border-style`                      | `style`                           | same as edges                                            |
| `border`                            | `stroke-width`                    | one name per thing                                       |
| `animate`                           | `flow`                            | one name per thing                                       |
| `from-side`, `to-side`              | `exit`, `enter`                   | one name per thing                                       |
| `stickman`                          | `actor`                           | one name per thing                                       |
| `shape: db`, `[rect]` …             | `shape: cylinder`, `[box]` …      | one name per shape                                       |
| `tone`                              | `color`                           | one name per thing                                       |
| `direction: LR`, `TB` …             | `right`, `down` …                 | one name per thing                                       |
| `lanes: on`                         | `lanes: true`                     | flags are `true` and `false`                             |
| `font: "Lora, serif"` on a line     | `font: Lora, serif`               | quotes only inside `[ ]`                                 |
| `def f(lang = Go)`                  | `def f(lang: Go)`                 | same as a named argument                                 |

## Text spans

| 1.x                            | 2.0                                      | why                                    |
| ------------------------------ | ---------------------------------------- | -------------------------------------- |
| `{red: text}`                  | `{#e11d48 \| text}`                      | one span form                          |
| `{size: 18, weight: 700 \| x}` | `{font-size: 18, font-weight: 700 \| x}` | span keys are prop keys                |
| `[[chip]]`, `[[green: chip]]`  | `{chip \| x}`, `{chip, #10b981 \| x}`    | `[ ]` is props; spans do inline styles |
| `*muted*`                      | `*italic*`; muted is `{muted \| x}`      | what Markdown means                    |

None of these give a diagnostic.

## Edges and arrows

| 1.x                       | 2.0                       | why                                 |
| ------------------------- | ------------------------- | ----------------------------------- |
| `==>`, `-`, `..` (arrows) | `=>`, `--`, `-- [dotted]` | one arrow per look; `..` is a range |

## Panels

| 1.x                                                    | 2.0                                    | why                               |
| ------------------------------------------------------ | -------------------------------------- | --------------------------------- |
| `chart c [type: pie] {`                                | `type: pie` as the first body line     | long `[ ]` lists are hard to read |
| `EU: 46 [#hex]` (panel item)                           | `EU [#hex]: 46`                        | props follow what they style      |
| `2025-01-06, 5d` / `after a b, 4d` (gantt)             | `5d from 2025-01-06` / `4d after a, b` | length, then when                 |
| `Search: 0.25, 0.8` (quadrant)                         | `Search at 0.25 0.8`                   | `at` is a position                |
| `component X [0.7, 0.8] (build)` (wardley)             | `component X at 0.7 0.8 [build]`       | `[ ]` is props, `( )` is calls    |
| `note text [0.3, 0.49]` (wardley)                      | `note text at 0.3 0.49`                | same                              |
| `evolve X 0.62` (wardley)                              | `evolve X to 0.62`                     | reads as a sentence               |
| `0-15` (packet)                                        | `0..15`                                | one range symbol                  |
| `section Go home` (journey)                            | `--- Go home ---`                      | one section symbol                |
| `Do work: 1: Me, Cat` (journey)                        | `Do work: 1 by Me, Cat`                | one colon per line                |
| `Maths & Code` (venn)                                  | `Maths, Code`                          | a list takes commas               |
| `layout: both` (mindmap)                               | `sides: both`                          | `layout` is the block             |
| `"Page on-call"` (cynefin)                             | `Page on-call`                         | quotes only for labels and spaces |
| `obvious`, `chaos`, `disorder` (cynefin)               | `clear`, `chaotic`, `confusion`        | one name per thing                |
| `key partners`, `customer segments` … (canvas)         | `partners`, `segments` …               | one name per thing                |
| `commit "fix typo"` (git)                              | `commit fix typo`                      | same                              |
| `marker 3 "start"` (timing)                            | `marker 3: start`                      | same                              |
| `diagram.yu  # the source` (treeview)                  | `diagram.yu: the source`               | `#` is not a comment              |
| `treeview repo "app" {`                                | `files repo "app" {`                   | named for what it draws           |
| `yuhwa from tree`                                      | `yuhwa from files`                     | same name as the panel            |
| `counts: none` (kanban), `grid: none` (gantt, wardley) | `counts: hide`, `grid: hide`           | on/off toggles say `show`/`hide`  |
| `bars: 3 5 8`, `bars green: …` (card rows)             | `bars: 3, 5, 8`, `bars [#10b981]: …`   | a list; props in `[ ]`            |
| `Name [role: CTO]` (orgchart)                          | `Name [sub: CTO]`                      | same word as node props           |
| `Name [assistant]` (orgchart)                          | `Name [aside]`                         | not only for people               |
| `- Write docs` (kanban card, timeline detail)          | `Write docs`                           | `{ }` already marks the items     |

`orgchart` is now the people form of the new [`tree`](../diagrams/tree) panel,
with avatars on by default. Use `tree` for other hierarchies.

## The layout block

| 1.x                            | 2.0                                       | why                           |
| ------------------------------ | ----------------------------------------- | ----------------------------- |
| `rank a b c`, `align left a b` | `rank: a, b, c`, `align left: a, b`       | lists take commas             |
| `a->b#2 … ports bottom right`  | `a -> b edge 2 … exit bottom enter right` | same arrow and words as edges |
| `flow:main 12`                 | `flow main by 12`                         | `:` is key and value          |

## JavaScript, integrations and CLI

Render options, the Markdown and site integrations, Vite, Slidev,
`processMarkdown` and the browser build share one options interface.

| 1.x                                                | 2.0                                             | why                                 |
| -------------------------------------------------- | ----------------------------------------------- | ----------------------------------- |
| `zoomHeight: 480`                                  | `zoom: 480` (or `'60vh'`)                       | one option for the viewer           |
| `zoom: 'inline'`                                   | `zoom: true, inlineScript: true`                | one value per meaning               |
| `render: 'svg' \| 'png' \| 'canvas'`               | `output: 'svg' \| 'img' \| 'png' \| 'canvas'`   | names what comes out                |
| `render="png"`, `data-render` (browser)            | `output="png"`, `data-output`                   | same                                |
| `dark: true` (Markdown)                            | on by default; `darkTheme: false` for one image | dark mode is the default            |
| `yuhwa md --dark`                                  | on by default; `--no-dark` turns it off         | same                                |
| `Yuhwa.setProp`, `Yuhwa.fromTable`, … (script tag) | `import { … } from 'yuhwa'`                     | the script build renders pages only |
| `layout(d).panels[0].handles`                      | `panelHandles(layout(d).panels[0])`             | editing code stays out of renders   |
| `PANELS.get('kanban').parts` (built-in kinds)      | `editingFor('kanban').parts`                    | same                                |

## Imports

| 1.x                        | 2.0                    | why               |
| -------------------------- | ---------------------- | ----------------- |
| `import { a, b } from "x"` | `import a, b from "x"` | `{ }` is contents |
