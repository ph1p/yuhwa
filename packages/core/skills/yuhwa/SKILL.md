---
name: yuhwa
description: Draw diagrams (architecture, flows, sequences, timelines, charts, git history) as yuhwa text. Use when asked for a diagram or when editing ```yuhwa blocks or .yu files.
---

Install: `npx skills add ph1p/yuhwa` or `pnpm dlx skills add ph1p/yuhwa`.
No other setup: every command below runs the CLI through `npx`.

1. Run `npx yuhwa guide` and read the whole reference. Its "Pick the
   construct" and "Recipes" sections map a request to a starting point.
   `npx yuhwa guide <kind>` prints one panel kind in full (`sequence`, `gantt`, …).
2. Write the diagram to a `.yu` file, or a ```yuhwa block in Markdown.
   Nodes: `id "Label" [props]`. Edge labels go after a colon: `a -> b: label`.
   Shapes are props: `[diamond]`, `[cylinder]`, `[pill]`. `->` is solid,
   `-->` dashed (unlike Mermaid). A `yuhwa.kit.yu` or
   `yuhwa.config.*` in the project may already define themes, classes and
   settings: reuse them.
3. Run `npx yuhwa check <file> --strict --fit`. Each diagnostic names its line
   and the fix. Apply it and run again until the check passes; `--fit` also
   warns where text likely overflows its box.
4. Preview: `npx yuhwa render diagram.yu --text` draws the layout with
   box-drawing characters. Check that every node, edge and label is where you
   meant it. Panels without a text form print a placeholder.
5. If you can read images, render a PNG and look at it:
   `npx -p yuhwa -p @resvg/resvg-js yuhwa render diagram.yu -o diagram.png`
   (`-p` fetches the optional `@resvg/resvg-js` for this run; with pnpm:
   `pnpm --package=yuhwa --package=@resvg/resvg-js dlx yuhwa render …`).
6. Render: `npx yuhwa render diagram.yu -o diagram.svg`, or
   `npx yuhwa md <file.md>` for Markdown.
7. Starting from Mermaid? `npx yuhwa convert file.mmd -o file.yu`.
8. Never write a `layout { }` block; keep any existing one unchanged.

Exit status: `0` passed, `1` the diagram has errors, `2` the command was
called wrong. On `2`, run `npx yuhwa help <command>` for its options and
examples; `npx yuhwa help --json` lists every command and option as data.
