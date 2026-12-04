# Diagram types

Every yuhwa file draws a **graph**: nodes and the edges between them. The
other diagram types are **panels**, blocks with their own small syntax. A
file can hold just one of them, or a graph and any number of panels side by
side (see [Combining diagrams](../guide/panels)).

| type                      | keyword    | good for                                                   |
| ------------------------- | ---------- | ---------------------------------------------------------- |
| [Flowchart](./flowchart)  | none       | flows, architecture, state machines, data models           |
| [Swimlane](./swimlane)    | none       | who does which step: teams, roles or systems in lanes      |
| [Sequence](./sequence)    | `sequence` | who talks to whom, in what order                           |
| [Timeline](./timeline)    | `timeline` | roadmaps, release history, the hours of an incident        |
| [Chart](./chart)          | `chart`    | bar, line, pie, funnel, heatmap, scatter, gauge, box plot  |
| [Git](./git)              | `git`      | branches, merges, tags and cherry-picks                    |
| [Mind map](./mindmap)     | `mindmap`  | ideas, outlines, org charts                                |
| [Tree view](./treeview)   | `treeview` | file trees, folder layouts, a pull request's changed files |
| [Gantt](./gantt)          | `gantt`    | plans with dates, dependencies and milestones              |
| [Quadrant](./quadrant)    | `quadrant` | priorities, effort against value, a tech radar             |
| [Kanban](./kanban)        | `kanban`   | boards with columns, cards and WIP limits                  |
| [Packet](./packet)        | `packet`   | protocol headers and bit fields                            |
| [Treemap](./treemap)      | `treemap`  | nested sizes: disk usage, budgets, bundle size             |
| [Sankey](./sankey)        | `sankey`   | flows and their volumes: energy, traffic, money            |
| [Venn](./venn)            | `venn`     | overlapping sets, one to four                              |
| [Ishikawa](./ishikawa)    | `ishikawa` | cause and effect, root cause analysis                      |
| [Railroad](./railroad)    | `railroad` | grammar rules: EBNF, ABNF and PEG                          |
| [Wardley map](./wardley)  | `wardley`  | value chains against evolution                             |
| [Cynefin](./cynefin)      | `cynefin`  | sorting problems into the five Cynefin domains             |
| [Timing](./timing)        | `timing`   | digital signals over time, with WaveDrom waves             |
| [User journey](./journey) | `journey`  | how a user feels at each step of a task                    |
| [Org chart](./orgchart)   | `orgchart` | who reports to whom: teams, assistants and open roles      |
| [Calendar](./calendar)    | `calendar` | activity per day: commits, workouts, on-call pages         |
| [Canvas](./canvas)        | `canvas`   | business model canvas, lean canvas and SWOT                |

A panel starts with its keyword, an id, an optional title and props, and its
body goes between `{` and a line that is only `}`:

```yuhwa
chart langs "Languages" [type: donut, unit: %] {
  TypeScript: 64
  Rust: 21
  CSS: 15
}
```

Every panel takes the same [box props](../guide/panels#panel-style)
(`color`, `theme`, `background`, `border`, `shadow`, `frame: false`, …) next
to its own. The pages below list each panel's own syntax and props, with
examples to copy.

Coming from Mermaid? Most Mermaid diagrams convert to one of these types, see
[From Mermaid or JSON](../guide/mermaid).
