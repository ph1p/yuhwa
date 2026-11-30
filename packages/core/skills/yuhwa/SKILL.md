---
name: yuhwa
description: Draw diagrams (architecture, flows, sequences, timelines, charts, git history) as yuhwa text. Use when asked for a diagram or when editing ```yuhwa blocks or .yu files.
---

1. Run `npx yuhwa guide` and read the whole reference.
2. Write the diagram. Edge labels go after a colon: `a -> b: label`.
3. Run `npx yuhwa check <file> --json`. Fix every diagnostic and run
   it again until `diagnostics` is empty.
4. Render: `npx yuhwa render <file> -o <file>.svg`, or
   `npx yuhwa md <file.md>` for Markdown.
5. Never write a `layout { }` block; keep any existing one unchanged.
