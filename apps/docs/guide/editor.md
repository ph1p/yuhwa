<script setup>
import { withBase } from 'vitepress';
</script>

# Visual editor

Source and diagram sit side by side; a change in either updates the other.

- **Online:** [open the editor](/editor/){target="_blank" rel="noopener"}.
  Diagrams are kept in local storage. **Share** copies a link with the source
  (every file) in the URL.
- **Local files:** `yuhwa edit diagram.yu` starts a local server and saves back
  into the file. `yuhwa edit README.md --block 1` edits the second diagram in a
  Markdown file.
- **VS Code:** with the [Yuhwa extension](./lsp#vs-code), right-click a `.yu` or
  `.yuhwa` file and choose **Open With… → Yuhwa Visual Editor**. Edits apply to
  the open document, so the normal save writes them.

Every diagram on this site has an **Open in editor** link in its corner.
**Source** and **Inspector** above the canvas fold either sidebar. On narrow
screens you show one pane at a time.

## Example project

**Release readiness** pairs a diagram of rollout checks with a workboard of who
runs them. In the [browser editor](/editor/), choose
**New → Release readiness**. It opens two tabs and asks before replacing an
existing project.

- <a :href="withBase('/examples/release-readiness/main.yu')" download><strong>main.yu</strong></a> defines the
  release flow and imports the workboard.
- <a :href="withBase('/examples/release-readiness/workboard.yu')" download><strong>workboard.yu</strong></a>
  tracks tasks and owners so it can be updated on its own.

```yuhwa no-code
title: Release readiness
panels: column
import "../public/examples/release-readiness/main.yu"
```

1. **Let auto-layout place the flow.** On the **main.yu** tab, switch on
   **Auto-align** to put placed boxes on the grid. Settle direction and
   connections before dragging nodes.
2. **Group related checks.** Click **Smoke test**, <kbd>Shift</kbd>-click
   **Rollback drill**, click **Group** in the inspector and name it
   **Verification**. Both edges to the go/no-go decision stay connected.
3. **Make final adjustments.** With **Snap** on, drag one check and align it
   with the other using the guides. A dashed outline marks where the drag
   started; drop the box back on it to keep its position. The canvas grows as
   you drag past its bounds. The first node drag pins the flow in the `layout`
   block; **Reset layout** undoes that.
4. **Update the workboard and share.** In **workboard.yu**, select the board
   and use **Parts** to move **Run staging smoke tests** to **Done**.
   **main.yu** shows the updated board. **Share** includes both files.

To work locally, download both files into one folder and run
`yuhwa edit main.yu`. Then `yuhwa check main.yu` validates and
`yuhwa render main.yu -o release-readiness.svg` exports the combined diagram.

## Files

The tabs above the source are files. Split one diagram over them with
`import`, as on disk:

- **+** adds a file. Double-click a tab to rename it. Imports in the other
  files follow the new name.
- **×** on a tab deletes the file. The last file cannot be deleted.
- Each file keeps its own undo history.
- The canvas shows the current tab, with imports resolved from the other tabs.
- Each tab renders with its own settings. A `theme:` in one file does not
  change the others; `export theme: ...` in a shared file changes every file
  that imports it. The theme picker edits the current file.
- **Templates** with several files open each as a tab (_Shop platform_ splits
  styles, components and the page).
- `yuhwa edit main.yu` loads every imported file as a tab and saves each
  changed tab back to disk.

```yuhwa no-render
// shared.yu
.svc [#3b82f6]
api "API" .svc

// main.yu
import "./shared.yu"
web "Web" .svc -> api
```

### The kit

**Kit** in the toolbar opens `yuhwa.kit.yu`, or starts one. Its themes,
classes, variables, components and settings apply to every tab in its folder
and below with no `import`; see
[One kit for every diagram](./themes#one-kit-for-every-diagram). `yuhwa edit`
opens the nearest kit as a tab and saves it back.

**Customize…** at the end of the theme menu copies the current theme (built-in
too) into the kit as a `theme` block with every key. Change a key and every
diagram using the theme follows.

## Insert

The **Add** menu inserts a ready block with a free id: sequence, timeline,
charts, git history, a node, a group, a class or a card, plus panel kinds from
your [plugins](./plugins#panel-kinds). **Import a file** adds an `import` line
for each other tab. The new block is selected, so typing replaces it. Blocks go
in before the `layout { }` block, imports at the top.

## Adding and deleting

- **Double-click the empty canvas** to add a node; its label opens for typing.
- Select a box and press **+ Connected node** under **Connect** for a new box
  with an edge from it (in the same group, if the box is in one). **connect to**
  draws an edge to any other box.
- Select a group and press **+ Node inside** to add a box to it.
- **Delete** in the sidebar title, or <kbd>Delete</kbd> / <kbd>Backspace</kbd>,
  removes the selection. A box goes with its props, body and edge lines. A
  group is unwrapped: its members stay. A panel goes with its whole block. The
  editor refuses when the element shares a line it cannot be cut from, such as
  a chain `a -> b -> c`; edit the source then.

## Import

**Import** opens a dialog: paste text, pick a file, or drop a file anywhere on
the editor. It reads:

- Mermaid, JSON diagrams and yuhwa. See [From Mermaid or JSON](./mermaid).
- Tables: CSV, TSV, Markdown tables and JSON arrays become a chart, board,
  plan or org chart. **table as** picks the panel when the guess is wrong.
- A SQL schema, as an ER diagram.
- A git log, as a history. A browser cannot run git, so paste the output of
  the command the dialog shows.
- `package.json` files, as a dependency graph. Pick or drop several at once
  for a workspace.
- TypeScript files, as a class diagram. Several files make one diagram.

These are the importers of [`yuhwa from`](./real-data#in-the-editor). With
**as a new file** checked, the result opens in a new tab; otherwise it replaces
the current file. The status bar names what was read and counts warnings.

## Moving things

- **Drag a box, a group or a panel** to move it. With **Snap** on, moves snap
  to the 12-unit grid; boxes and panels also snap to nearby edges and centres
  with alignment guides. Hold <kbd>Alt</kbd> to move freely. Arrow keys nudge
  a node or panel by one unit, or one grid step with <kbd>Shift</kbd>.
- **Shift-click nodes** (or <kbd>⌘</kbd>/<kbd>Ctrl</kbd>-click) to select
  several, or <kbd>Shift</kbd>-drag on empty canvas to select every node the
  box touches. Drag any of them, or use the arrow keys, to move them together.
  **Group** in the inspector puts them in a source group.
- **Drag the corner handle** of a selected box to resize it. A panel's handle
  writes its `width` and `height`, the smallest frame size; double-click it to
  drop both.
- **Drag an edge** to bend it, which adds a waypoint. Right-click or
  double-click a waypoint to remove it; right-click a bent edge to remove all.
- **Drag an edge end** to another side of its box to change the port.
- **Drag an edge label** to move it. **Reset route** in the sidebar puts it
  back.
- **Select a panel** to see its handles, if its kind has any: a
  [git history](../diagrams/git#adjusting-the-layout) has one per lane, commit
  and branch line, a [sequence](../diagrams/sequence) one per participant and
  row, a timeline one per event, a chart one to resize it. Drag a handle to
  move that part; double-click it to reset its offset. Dragging a quadrant
  point edits its coordinates on the existing point line (Undo restores them).
  The sidebar sets panel options such as `direction`, `numbered` or `type`,
  plus `color` and `frame`; **Reset layout** there clears every nudge of that
  panel.

## Editing text

Double-click a box, an edge, an edge label, a group or a panel to edit its
label in place. <kbd>Enter</kbd> saves, <kbd>Esc</kbd> cancels. The sidebar has
the same text as a **label** field (**title** for panels). Write `\n` for a
line break. An empty label is removed from the source; a box or group then
shows its id. Text is quoted in the source where needed. Every edge of one line
(`a -> b, c: label`) shares that line's label.

## Styling

The sidebar on the right shows every option for the selection, in sections.
With nothing selected it edits the diagram settings: title, theme, accent,
background, font, direction, gaps and panel arrangement. The font field
suggests the fonts on your computer and says which font of a
[fallback list](./fonts.md#fallback-fonts) it shows; the canvas lays out again
when a web font loads.

Select a node, edge or group to edit its text, colors, shape, line style,
arrow heads, sides and size. Nodes, edges, groups and panels share the text
fields (color, font size, weight, italic), which write the
[text props](./syntax.md#text); for a panel, font size scales all its text.
To style part of a label, write a style span such as `{red, size: 18 | part}`
in the label field. Every color has a picker: palette dots, a striped dot for
the default and a rainbow dot for any custom color (written as `#hex`). Fill,
stroke and text colors also take typed values such as `blue-600` or `tomato`.

Select a panel to edit its title, options, size, color and frame. Hover or
focus the **ⓘ** next to an option to read what it does. Click a section title
to fold it; the editor remembers. **Parts** lists the panel's events, items,
participants, messages, notes, tasks, branches, commits, columns or cards.
Click one to open a color picker plus the fields and actions its kind offers.
A kanban card can change its text, column, owner, ticket and priority and move
up or down; a column can be renamed, take a WIP limit and get a card with
**+ card**; **+ column** adds a column. The part stays open after a move or
rename. This works when the panel body is on its own lines.

Each change is written into the source as a prop, so the source stays
readable.

The toolbar has three groups: **New** (a template), **Add** (a snippet) and
**Import**; theme, flow direction and edge curve; undo, redo and reset layout.
**Export** copies SVG or Markdown, or downloads SVG or PNG. **Share** copies a
link.

| key                            | action                 |
| ------------------------------ | ---------------------- |
| <kbd>⌘S</kbd>                  | save (local file mode) |
| <kbd>⌘Z</kbd> / <kbd>⇧⌘Z</kbd> | undo / redo            |
| <kbd>Esc</kbd>                 | clear the selection    |
| <kbd>Delete</kbd>              | delete the selection   |

## Where positions go

Manual positions are written into a `layout` block at the end of the source:

```yuhwa
a "Client" -> b "Server": HTTPS
layout {
  a at 40 40
  b at 280 140 size 140 56
  a -> b via 200 168 exit right enter left label 0 -14
}
```

The rest of the file stays as written. Delete the block, or press **Reset
layout**, to return to auto-layout. See the
[layout block reference](./syntax#the-layout-block).

## Known limitations

- Long back edges (against the flow) can loop around the diagram. Bend them or
  set `exit` / `enter` ports.
- Edge props in the sidebar apply to every edge on the same source line; they
  share one prop list.
- Nodes made by a [component](./syntax#components) call or a variable come from
  one line. Styling one in the sidebar adds an `id [props]` line below and
  leaves the component alone.
- The first drag pins every node. **Reset layout** releases them all.
