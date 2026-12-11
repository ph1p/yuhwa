<script setup>
import { withBase } from 'vitepress';
</script>

# Visual editor

The editor shows the source and the diagram side by side. Changes in either
one update the other.

- **Online:** [open the editor](/editor/){target="_blank" rel="noopener"}. Diagrams are kept
  in local storage. **Share** copies a link with the source in the URL, and
  with every file when there are several.
- **Local files:** `yuhwa edit diagram.yu` starts a local server, opens the
  editor and saves back into the file. `yuhwa edit README.md --block 1` edits
  the second diagram in a Markdown file.
- **VS Code:** With the [Yuhwa extension](./lsp#vs-code) installed, right-click a
  `.yu` or `.yuhwa` file and choose **Open With… → Yuhwa Visual Editor**. Edits
  apply to the open VS Code document, so the normal save command writes them to disk.

Every diagram on this site has an **Open in editor** link in its corner.

Use **Source** and **Inspector** above the canvas to fold either sidebar.
On narrow screens, the canvas opens by itself and you can show one pane at a time.

## Example project

**Release readiness** pairs a diagram of the checks that gate a rollout with
a workboard that tracks who is running those checks. Open the
[browser editor](/editor/) and choose **New → Release readiness**. The
template opens two tabs and prompts before replacing an existing project.

- <a :href="withBase('/examples/release-readiness/main.yu')" download><strong>main.yu</strong></a> defines the
  release flow and imports the workboard.
- <a :href="withBase('/examples/release-readiness/workboard.yu')" download><strong>workboard.yu</strong></a>
  tracks tasks and owners so it can be updated on its own.

```yuhwa no-code
title: Release readiness
panels: column
import "../public/examples/release-readiness/main.yu"
```

1. **Let auto-layout place the flow.** Start on the **main.yu** tab. Switch on
   **Auto-align** to put automatically placed boxes on the grid. Settle the
   flow direction and connections before dragging individual nodes.
2. **Group related checks.** Click **Smoke test**, then
   <kbd>Shift</kbd>-click **Rollback drill**. Click **Group** in the
   inspector and name it **Verification**. Both edges to the go/no-go
   decision stay connected.
3. **Make final adjustments.** With **Snap** on, drag one check and use
   the guides to align it with the other. The dashed outline marks where
   the drag started. Bring the box back to that outline before releasing
   if you want to keep its starting position. The canvas grows as you
   drag beyond its bounds. The first node drag pins the flow in the
   `layout` block. Use **Reset layout** if you want it laid out again
   automatically.
4. **Update the workboard and share.** In **workboard.yu**, select the board
   and use **Parts** to move **Run staging smoke tests** to **Done**.
   Return to **main.yu** to see the updated board below the flow.
   **Share** includes both files in the link.

To work locally, download both files into the same folder and run
`yuhwa edit main.yu` there. After saving, run `yuhwa check main.yu` to
validate the project or `yuhwa render main.yu -o release-readiness.svg`
to export the combined diagram.

## Files

The tabs above the source are files. One diagram can be split over them with
`import`, exactly as on disk:

- **+** adds a file. Double-click a tab to rename it. Imports in the other
  files follow the new name.
- **×** on a tab deletes the file. The last file can not be deleted.
- Each file keeps its own undo history.
- The canvas always shows the current tab, with its imports resolved from the
  other tabs.
- Each tab renders with its own settings. A `theme:` in one file does not
  change the others; `export theme: ...` in a shared file does, for every file
  that imports it. The toolbar's theme picker edits the current file.
- **Templates** with several files open every file as a tab. The _Shop
  platform_ template splits styles, components and the page.
- `yuhwa edit main.yu` loads every file it imports as a tab. Saving writes
  each changed tab back to its file on disk.

```yuhwa no-render
// shared.yu
.svc [#3b82f6]
api "API" .svc

// main.yu
import "./shared.yu"
web "Web" .svc -> api
```

### The kit

**Kit** in the toolbar opens `yuhwa.kit.yu`, and starts one when there is
none. What it defines, themes, classes, variables, components and settings,
applies to every tab in its folder and below, with no `import`; see
[One kit for every diagram](./themes#one-kit-for-every-diagram).

**Customize…** at the end of the theme menu copies the current theme into the
kit as a `theme` block with every key, built-in themes included. Change a key
there and every diagram that uses the theme follows. `yuhwa edit` opens the
kit nearest to the file as a tab and saves it back.

## Insert

The **Add** menu inserts a ready block with a free id: sequence, timeline,
charts, git history, a node, a group, a class or a card. Panel kinds from your
own [plugins](./plugins#panel-kinds) are listed too. Under **Import a file**
it adds an `import` line for each other tab. The new block is selected, so
typing replaces it.

Blocks go in before the `layout { }` block, imports at the top.

## Adding and deleting

- **Double-click the empty canvas** to add a node there. Its label opens for
  typing right away.
- Select a box and press **+ Connected node** under **Connect** for a new box
  with an edge from the selected one. A box inside a group gets its new
  neighbour in the same group. **connect to** draws an edge to any other box.
- Select a group and press **+ Node inside** to add a box to it.
- **Delete** in the sidebar title, or <kbd>Delete</kbd> / <kbd>Backspace</kbd>,
  removes the selection from the source. A box goes with its props, its body
  and the lines of its edges. A group is unwrapped: its members stay. A
  panel goes with its whole block. The editor refuses when the element shares
  a line it can't be cut from, such as a chain `a -> b -> c`; edit the source
  then.

## Import

**Import** opens a dialog. Paste the text, pick a file, or drop a file
anywhere on the editor. It reads:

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
**as a new file** checked, the result opens in a new tab. Otherwise it
replaces the current file. The status bar names what was read and counts
the warnings.

## Moving things

- **Drag a box, a group or a panel** to move it. With **Snap** on, moves
  snap to the 12-unit grid. Boxes and panels also snap to nearby edges
  and centres, with guides showing their alignment. Hold <kbd>Alt</kbd>
  to move freely. Arrow keys nudge a node or panel by one unit, or one
  grid step with <kbd>Shift</kbd>.
- **Shift-click nodes** to select several of them, then click **Group**
  in the inspector to put them in a source group.
- **Drag the corner handle** of a selected box to resize it. A selected
  panel has one too: it writes the panel's `width` and `height`, the smallest
  frame size. Double-click it to drop both.
- **Drag an edge** to bend it. This adds a waypoint. Right-click or
  double-click a waypoint to remove it. Right-click a bent edge to remove all
  its waypoints.
- **Drag an edge end** to another side of its box to change the port.
- **Drag an edge label** to move it. **Reset route** in the sidebar puts it
  back.
- **Select a panel** to see its handles, when its kind has any. A
  [git history](../diagrams/git#adjusting-the-layout) has one per lane, commit and
  branch line, a [sequence](../diagrams/sequence) one per participant and row, a
  timeline one per event and a chart one to resize it. Drag a handle to move
  that part. Dragging a quadrant point edits its coordinates on the existing point line; Undo restores the previous values. Double-click a layout handle to reset its offset. The sidebar sets panel options
  such as `direction`, `numbered` or `type`, plus `color` and `frame`, and
  **Reset layout** there clears every nudge of that panel.

## Editing text

Double-click a box, an edge, an edge label, a group or a panel to edit its
label in place. <kbd>Enter</kbd> saves, <kbd>Esc</kbd> cancels. The sidebar
has the same text as a **label** field (**title** for panels). Write `\n` for
a line break. An empty label removes it from the source: a box or group then
shows its id again. The text is written into the source, quoted where needed.
Every edge of one line (`a -> b, c: label`) shares that line's label.

## Styling

The sidebar on the right shows every option for the current selection,
grouped into sections. With nothing selected it edits the diagram settings:
title, theme, accent, background, font, direction, gaps and panel
arrangement. The font field suggests the fonts on your computer and says
which font of a [fallback list](./fonts.md#fallback-fonts) it shows. The
canvas lays out again when a web font finishes loading.

Select a node, edge or group to edit its text, colors, shape, line style,
arrow heads, sides and size. Nodes, edges, groups and panels share the same
text fields: text color, font size, font weight and italic. They write the
[text props](./syntax.md#text); for a panel, font size scales all its text.
To style only part of a label, write a style span such as
`{red, size: 18 | part}` in the label field. Every color has a picker: the palette dots, a
striped dot for the default and a rainbow dot for any custom color, written
as `#hex`. Fill, stroke and text colors also take typed values such as
`blue-600` or `tomato`.

Select a panel to edit its title, options, size, color and frame. Hover or
focus the **ⓘ** next to an option to read what it does. Click a section title
to fold it; the editor remembers which sections are folded. **Parts** lists
its events, items, participants, messages, notes, tasks, branches, commits,
columns or cards. Click one to open it: a color picker, plus the fields and
actions its panel kind offers. A kanban card can change its text, column,
owner, ticket and priority, and move up or down; a column can be renamed,
take a WIP limit and get a new card with **+ card**. **+ column** under the
list adds a column. The part stays open after a move or rename. This works
when the panel body is on its own lines.

Each change is written into the source as a prop, so the source stays
readable.

The toolbar has three groups: **New** (a template), **Add** (a snippet) and
**Import**; the diagram's theme, flow direction and edge curve; and undo,
redo and reset layout. **Export** on the right copies SVG or Markdown, or
downloads SVG or PNG. **Share** copies a link.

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

The rest of the file stays as you wrote it. Delete the block, or press
**Reset layout**, to go back to auto-layout. The
[layout block reference](./syntax#the-layout-block) lists every option.

## Known limitations

- Long back edges (pointing against the flow) can loop around the diagram.
  Bend them by hand or set `exit` / `enter` ports.
- Edge props in the sidebar apply to every edge declared on the same source
  line, because they share one prop list.
- Nodes made by a [component](./syntax#components) call or a variable come
  from one line. Styling one in the sidebar adds an `id [props]` line below
  instead of editing the component.
- The first drag pins every node, so the rest of the layout cannot shift.
  Press **Reset layout** to release them all.
