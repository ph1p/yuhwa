---
name: yuhwa
description: Draw diagrams (architecture, flows, sequences, timelines, charts, git history) as yuhwa text. Use when asked for a diagram or when editing ```yuhwa blocks or .yu files.
---

1. Run `npx yuhwa guide` and read the whole reference. Its "Pick the
   construct" and "Recipes" sections map a request to a starting point.
2. Write the diagram to a `.yu` file, or a ```yuhwa block in Markdown.
   Nodes: `id "Label" [props]`. Edge labels go after a colon: `a -> b: label`.
   Shapes are props: `[diamond]`, `[cylinder]`, `[pill]`.
3. Run `npx yuhwa check <file> --strict`. Each diagnostic names its line and
   the fix. Apply it and run again until the check passes.
4. Render: `npx yuhwa render diagram.yu -o diagram.svg`, or
   `npx yuhwa md <file.md>` for Markdown.
5. Never write a `layout { }` block; keep any existing one unchanged.
